from datetime import date
from uuid import UUID

from fastapi import HTTPException, status

from backend.core.dependencies import CurrentUser
from backend.modules.access_requests.repo import AccessRequestRepository
from backend.modules.access_requests.service import AccessRequestService
from backend.modules.auth_users.model import UserRoleEnum
from backend.modules.inspections.model import InspectionRecord
from backend.modules.inspections.repo import InspectionRecordRepository
from backend.modules.inspections.schema import (
    InspectionRecordCreateRequest,
    InspectionRecordResponse,
    InspectionRecordUpdateRequest,
)
from backend.modules.vehicles.model import Vehicle
from backend.modules.vehicles.repo import VehicleRepository


class InspectionRecordService:
    """Business logic for vehicle inspection records."""

    def __init__(
        self,
        inspection_repo: InspectionRecordRepository,
        vehicle_repo: VehicleRepository,
        access_request_repo: AccessRequestRepository | None = None,
        access_request_service: AccessRequestService | None = None,
    ) -> None:
        self.inspection_repo: InspectionRecordRepository = inspection_repo
        self.vehicle_repo: VehicleRepository = vehicle_repo
        self.access_repo: AccessRequestRepository | None = access_request_repo
        self.access_service: AccessRequestService | None = access_request_service

    @staticmethod
    def _to_response(
        inspection: InspectionRecord,
    ) -> InspectionRecordResponse:
        return InspectionRecordResponse(
            id=inspection.id,
            vehicle_id=inspection.vehicle_id,
            inspection_type=inspection.inspection_type,
            inspection_date=inspection.inspection_date,
            result=inspection.result,
            valid_until=inspection.valid_until,
            notes=inspection.notes,
            created_by=inspection.created_by,
            created_at=inspection.created_at,
        )

    @staticmethod
    def _validate_dates(
        inspection_date: date,
        valid_until: date,
    ) -> None:
        if valid_until < inspection_date:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail="valid_until must be on or after inspection_date",
            )

    def _is_current_owner(
        self,
        vehicle_id: UUID,
        current_user: CurrentUser,
    ) -> bool:
        if self.access_repo is None:
            return False
        return self.access_repo.is_current_owner(vehicle_id, current_user.id)

    def create_inspection_record(
        self,
        current_user: CurrentUser,
        payload: InspectionRecordCreateRequest,
    ) -> InspectionRecordResponse:
        """Create an inspection record. Only inspection providers are allowed."""
        if current_user.role != UserRoleEnum.INSPECTION_PROVIDER:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Only inspection providers can create inspection records",
            )

        vehicle: Vehicle | None = self.vehicle_repo.get_by_id(payload.vehicle_id)
        if vehicle is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Vehicle not found",
            )

        self._validate_dates(payload.inspection_date, payload.valid_until)

        new_inspection = InspectionRecord(
            vehicle_id=payload.vehicle_id,
            inspection_type=payload.inspection_type,
            inspection_date=payload.inspection_date,
            result=payload.result,
            valid_until=payload.valid_until,
            notes=payload.notes,
            created_by=current_user.id,
        )

        created_inspection = self.inspection_repo.create_inspection_record(
            new_inspection
        )
        return self._to_response(created_inspection)

    def list_vehicle_inspections(
        self,
        current_user: CurrentUser,
        vehicle_id: UUID,
    ) -> list[InspectionRecordResponse]:
        """List inspection records for a vehicle (inspection providers, the current owner, or approved access)."""
        vehicle: Vehicle | None = self.vehicle_repo.get_by_id(vehicle_id)
        if vehicle is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Vehicle not found",
            )

        has_approved = (
            self.access_service.has_active_access(
                vehicle_id=vehicle_id,
                requester_id=current_user.id,
            )
            if self.access_service is not None
            else False
        )

        if (
            current_user.role != UserRoleEnum.INSPECTION_PROVIDER
            and not self._is_current_owner(vehicle_id, current_user)
            and not has_approved
        ):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You do not have permission to access this vehicle",
            )

        records = self.inspection_repo.list_by_vehicle(vehicle_id)
        return [self._to_response(record) for record in records]

    def get_inspection_record(
        self,
        current_user: CurrentUser,
        inspection_id: UUID,
    ) -> InspectionRecordResponse:
        """Fetch an inspection record and enforce creator or owner/approved access."""
        inspection: InspectionRecord | None = self.inspection_repo.get_by_id(
            inspection_id
        )
        if inspection is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Inspection record not found",
            )

        has_approved = (
            self.access_service.has_active_access(
                vehicle_id=inspection.vehicle_id,
                requester_id=current_user.id,
            )
            if self.access_service is not None
            else False
        )

        if (
            inspection.created_by != current_user.id
            and not self._is_current_owner(inspection.vehicle_id, current_user)
            and not has_approved
        ):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You do not have permission to access this inspection record",
            )

        return self._to_response(inspection)

    def update_inspection_record(
        self,
        current_user: CurrentUser,
        inspection_id: UUID,
        payload: InspectionRecordUpdateRequest,
    ) -> InspectionRecordResponse:
        """Update an inspection record while enforcing creator access."""
        inspection: InspectionRecord | None = self.inspection_repo.get_by_id(
            inspection_id
        )
        if inspection is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Inspection record not found",
            )

        if inspection.created_by != current_user.id:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Only the inspection record creator can update this record",
            )

        update_data = payload.model_dump(exclude_unset=True)
        if "valid_until" in update_data and update_data["valid_until"] is None:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail="valid_until cannot be null",
            )

        next_inspection_date: date = update_data.get(
            "inspection_date",
            inspection.inspection_date,
        )
        next_valid_until: date = update_data.get(
            "valid_until",
            inspection.valid_until,
        )
        self._validate_dates(next_inspection_date, next_valid_until)

        updated_inspection = self.inspection_repo.update_inspection_record(
            inspection,
            **update_data,
            clear_notes="notes" in update_data and update_data["notes"] is None,
        )
        return self._to_response(updated_inspection)

    def delete_inspection_record(
        self,
        current_user: CurrentUser,
        inspection_id: UUID,
    ) -> None:
        """Delete an inspection record while enforcing creator access."""
        inspection: InspectionRecord | None = self.inspection_repo.get_by_id(
            inspection_id
        )
        if inspection is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Inspection record not found",
            )

        if inspection.created_by != current_user.id:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Only the inspection record creator can delete this record",
            )

        self.inspection_repo.delete_inspection_record(inspection)

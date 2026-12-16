from uuid import UUID

from fastapi import HTTPException, status

from backend.core.dependencies import CurrentUser
from backend.modules.access_requests.repo import AccessRequestRepository
from backend.modules.access_requests.service import AccessRequestService
from backend.modules.auth_users.model import UserRoleEnum
from backend.modules.services.model import ServiceRecord
from backend.modules.services.repo import ServiceRecordRepository
from backend.modules.services.schema import (
    ServiceRecordCreate,
    ServiceRecordResponse,
    ServiceRecordUpdate,
)
from backend.modules.vehicles.model import Vehicle


class ServiceRecordService:
    """Business logic for vehicle service records."""

    def __init__(
        self,
        service_repo: ServiceRecordRepository,
        access_request_repo: AccessRequestRepository | None = None,
        access_request_service: AccessRequestService | None = None,
    ) -> None:
        self.repo: ServiceRecordRepository = service_repo
        self.access_repo: AccessRequestRepository | None = access_request_repo
        self.access_service: AccessRequestService | None = access_request_service

    @staticmethod
    def _validate_mileage(mileage: int | None) -> None:
        if mileage is not None and (mileage < 0 or mileage > 2_147_483_647):
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail="mileage must be between 0 and 2147483647",
            )

    def _is_current_owner(
        self,
        vehicle_id: UUID,
        current_user: CurrentUser,
    ) -> bool:
        if self.access_repo is None:
            return False
        return self.access_repo.is_current_owner(vehicle_id, current_user.id)

    def list_service_records(
        self,
        current_user: CurrentUser,
    ) -> list[ServiceRecordResponse]:
        """List service records created by the authenticated user."""
        records = self.repo.list_by_creator(current_user.id)

        return [
            ServiceRecordResponse.model_validate(record) for record, _, _ in records
        ]

    def list_vehicle_service_records(
        self,
        vehicle_id: UUID,
        current_user: CurrentUser,
    ) -> list[ServiceRecordResponse]:
        """List service records for a vehicle (service providers, the current owner, or approved access)."""
        vehicle: Vehicle | None = self.repo.get_vehicle_by_id(vehicle_id)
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
            current_user.role != UserRoleEnum.SERVICE_PROVIDER
            and not self._is_current_owner(vehicle_id, current_user)
            and not has_approved
        ):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You do not have permission to access this vehicle",
            )

        records = self.repo.list_by_vehicle(vehicle_id)
        return [
            ServiceRecordResponse.model_validate(record) for record, _, _ in records
        ]

    def get_service_record(
        self,
        record_id: UUID,
        current_user: CurrentUser,
    ) -> ServiceRecordResponse:
        """Get a service record by ID if creator, current owner, or approved requester."""
        record: ServiceRecord | None = self.repo.get_by_id(record_id)
        if record is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Service record not found",
            )

        has_approved = (
            self.access_service.has_active_access(
                vehicle_id=record.vehicle_id,
                requester_id=current_user.id,
            )
            if self.access_service is not None
            else False
        )

        if (
            record.created_by != current_user.id
            and not self._is_current_owner(record.vehicle_id, current_user)
            and not has_approved
        ):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You are not allowed to access this service record",
            )

        return ServiceRecordResponse.model_validate(record)

    def create_service_record(
        self,
        payload: ServiceRecordCreate,
        current_user: CurrentUser,
    ) -> ServiceRecordResponse:
        """Create a service record after validating role and vehicle."""
        if current_user.role != UserRoleEnum.SERVICE_PROVIDER:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Only service providers can create service records",
            )

        vehicle: Vehicle | None = self.repo.get_vehicle_by_id(payload.vehicle_id)
        if vehicle is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Vehicle not found",
            )

        self._validate_mileage(payload.mileage)

        record: ServiceRecord = self.repo.create_service_record(
            vehicle_id=payload.vehicle_id,
            service_date=payload.service_date,
            mileage=payload.mileage,
            description=payload.description,
            created_by=current_user.id,
        )

        return ServiceRecordResponse.model_validate(record)

    def update_service_record(
        self,
        record_id: UUID,
        payload: ServiceRecordUpdate,
        current_user: CurrentUser,
    ) -> ServiceRecordResponse:
        """Update a service record owned by the authenticated creator."""
        record: ServiceRecord | None = self.repo.get_by_id(record_id)
        if record is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Service record not found",
            )

        if record.created_by != current_user.id:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You are not allowed to update this service record",
            )

        self._validate_mileage(payload.mileage)

        record = self.repo.update_service_record(
            record,
            service_date=payload.service_date,
            mileage=payload.mileage,
            description=payload.description,
        )

        return ServiceRecordResponse.model_validate(record)

    def delete_service_record(
        self,
        record_id: UUID,
        current_user: CurrentUser,
    ) -> None:
        """Delete a service record owned by the authenticated creator."""
        record: ServiceRecord | None = self.repo.get_by_id(record_id)
        if record is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Service record not found",
            )

        if record.created_by != current_user.id:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You are not allowed to delete this service record",
            )

        self.repo.delete_service_record(record)

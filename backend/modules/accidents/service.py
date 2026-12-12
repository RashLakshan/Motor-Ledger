from uuid import UUID

from fastapi import HTTPException, status

from backend.core.dependencies import CurrentUser
from backend.modules.access_requests.repo import AccessRequestRepository
from backend.modules.access_requests.service import AccessRequestService
from backend.modules.accidents.model import Accident
from backend.modules.accidents.repo import AccidentRepository
from backend.modules.accidents.schema import (
    AccidentCreate,
    AccidentResponse,
    AccidentUpdate,
)
from backend.modules.auth_users.model import UserRoleEnum
from backend.modules.vehicles.model import Vehicle


class AccidentService:
    """Business logic for vehicle accident reporting and management.

    police_officer can log an accident for any vehicle - it doesn't need the owner's
    sign-off, the same way service/insurance/inspection providers work in their own
    modules. The current owner can also self-report. Viewing a vehicle's accident
    history additionally opens up to anyone with an approved access request.
    """

    def __init__(
        self,
        accident_repo: AccidentRepository,
        access_request_repo: AccessRequestRepository,
        access_request_service: AccessRequestService,
    ) -> None:
        self.repo: AccidentRepository = accident_repo
        self.access_repo: AccessRequestRepository = access_request_repo
        self.access_service: AccessRequestService = access_request_service

    @staticmethod
    def _to_response(
        accident: Accident,
        vehicle: Vehicle,
    ) -> AccidentResponse:
        return AccidentResponse(
            id=accident.id,
            vehicle_id=vehicle.id,
            incident_date=accident.incident_date,
            location=accident.location,
            severity=accident.severity,
            description=accident.description,
            police_report_no=accident.police_report_no,
            created_by=accident.created_by,
            created_at=accident.created_at,
        )

    def _check_create_permission(
        self,
        vehicle_id: UUID,
        current_user: CurrentUser,
    ) -> None:
        """Allow police officers (any vehicle) or the vehicle's current owner."""
        if current_user.role == UserRoleEnum.POLICE_OFFICER:
            return

        if self.access_repo.is_current_owner(vehicle_id, current_user.id):
            return

        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only a police officer or the current vehicle owner can report an accident",
        )

    def _check_view_permission(
        self,
        vehicle_id: UUID,
        current_user: CurrentUser,
    ) -> None:
        """Allow police officers, the current owner, or an approved access request."""
        if current_user.role == UserRoleEnum.POLICE_OFFICER:
            return

        if self.access_repo.is_current_owner(vehicle_id, current_user.id):
            return

        if not self.access_service.has_active_access(
            vehicle_id=vehicle_id,
            requester_id=current_user.id,
        ):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You do not have permission to access this vehicle",
            )

    def _check_accident_permission(
        self,
        accident: Accident,
        current_user: CurrentUser,
    ) -> None:
        """Allow the accident creator or current vehicle owner to update/delete it."""
        if accident.created_by == current_user.id:
            return

        if not self.access_repo.is_current_owner(accident.vehicle_id, current_user.id):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Only the accident creator or current vehicle owner can perform this action",
            )

    def create_accident(
        self,
        payload: AccidentCreate,
        current_user: CurrentUser,
    ) -> AccidentResponse:
        """Report an accident involving a vehicle."""
        vehicle: Vehicle | None = self.repo.get_vehicle_by_id(payload.vehicle_id)

        if vehicle is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Vehicle not found",
            )

        self._check_create_permission(vehicle.id, current_user)

        created_accident: Accident = self.repo.create_accident(
            vehicle_id=vehicle.id,
            incident_date=payload.incident_date,
            location=payload.location,
            severity=payload.severity,
            description=payload.description,
            police_report_no=payload.police_report_no,
            created_by=current_user.id,
        )

        return self._to_response(created_accident, vehicle)

    def list_my_accidents(
        self,
        current_user: CurrentUser,
    ) -> list[AccidentResponse]:
        """List accidents reported by the current user."""
        rows = self.repo.list_by_creator(current_user.id)

        return [self._to_response(accident, vehicle) for accident, vehicle, _ in rows]

    def list_vehicle_accidents(
        self,
        vehicle_id: UUID,
        current_user: CurrentUser,
    ) -> list[AccidentResponse]:
        """List accidents associated with a vehicle."""
        vehicle: Vehicle | None = self.repo.get_vehicle_by_id(vehicle_id)

        if vehicle is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Vehicle not found",
            )

        self._check_view_permission(vehicle.id, current_user)

        rows = self.repo.list_by_vehicle(vehicle.id)

        return [self._to_response(accident, vehicle) for accident, _, _ in rows]

    def update_accident(
        self,
        accident: Accident,
        payload: AccidentUpdate,
        current_user: CurrentUser,
    ) -> AccidentResponse:
        """Update accident details by the creator or current vehicle owner."""
        self._check_accident_permission(accident, current_user)

        updated: Accident = self.repo.update_accident(
            accident,
            incident_date=payload.incident_date,
            location=payload.location,
            severity=payload.severity,
            description=payload.description,
            police_report_no=payload.police_report_no,
        )

        vehicle: Vehicle | None = self.repo.get_vehicle_by_id(updated.vehicle_id)

        if vehicle is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Vehicle not found",
            )

        return self._to_response(updated, vehicle)

    def delete_accident(
        self,
        accident: Accident,
        current_user: CurrentUser,
    ) -> None:
        """Delete an accident by the creator or current vehicle owner."""
        self._check_accident_permission(accident, current_user)

        self.repo.delete_accident(accident)

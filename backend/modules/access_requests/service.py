from datetime import datetime, timedelta, timezone
from uuid import UUID

from fastapi import HTTPException, status

from backend.core.config import Settings
from backend.core.dependencies import CurrentUser
from backend.modules.access_requests.model import (
    AccessRequest,
    AccessRequestStatusEnum,
)
from backend.modules.access_requests.repo import AccessRequestRepository
from backend.modules.access_requests.schema import (
    AccessRequestCreate,
    AccessRequestDecisionEnum,
    AccessRequestRespond,
    AccessRequestResponse,
)
from backend.modules.auth_users.model import User
from backend.modules.vehicles.model import OwnershipHistory, Vehicle


class AccessRequestService:
    """Business logic for consent-based 24-hour vehicle history access."""

    def __init__(
        self,
        access_request_repo: AccessRequestRepository,
        settings: Settings,
    ) -> None:
        self.repo: AccessRequestRepository = access_request_repo
        self.settings: Settings = settings

    @staticmethod
    def _to_response(
        access_request: AccessRequest,
        vehicle: Vehicle,
        requester_name: str | None = None,
    ) -> AccessRequestResponse:
        return AccessRequestResponse(
            id=access_request.id,
            vehicle_id=vehicle.id,
            plate_number=vehicle.plate_number,
            requester_id=access_request.requester_id,
            requester_name=requester_name,
            owner_id=access_request.owner_id,
            status=access_request.status,
            expires_at=access_request.expires_at,
            created_at=access_request.created_at,
        )

    def create_request(
        self,
        payload: AccessRequestCreate,
        current_user: CurrentUser,
    ) -> AccessRequestResponse:
        """Submit a pending access request to the vehicle's current registered owner."""
        vehicle: Vehicle | None = self.repo.get_vehicle_by_id(payload.vehicle_id)
        if vehicle is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Vehicle not found",
            )

        self.repo.expire_stale_requests(
            vehicle_id=vehicle.id,
            requester_id=current_user.id,
        )

        ownership_record: OwnershipHistory | None = self.repo.get_current_owner(
            vehicle.id
        )
        if ownership_record is None or not ownership_record.owner_nic:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Vehicle has no active current owner",
            )

        owner_user: User | None = self.repo.get_user_by_nic(ownership_record.owner_nic)
        if owner_user is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Current vehicle owner does not have an active account",
            )

        if not owner_user.is_active:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Current vehicle owner has deactivated the account",
            )

        if owner_user.id == current_user.id:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="You cannot request history access for your own vehicle",
            )

        if self.repo.has_pending_or_active_approved(
            vehicle_id=vehicle.id,
            requester_id=current_user.id,
        ):
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="An active or pending access request already exists for this vehicle",
            )

        initial_expiry: datetime = datetime.now(timezone.utc) + timedelta(
            days=self.settings.access_request_pending_expire_days
        )
        created_request: AccessRequest = self.repo.create_pending_request(
            vehicle_id=vehicle.id,
            requester_id=current_user.id,
            owner_id=owner_user.id,
            expires_at=initial_expiry,
        )
        return self._to_response(created_request, vehicle)

    def list_my_requests(
        self,
        current_user: CurrentUser,
    ) -> list[AccessRequestResponse]:
        """List outgoing access requests submitted by the current user."""
        self.repo.expire_stale_requests(requester_id=current_user.id)
        rows = self.repo.list_by_requester(current_user.id)
        return [
            self._to_response(req, vehicle, requester_name)
            for req, vehicle, requester_name, _ in rows
        ]

    def list_incoming_requests(
        self,
        current_user: CurrentUser,
    ) -> list[AccessRequestResponse]:
        """List incoming access requests where the current user is the target owner."""
        self.repo.expire_stale_requests(owner_id=current_user.id)
        rows = self.repo.list_by_owner(current_user.id)
        return [
            self._to_response(req, vehicle, requester_name)
            for req, vehicle, requester_name, _ in rows
        ]

    def respond_to_request(
        self,
        access_request: AccessRequest,
        payload: AccessRequestRespond,
    ) -> AccessRequestResponse:
        """Approve (setting UTC expiry) or reject a pending access request."""
        self.repo.expire_stale_requests(vehicle_id=access_request.vehicle_id)

        if access_request.status != AccessRequestStatusEnum.PENDING:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Cannot respond to a request with status '{access_request.status.value}'",
            )

        if payload.decision == AccessRequestDecisionEnum.APPROVE:
            expires_at: datetime = datetime.now(timezone.utc) + timedelta(
                hours=self.settings.access_request_expire_hours
            )
            updated: AccessRequest = self.repo.update_status(
                access_request,
                status_value=AccessRequestStatusEnum.APPROVED,
                expires_at=expires_at,
            )
        else:
            updated = self.repo.update_status(
                access_request,
                status_value=AccessRequestStatusEnum.REJECTED,
                expires_at=access_request.expires_at,
            )

        enriched = self.repo.get_enriched_by_id(updated.id)
        if enriched is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Access request not found",
            )
        req, vehicle, requester_name, _ = enriched
        return self._to_response(req, vehicle, requester_name)

    def has_active_access(
        self,
        *,
        vehicle_id: UUID,
        requester_id: UUID,
    ) -> bool:
        """Check whether requester currently has unexpired approved access for vehicle_id."""
        return self.repo.has_active_approved_access(
            vehicle_id=vehicle_id,
            requester_id=requester_id,
        )

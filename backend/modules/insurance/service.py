from datetime import date
from uuid import UUID

from fastapi import HTTPException, status

from backend.core.dependencies import CurrentUser
from backend.modules.access_requests.repo import AccessRequestRepository
from backend.modules.access_requests.service import AccessRequestService
from backend.modules.auth_users.model import User
from backend.modules.insurance.model import CoverageTypeEnum, Insurance
from backend.modules.insurance.repo import InsuranceRepository
from backend.modules.insurance.schema import (
    InsuranceCreate,
    InsuranceResponse,
    InsuranceUpdate,
)
from backend.modules.vehicles.model import OwnershipHistory, Vehicle


class InsuranceService:
    """Business logic for vehicle insurance management."""

    def __init__(
        self,
        insurance_repo: InsuranceRepository,
        access_request_repo: AccessRequestRepository,
        access_request_service: AccessRequestService,
    ) -> None:
        self.repo: InsuranceRepository = insurance_repo
        self.access_repo: AccessRequestRepository = access_request_repo
        self.access_service: AccessRequestService = access_request_service

    @staticmethod
    def _to_response(
        insurance: Insurance,
        vehicle: Vehicle,
    ) -> InsuranceResponse:
        return InsuranceResponse(
            id=insurance.id,
            vehicle_id=vehicle.id,
            policy_no=insurance.policy_no,
            coverage_type=insurance.coverage_type,
            valid_from=insurance.valid_from,
            valid_to=insurance.valid_to,
            claim_notes=insurance.claim_notes,
            created_by=insurance.created_by,
            created_at=insurance.created_at,
        )

    def _get_current_owner_user(
        self,
        vehicle_id: UUID,
    ) -> User | None:
        """Resolve the current owner's User row via active ownership_history.owner_nic."""
        ownership_record: OwnershipHistory | None = self.access_repo.get_current_owner(
            vehicle_id
        )

        if ownership_record is None or not ownership_record.owner_nic:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Vehicle has no active current owner",
            )

        return self.access_repo.get_user_by_nic(ownership_record.owner_nic)

    def _check_vehicle_access(
        self,
        vehicle_id: UUID,
        current_user: CurrentUser,
    ) -> None:
        """Allow the current owner or a user with active approved access."""
        owner_user: User | None = self._get_current_owner_user(vehicle_id)

        if owner_user is not None and owner_user.id == current_user.id:
            return

        if not self.access_service.has_active_access(
            vehicle_id=vehicle_id,
            requester_id=current_user.id,
        ):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You do not have permission to access this vehicle",
            )

    def _check_insurance_permission(
        self,
        insurance: Insurance,
        current_user: CurrentUser,
    ) -> None:
        """Allow the insurance creator or current vehicle owner."""
        if insurance.created_by == current_user.id:
            return

        owner_user: User | None = self._get_current_owner_user(insurance.vehicle_id)

        if owner_user is None or owner_user.id != current_user.id:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Only the insurance creator or current vehicle owner can perform this action",
            )

    @staticmethod
    def _validate_dates(
        valid_from: date,
        valid_to: date,
    ) -> None:
        """Ensure the insurance expiry date is later than its start date."""
        if valid_to <= valid_from:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail="Insurance valid_to must be later than valid_from",
            )

    def create_insurance(
        self,
        payload: InsuranceCreate,
        current_user: CurrentUser,
    ) -> InsuranceResponse:
        """Create an insurance policy for a vehicle."""
        vehicle: Vehicle | None = self.repo.get_vehicle_by_id(payload.vehicle_id)

        if vehicle is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Vehicle not found",
            )

        self._check_vehicle_access(vehicle.id, current_user)
        self._validate_dates(payload.valid_from, payload.valid_to)

        existing: Insurance | None = self.repo.get_by_policy_no(payload.policy_no)
        if existing is not None:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="An insurance policy with this policy number already exists",
            )

        created_insurance: Insurance = self.repo.create_insurance(
            vehicle_id=vehicle.id,
            policy_no=payload.policy_no,
            coverage_type=payload.coverage_type,
            valid_from=payload.valid_from,
            valid_to=payload.valid_to,
            claim_notes=payload.claim_notes,
            created_by=current_user.id,
        )

        return self._to_response(created_insurance, vehicle)

    def list_my_insurances(
        self,
        current_user: CurrentUser,
    ) -> list[InsuranceResponse]:
        """List insurance policies created by the current user."""
        rows = self.repo.list_by_creator(current_user.id)

        return [self._to_response(insurance, vehicle) for insurance, vehicle, _ in rows]

    def list_vehicle_insurances(
        self,
        vehicle_id: UUID,
        current_user: CurrentUser,
    ) -> list[InsuranceResponse]:
        """List insurance policies associated with a vehicle."""
        vehicle: Vehicle | None = self.repo.get_vehicle_by_id(vehicle_id)

        if vehicle is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Vehicle not found",
            )

        self._check_vehicle_access(vehicle.id, current_user)

        rows = self.repo.list_by_vehicle(vehicle.id)

        return [self._to_response(insurance, vehicle) for insurance, _, _ in rows]

    def update_insurance(
        self,
        insurance: Insurance,
        payload: InsuranceUpdate,
        current_user: CurrentUser,
    ) -> InsuranceResponse:
        """Update insurance details by the creator or current vehicle owner."""
        self._check_insurance_permission(insurance, current_user)

        updates = payload.model_dump(exclude_unset=True)
        required_fields = {
            "policy_no",
            "coverage_type",
            "valid_from",
            "valid_to",
        }

        for field in required_fields:
            if field in updates and updates[field] is None:
                raise HTTPException(
                    status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                    detail=f"{field} cannot be null",
                )

        new_policy_no: str = updates.get("policy_no", insurance.policy_no)
        existing: Insurance | None = self.repo.get_by_policy_no(
            new_policy_no,
            exclude_id=insurance.id,
        )
        if existing is not None:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="An insurance policy with this policy number already exists",
            )

        new_valid_from: date = updates.get("valid_from", insurance.valid_from)
        new_valid_to: date = updates.get("valid_to", insurance.valid_to)
        self._validate_dates(new_valid_from, new_valid_to)

        new_coverage_type: CoverageTypeEnum = updates.get(
            "coverage_type",
            insurance.coverage_type,
        )
        new_claim_notes: str | None = updates.get(
            "claim_notes",
            insurance.claim_notes,
        )

        updated: Insurance = self.repo.update_insurance(
            insurance,
            policy_no=new_policy_no,
            coverage_type=new_coverage_type,
            valid_from=new_valid_from,
            valid_to=new_valid_to,
            claim_notes=new_claim_notes,
        )

        vehicle: Vehicle | None = self.repo.get_vehicle_by_id(updated.vehicle_id)
        if vehicle is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Vehicle not found",
            )

        return self._to_response(updated, vehicle)

    def delete_insurance(
        self,
        insurance: Insurance,
        current_user: CurrentUser,
    ) -> None:
        """Delete an insurance policy by the creator or current vehicle owner."""
        self._check_insurance_permission(insurance, current_user)
        self.repo.delete_insurance(insurance)



from uuid import UUID

from fastapi import HTTPException, status

from backend.core.dependencies import CurrentUser
from backend.modules.access_requests.repo import AccessRequestRepository
from backend.modules.access_requests.service import AccessRequestService
from backend.modules.insurance.model import Insurance
from backend.modules.insurance.repo import InsuranceRepository
from backend.modules.insurance.schema import (
    InsuranceCreate,
    InsuranceUpdate,
    InsuranceResponse,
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

    def _get_current_owner(
        self,
        vehicle_id: UUID,
    ) -> OwnershipHistory:
        """Fetch the current ownership record for a vehicle."""
        ownership_record: OwnershipHistory | None = (
            self.access_repo.get_current_owner(vehicle_id)
        )

        if ownership_record is None or ownership_record.owner_id is None:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Vehicle has no active current owner",
            )

        return ownership_record

    def _check_vehicle_access(
        self,
        vehicle_id: UUID,
        current_user: CurrentUser,
    ) -> None:
        """Allow the current owner or a user with active approved access."""
        ownership_record = self._get_current_owner(vehicle_id)

        if ownership_record.owner_id == current_user.id:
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

        ownership_record = self._get_current_owner(insurance.vehicle_id)

        if ownership_record.owner_id != current_user.id:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Only the insurance creator or current vehicle owner can perform this action",
            )

    @staticmethod
    def _validate_dates(
        valid_from,
        valid_to,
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

        vehicle: Vehicle | None = self.repo.get_vehicle_by_id(
            payload.vehicle_id
        )

        if vehicle is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Vehicle not found",
            )

        self._check_vehicle_access(vehicle.id, current_user)

        self._validate_dates(
            payload.valid_from,
            payload.valid_to,
        )

        existing: Insurance | None = self.repo.get_by_policy_no(
            payload.policy_no
        )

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

        return [
            self._to_response(insurance, vehicle)
            for insurance, vehicle, _ in rows
        ]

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

        return [
            self._to_response(insurance, vehicle)
            for insurance, _, _ in rows
        ]

    def update_insurance(
        self,
        insurance: Insurance,
        payload: InsuranceUpdate,
        current_user: CurrentUser,
    ) -> InsuranceResponse:
        """Update insurance details by the creator or current vehicle owner."""

        self._check_insurance_permission(insurance, current_user)

        # Get only fields explicitly supplied by the client.
        updates = payload.model_dump(exclude_unset=True)

        # Required database fields cannot be explicitly set to None.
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

        new_policy_no = updates.get(
            "policy_no",
            insurance.policy_no,
        )

        # Check policy number uniqueness, excluding this record.
        existing: Insurance | None = self.repo.get_by_policy_no(
            new_policy_no,
            exclude_id=insurance.id,
        )

        if existing is not None:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="An insurance policy with this policy number already exists",
            )

        new_valid_from = updates.get(
            "valid_from",
            insurance.valid_from,
        )

        new_valid_to = updates.get(
            "valid_to",
            insurance.valid_to,
        )

        self._validate_dates(
            new_valid_from,
            new_valid_to,
        )

        updated: Insurance = self.repo.update_insurance(
            insurance,
            policy_no=new_policy_no,
            coverage_type=updates.get(
                "coverage_type",
                insurance.coverage_type,
            ),
            valid_from=new_valid_from,
            valid_to=new_valid_to,
            claim_notes=updates.get(
                "claim_notes",
                insurance.claim_notes,
            ),
        )

        vehicle: Vehicle | None = self.repo.get_vehicle_by_id(
            updated.vehicle_id
        )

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

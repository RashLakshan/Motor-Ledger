from datetime import date
from uuid import UUID

from fastapi import HTTPException, status

from backend.core.dependencies import CurrentUser
from backend.modules.access_requests.repo import AccessRequestRepository
from backend.modules.access_requests.service import AccessRequestService
from backend.modules.auth_users.model import UserRoleEnum
from backend.modules.vehicles.model import (
    OwnershipHistory,
    RegistrationStatusEnum,
    Vehicle,
    VehicleTypeEnum,
)
from backend.modules.vehicles.repo import VehicleRepository
from backend.modules.vehicles.schema import (
    OwnershipHistoryEntryResponse,
    OwnershipTransferRequest,
    OwnershipTransferResponse,
    PublicVehicleLookupResponse,
    VehicleCreate,
    VehicleResponse,
    VehicleUpdate,
)


class VehicleService:
    """Business logic for vehicle registration and ownership management.

    Registering, editing, and transferring ownership of a vehicle is a DMT-admin-only
    flow (the owner physically meets a DMT admin, who verifies their NIC). Vehicle
    owners only ever read: list_my_vehicles / get_vehicle, matched by their own NIC.
    """

    def __init__(
        self,
        vehicle_repo: VehicleRepository,
        access_request_repo: AccessRequestRepository,
        access_request_service: AccessRequestService,
    ) -> None:
        self.repo: VehicleRepository = vehicle_repo
        self.access_repo: AccessRequestRepository = access_request_repo
        self.access_service: AccessRequestService = access_request_service

    def _check_view_permission(
        self,
        vehicle_id: UUID,
        current_user: CurrentUser,
    ) -> None:
        """Allow DMT admin, police, the current owner, or an approved access request."""
        if current_user.role in (UserRoleEnum.DMT_ADMIN, UserRoleEnum.POLICE_OFFICER):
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

    def lookup_by_plate(
        self,
        plate_number: str,
    ) -> PublicVehicleLookupResponse:
        """Public lookup of non-sensitive vehicle summary data by registration plate."""
        cleaned_plate: str = plate_number.strip().upper()
        if not cleaned_plate:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail="plate_number must not be empty",
            )

        vehicle: Vehicle | None = self.repo.get_by_plate_number(cleaned_plate)
        if vehicle is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Vehicle not found",
            )

        return PublicVehicleLookupResponse.model_validate(vehicle)

    def create_vehicle(
        self,
        payload: VehicleCreate,
        current_user: CurrentUser,
    ) -> VehicleResponse:
        """Register a vehicle after enforcing unique vehicle identifiers."""

        existing_plate: Vehicle | None = self.repo.get_by_plate_number(
            payload.plate_number
        )
        if existing_plate is not None:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="A vehicle with this plate number already exists",
            )

        existing_vin: Vehicle | None = self.repo.get_by_vin_chassis(payload.vin_chassis)
        if existing_vin is not None:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="A vehicle with this VIN/chassis number already exists",
            )

        existing_engine: Vehicle | None = self.repo.get_by_engine_no(payload.engine_no)
        if existing_engine is not None:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="A vehicle with this engine number already exists",
            )

        vehicle: Vehicle = self.repo.create(
            plate_number=payload.plate_number,
            vin_chassis=payload.vin_chassis,
            engine_no=payload.engine_no,
            vehicle_type=payload.vehicle_type,
            make=payload.make,
            model=payload.model,
            year=payload.year,
            color=payload.color,
            fuel_type=payload.fuel_type,
        )

        self.repo.create_ownership_history(
            vehicle_id=vehicle.id,
            owner_nic=payload.owner_nic,
            start_date=date.today(),
        )

        return VehicleResponse.model_validate(vehicle)

    def list_vehicles(
        self,
        *,
        vehicle_type: VehicleTypeEnum | None = None,
        reg_status: RegistrationStatusEnum | None = None,
    ) -> list[VehicleResponse]:
        """List all vehicles for DMT management, with optional filters."""
        vehicles: list[Vehicle] = self.repo.list_vehicles(
            vehicle_type=vehicle_type,
            reg_status=reg_status,
        )
        return [VehicleResponse.model_validate(vehicle) for vehicle in vehicles]

    def list_my_vehicles(
        self,
        current_user: CurrentUser,
    ) -> list[VehicleResponse]:
        """List vehicles currently owned by the authenticated user's NIC."""

        user_nic = getattr(current_user, "nic", None)
        if not user_nic:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Authenticated user does not have a NIC configured",
            )

        vehicles: list[Vehicle] = self.repo.list_by_owner_nic(user_nic)
        return [VehicleResponse.model_validate(vehicle) for vehicle in vehicles]

    def get_vehicle(
        self,
        vehicle_id: UUID,
        current_user: CurrentUser,
    ) -> VehicleResponse:
        """Retrieve a vehicle after verifying current ownership."""

        vehicle: Vehicle | None = self.repo.get_by_id(vehicle_id)
        if vehicle is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Vehicle not found",
            )

        if current_user.role != UserRoleEnum.DMT_ADMIN and not self.access_repo.is_current_owner(
            vehicle_id, current_user.id
        ):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You are not the current owner of this vehicle",
            )

        return VehicleResponse.model_validate(vehicle)

    def update_vehicle(
        self,
        vehicle_id: UUID,
        payload: VehicleUpdate,
        current_user: CurrentUser,
    ) -> VehicleResponse:
        """Update vehicle details. DMT-admin only (enforced at the router level)."""

        vehicle: Vehicle | None = self.repo.get_by_id(vehicle_id)
        if vehicle is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Vehicle not found",
            )

        if payload.plate_number is not None:
            existing: Vehicle | None = self.repo.get_by_plate_number(
                payload.plate_number
            )
            if existing is not None and existing.id != vehicle_id:
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail="A vehicle with this plate number already exists",
                )

        if payload.vin_chassis is not None:
            existing = self.repo.get_by_vin_chassis(payload.vin_chassis)
            if existing is not None and existing.id != vehicle_id:
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail="A vehicle with this VIN/chassis number already exists",
                )

        if payload.engine_no is not None:
            existing = self.repo.get_by_engine_no(payload.engine_no)
            if existing is not None and existing.id != vehicle_id:
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail="A vehicle with this engine number already exists",
                )

        vehicle = self.repo.update(
            vehicle,
            **payload.model_dump(exclude_unset=True),
        )

        return VehicleResponse.model_validate(vehicle)

    def list_ownership_history(
        self,
        vehicle_id: UUID,
        current_user: CurrentUser,
    ) -> list[OwnershipHistoryEntryResponse]:
        """List a vehicle's ownership history, oldest first."""
        vehicle: Vehicle | None = self.repo.get_by_id(vehicle_id)
        if vehicle is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Vehicle not found",
            )

        self._check_view_permission(vehicle_id, current_user)

        records: list[OwnershipHistory] = self.repo.list_ownership_history(vehicle_id)
        return [OwnershipHistoryEntryResponse.model_validate(r) for r in records]

    def transfer_ownership(
        self,
        vehicle_id: UUID,
        payload: OwnershipTransferRequest,
    ) -> OwnershipTransferResponse:
        """Close the current ownership record and open a new one for the new owner.

        DMT-admin only (enforced at the router level): the new owner physically
        comes in, the admin verifies their NIC, and the transfer is recorded here.
        """
        vehicle: Vehicle | None = self.repo.get_by_id(vehicle_id)
        if vehicle is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Vehicle not found",
            )

        transfer_date: date = payload.transfer_date or date.today()

        previous_ownership: OwnershipHistory | None = self.repo.get_current_ownership(
            vehicle_id
        )
        previous_owner_nic: str | None = (
            previous_ownership.owner_nic if previous_ownership is not None else None
        )

        if previous_ownership is not None:
            if previous_ownership.start_date > transfer_date:
                raise HTTPException(
                    status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                    detail="transfer_date cannot be before the current ownership's start_date",
                )
            self.repo.end_current_ownership(vehicle_id, transfer_date)

        new_ownership: OwnershipHistory = self.repo.create_ownership_history(
            vehicle_id=vehicle_id,
            owner_nic=payload.new_owner_nic,
            start_date=transfer_date,
        )

        return OwnershipTransferResponse(
            vehicle_id=vehicle.id,
            previous_owner_nic=previous_owner_nic,
            new_owner_nic=new_ownership.owner_nic,
            start_date=new_ownership.start_date,
        )

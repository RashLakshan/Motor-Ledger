from datetime import date
from uuid import UUID

from fastapi import HTTPException, status

from backend.core.dependencies import CurrentUser
from backend.modules.vehicles.model import OwnershipHistory, Vehicle
from backend.modules.vehicles.repo import VehicleRepository
from backend.modules.vehicles.schema import (
    PublicVehicleLookupResponse,
    VehicleCreate,
    VehicleResponse,
    VehicleUpdate,
)


class VehicleService:
    """Business logic for vehicle registration and ownership management."""

    def __init__(self, vehicle_repo: VehicleRepository) -> None:
        self.repo: VehicleRepository = vehicle_repo

    def _is_current_owner(
        self,
        vehicle_id: UUID,
        current_user: CurrentUser,
    ) -> bool:
        ownership: OwnershipHistory | None = self.repo.get_current_ownership(vehicle_id)
        if ownership is None or not ownership.owner_nic:
            return False

        user_nic = getattr(current_user, "nic", None)
        if not user_nic:
            return False

        return ownership.owner_nic.strip().upper() == user_nic.strip().upper()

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

        if not self._is_current_owner(vehicle_id, current_user):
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
        """Update a vehicle after verifying current ownership."""

        vehicle: Vehicle | None = self.repo.get_by_id(vehicle_id)
        if vehicle is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Vehicle not found",
            )

        if not self._is_current_owner(vehicle_id, current_user):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Only the current vehicle owner can update this vehicle",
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

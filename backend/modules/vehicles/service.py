
from datetime import date
from uuid import UUID

from fastapi import HTTPException, status

from backend.core.dependencies import CurrentUser
from backend.modules.vehicles.model import Vehicle
from backend.modules.vehicles.repo import VehicleRepository
from backend.modules.vehicles.schema import (
    VehicleCreate,
    VehicleUpdate,
    VehicleResponse,
)


class VehicleService:
    """Business logic for vehicle registration and ownership management."""

    def __init__(self, vehicle_repo: VehicleRepository) -> None:
        self.repo: VehicleRepository = vehicle_repo

    def create_vehicle(
        self,
        payload: VehicleCreate,
        current_user: CurrentUser,
    ) -> VehicleResponse:
        """Register a vehicle after enforcing unique vehicle identifiers."""

        # Check registration plate number.
        existing_plate: Vehicle | None = self.repo.get_by_plate_number(
            payload.plate_number.strip()
        )

        if existing_plate is not None:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="A vehicle with this plate number already exists",
            )

        # Check VIN / chassis number.
        existing_vin: Vehicle | None = self.repo.get_by_vin_chassis(
            payload.vin_chassis.strip()
        )

        if existing_vin is not None:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="A vehicle with this VIN/chassis number already exists",
            )

        # Check engine number.
        existing_engine: Vehicle | None = self.repo.get_by_engine_no(
            payload.engine_no.strip()
        )

        if existing_engine is not None:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="A vehicle with this engine number already exists",
            )

        # Create vehicle record.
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

        # Create initial ownership history.
        self.repo.create_ownership_history(
            vehicle_id=vehicle.id,
            owner_id=current_user.id,
            start_date=date.today(),
        )

        return VehicleResponse.model_validate(vehicle)

    def list_my_vehicles(
        self,
        current_user: CurrentUser,
    ) -> list[VehicleResponse]:
        """List vehicles currently owned by the authenticated user."""

        vehicles: list[Vehicle] = self.repo.list_by_owner(
            current_user.id
        )

        return [
            VehicleResponse.model_validate(vehicle)
            for vehicle in vehicles
        ]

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

        current_owner_id: UUID | None = self.repo.get_current_owner_id(
            vehicle_id
        )

        if current_owner_id != current_user.id:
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

        current_owner_id: UUID | None = self.repo.get_current_owner_id(
            vehicle_id
        )

        if current_owner_id != current_user.id:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Only the current vehicle owner can update this vehicle",
            )

        # Check duplicate plate number.
        if payload.plate_number is not None:
            existing: Vehicle | None = self.repo.get_by_plate_number(
                payload.plate_number.strip()
            )

            if existing is not None and existing.id != vehicle_id:
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail="A vehicle with this plate number already exists",
                )

        # Check duplicate VIN / chassis number.
        if payload.vin_chassis is not None:
            existing = self.repo.get_by_vin_chassis(
                payload.vin_chassis.strip()
            )

            if existing is not None and existing.id != vehicle_id:
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail="A vehicle with this VIN/chassis number already exists",
                )

        # Check duplicate engine number.
        if payload.engine_no is not None:
            existing = self.repo.get_by_engine_no(
                payload.engine_no.strip()
            )

            if existing is not None and existing.id != vehicle_id:
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail="A vehicle with this engine number already exists",
                )

        # Update vehicle details.
        vehicle = self.repo.update(
            vehicle,
            **payload.model_dump(exclude_unset=True),
        )

        return VehicleResponse.model_validate(vehicle)

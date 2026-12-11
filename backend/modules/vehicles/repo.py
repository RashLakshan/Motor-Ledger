from datetime import date
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.orm import Session
from sqlalchemy.sql.selectable import Select

from backend.modules.vehicles.model import (
    FuelTypeEnum,
    OwnershipHistory,
    RegistrationStatusEnum,
    Vehicle,
    VehicleTypeEnum,
)


class VehicleRepository:
    """Data-access layer for public.vehicles and public.ownership_history."""

    def __init__(self, db: Session) -> None:
        self.db: Session = db

    # --------------------------------------------------
    # Vehicle methods
    # --------------------------------------------------

    def create(
        self,
        *,
        plate_number: str,
        vin_chassis: str,
        engine_no: str,
        vehicle_type: VehicleTypeEnum,
        make: str,
        model: str,
        year: int,
        color: str,
        fuel_type: FuelTypeEnum | None = None,
        reg_status: RegistrationStatusEnum = RegistrationStatusEnum.ACTIVE,
    ) -> Vehicle:
        """Insert a new vehicle row and flush to obtain defaults."""

        vehicle = Vehicle(
            plate_number=plate_number.strip(),
            vin_chassis=vin_chassis.strip(),
            engine_no=engine_no.strip(),
            vehicle_type=vehicle_type,
            make=make.strip(),
            model=model.strip(),
            year=year,
            color=color.strip(),
            fuel_type=fuel_type,
            reg_status=reg_status,
        )

        self.db.add(vehicle)
        self.db.flush()
        return vehicle

    def get_by_id(self, vehicle_id: UUID) -> Vehicle | None:
        """Fetch a vehicle by primary key."""

        stmt: Select[tuple[Vehicle]] = select(Vehicle).where(
            Vehicle.id == vehicle_id
        )

        return self.db.scalar(stmt)

    def get_by_plate_number(self, plate_number: str) -> Vehicle | None:
        """Fetch a vehicle by its registration plate number."""

        stmt: Select[tuple[Vehicle]] = select(Vehicle).where(
            Vehicle.plate_number == plate_number.strip()
        )

        return self.db.scalar(stmt)

    def get_by_vin_chassis(self, vin_chassis: str) -> Vehicle | None:
        """Fetch a vehicle by its VIN or chassis number."""

        stmt: Select[tuple[Vehicle]] = select(Vehicle).where(
            Vehicle.vin_chassis == vin_chassis.strip()
        )

        return self.db.scalar(stmt)

    def get_by_engine_no(self, engine_no: str) -> Vehicle | None:
        """Fetch a vehicle by its engine number."""

        stmt: Select[tuple[Vehicle]] = select(Vehicle).where(
            Vehicle.engine_no == engine_no.strip()
        )

        return self.db.scalar(stmt)

    def list_vehicles(
        self,
        *,
        vehicle_type: VehicleTypeEnum | None = None,
        reg_status: RegistrationStatusEnum | None = None,
    ) -> list[Vehicle]:
        """List vehicles with optional type and registration status filters."""

        stmt: Select[tuple[Vehicle]] = select(Vehicle).order_by(
            Vehicle.created_at.desc()
        )

        if vehicle_type is not None:
            stmt = stmt.where(Vehicle.vehicle_type == vehicle_type)

        if reg_status is not None:
            stmt = stmt.where(Vehicle.reg_status == reg_status)

        return list(self.db.scalars(stmt).all())

    def list_by_owner(self, owner_id: UUID) -> list[Vehicle]:
        """List vehicles currently owned by a particular user."""

        stmt: Select[tuple[Vehicle]] = (
            select(Vehicle)
            .join(
                OwnershipHistory,
                OwnershipHistory.vehicle_id == Vehicle.id,
            )
            .where(
                OwnershipHistory.owner_id == owner_id,
                OwnershipHistory.end_date.is_(None),
            )
            .order_by(Vehicle.created_at.desc())
        )

        return list(self.db.scalars(stmt).all())

    def update(
        self,
        vehicle: Vehicle,
        *,
        plate_number: str | None = None,
        vin_chassis: str | None = None,
        engine_no: str | None = None,
        vehicle_type: VehicleTypeEnum | None = None,
        make: str | None = None,
        model: str | None = None,
        year: int | None = None,
        color: str | None = None,
        fuel_type: FuelTypeEnum | None = None,
        reg_status: RegistrationStatusEnum | None = None,
    ) -> Vehicle:
        """Update mutable fields on an existing vehicle."""

        if plate_number is not None:
            vehicle.plate_number = plate_number.strip()

        if vin_chassis is not None:
            vehicle.vin_chassis = vin_chassis.strip()

        if engine_no is not None:
            vehicle.engine_no = engine_no.strip()

        if vehicle_type is not None:
            vehicle.vehicle_type = vehicle_type

        if make is not None:
            vehicle.make = make.strip()

        if model is not None:
            vehicle.model = model.strip()

        if year is not None:
            vehicle.year = year

        if color is not None:
            vehicle.color = color.strip()

        if fuel_type is not None:
            vehicle.fuel_type = fuel_type

        if reg_status is not None:
            vehicle.reg_status = reg_status

        self.db.flush()
        return vehicle

    # --------------------------------------------------
    # Ownership history methods
    # --------------------------------------------------

    def create_ownership_history(
        self,
        *,
        vehicle_id: UUID,
        owner_nic: str,
        start_date: date,
    ) -> OwnershipHistory:
        """Create an ownership history record for a vehicle using owner NIC."""

        ownership = OwnershipHistory(
            vehicle_id=vehicle_id,
            owner_nic=owner_nic.strip().upper(),
            start_date=start_date,
        )

        self.db.add(ownership)
        self.db.flush()
        return ownership

    def get_current_ownership(
        self,
        vehicle_id: UUID,
    ) -> OwnershipHistory | None:
        """Fetch the current ownership record of a vehicle."""

        stmt: Select[tuple[OwnershipHistory]] = select(
            OwnershipHistory
        ).where(
            OwnershipHistory.vehicle_id == vehicle_id,
            OwnershipHistory.end_date.is_(None),
        )

        return self.db.scalar(stmt)

    def list_by_owner_nic(self, owner_nic: str) -> list[Vehicle]:
        """List vehicles currently owned by a user matching owner_nic."""

        stmt: Select[tuple[Vehicle]] = (
            select(Vehicle)
            .join(
                OwnershipHistory,
                OwnershipHistory.vehicle_id == Vehicle.id,
            )
            .where(
                OwnershipHistory.owner_nic == owner_nic.strip().upper(),
                OwnershipHistory.end_date.is_(None),
            )
            .order_by(Vehicle.created_at.desc())
        )

        return list(self.db.scalars(stmt).all())

    def list_ownership_history(
        self,
        vehicle_id: UUID,
    ) -> list[OwnershipHistory]:
        """List ownership records for a vehicle in chronological order."""

        stmt: Select[tuple[OwnershipHistory]] = (
            select(OwnershipHistory)
            .where(OwnershipHistory.vehicle_id == vehicle_id)
            .order_by(OwnershipHistory.start_date.asc())
        )

        return list(self.db.scalars(stmt).all())

    def end_current_ownership(
        self,
        vehicle_id: UUID,
        end_date: date,
    ) -> OwnershipHistory | None:
        """Close the current ownership record."""

        ownership = self.get_current_ownership(vehicle_id)

        if ownership is None:
            return None

        ownership.end_date = end_date

        self.db.flush()
        return ownership

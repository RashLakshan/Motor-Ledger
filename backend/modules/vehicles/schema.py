from datetime import date, datetime
from uuid import UUID

from backend.core.base_schema import AppBaseModel
from backend.modules.vehicles.model import (
    FuelTypeEnum,
    RegistrationStatusEnum,
    VehicleTypeEnum,
)


class VehicleCreate(AppBaseModel):
    """Request payload to register a new vehicle and initial owner NIC."""

    plate_number: str
    vin_chassis: str
    engine_no: str
    vehicle_type: VehicleTypeEnum
    make: str
    model: str
    year: int
    color: str
    fuel_type: FuelTypeEnum | None = None
    owner_nic: str


class VehicleUpdate(AppBaseModel):
    """Request payload to update vehicle details."""

    plate_number: str | None = None
    vin_chassis: str | None = None
    engine_no: str | None = None
    vehicle_type: VehicleTypeEnum | None = None
    make: str | None = None
    model: str | None = None
    year: int | None = None
    color: str | None = None
    fuel_type: FuelTypeEnum | None = None


class VehicleResponse(AppBaseModel):
    """Outgoing representation of a vehicle."""

    id: UUID
    plate_number: str
    vin_chassis: str
    engine_no: str
    vehicle_type: VehicleTypeEnum
    make: str
    model: str
    year: int
    color: str
    fuel_type: FuelTypeEnum | None = None
    reg_status: RegistrationStatusEnum
    created_at: datetime
    updated_at: datetime


class OwnershipHistoryEntryResponse(AppBaseModel):
    """One row of a vehicle's ownership history."""

    id: UUID
    owner_nic: str
    start_date: date
    end_date: date | None = None


class OwnershipTransferRequest(AppBaseModel):
    """DMT-admin request to transfer a vehicle to a new owner by NIC."""

    new_owner_nic: str
    transfer_date: date | None = None


class OwnershipTransferResponse(AppBaseModel):
    """Outgoing confirmation of an ownership transfer."""

    vehicle_id: UUID
    previous_owner_nic: str | None = None
    new_owner_nic: str
    start_date: date


class PublicVehicleLookupResponse(AppBaseModel):
    """Public-safe vehicle summary returned by plate lookup for unauthenticated users."""

    id: UUID
    plate_number: str
    vehicle_type: VehicleTypeEnum
    make: str
    model: str
    year: int
    color: str
    fuel_type: FuelTypeEnum | None = None
    reg_status: RegistrationStatusEnum

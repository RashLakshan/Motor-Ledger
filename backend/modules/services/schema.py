from datetime import date, datetime
from uuid import UUID

from pydantic import Field

from backend.core.base_schema import AppBaseModel


class ServiceRecordCreate(AppBaseModel):
    """Request payload to create a vehicle service record."""

    vehicle_id: UUID
    service_date: date
    mileage: int | None = Field(default=None, ge=0, le=2_147_483_647)
    description: str


class ServiceRecordUpdate(AppBaseModel):
    """Request payload to update service record details."""

    service_date: date
    mileage: int | None = Field(default=None, ge=0, le=2_147_483_647)
    description: str


class ServiceRecordResponse(AppBaseModel):
    """Outgoing representation of a vehicle service record."""

    id: UUID
    vehicle_id: UUID
    service_date: date
    mileage: int | None = None
    description: str
    created_by: UUID
    created_at: datetime | None = None

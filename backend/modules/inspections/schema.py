
from datetime import date, datetime
from uuid import UUID

from pydantic import Field, field_validator

from backend.core.base_schema import AppBaseModel
from backend.modules.inspection_records.model import (
    InspectionTypeEnum,
    InspectionResultEnum,
)


class InspectionRecordCreateRequest(AppBaseModel):
    """Request to create a vehicle inspection record."""

    vehicle_id: UUID
    inspection_type: InspectionTypeEnum
    inspection_date: date
    result: InspectionResultEnum
    valid_until: date | None = None
    notes: str | None = None

    @field_validator("notes", mode="before")
    @classmethod
    def _empty_str_to_none(cls, value: object) -> object:
        if isinstance(value, str) and value.strip() == "":
            return None
        return value


class InspectionRecordUpdateRequest(AppBaseModel):
    """Allows updating an existing inspection record."""

    inspection_type: InspectionTypeEnum | None = None
    inspection_date: date | None = None
    result: InspectionResultEnum | None = None
    valid_until: date | None = None
    notes: str | None = None

    @field_validator("notes", mode="before")
    @classmethod
    def _empty_str_to_none(cls, value: object) -> object:
        if isinstance(value, str) and value.strip() == "":
            return None
        return value


class InspectionRecordResponse(AppBaseModel):
    """Inspection record response."""

    id: UUID
    vehicle_id: UUID
    inspection_type: InspectionTypeEnum
    inspection_date: date
    result: InspectionResultEnum
    valid_until: date | None = None
    notes: str | None = None
    created_by: UUID
    created_at: datetime | None = None

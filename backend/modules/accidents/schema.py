
from datetime import datetime
from uuid import UUID

from backend.core.base_schema import AppBaseModel
from backend.modules.accidents.model import AccidentSeverityEnum


class AccidentCreate(AppBaseModel):
    """Request payload to report an accident involving a vehicle."""

    vehicle_id: UUID
    incident_date: datetime
    location: str
    severity: AccidentSeverityEnum
    description: str
    police_report_no: str | None = None


class AccidentUpdate(AppBaseModel):
    """Request payload to update accident details."""

    incident_date: datetime
    location: str
    severity: AccidentSeverityEnum
    description: str
    police_report_no: str | None = None


class AccidentResponse(AppBaseModel):
    """Outgoing representation of an accident record."""

    id: UUID
    vehicle_id: UUID
    incident_date: datetime
    location: str
    severity: AccidentSeverityEnum
    description: str
    police_report_no: str | None = None
    created_by: UUID
    created_at: datetime | None = None

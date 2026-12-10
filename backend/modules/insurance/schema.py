
from datetime import date, datetime
from uuid import UUID

from backend.core.base_schema import AppBaseModel
from backend.modules.insurance.model import CoverageTypeEnum


class InsuranceCreate(AppBaseModel):
    """Request payload to create an insurance policy for a vehicle."""

    vehicle_id: UUID
    policy_no: str
    coverage_type: CoverageTypeEnum
    valid_from: date
    valid_to: date
    claim_notes: str | None = None


class InsuranceUpdate(AppBaseModel):
    """Request payload to update insurance policy details."""

    policy_no: str | None = None
    coverage_type: CoverageTypeEnum | None = None
    valid_from: date | None = None
    valid_to: date | None = None
    claim_notes: str | None = None


class InsuranceResponse(AppBaseModel):
    """Outgoing representation of an insurance policy."""

    id: UUID
    vehicle_id: UUID
    policy_no: str
    coverage_type: CoverageTypeEnum
    valid_from: date
    valid_to: date
    claim_notes: str | None = None
    created_by: UUID
    created_at: datetime | None = None

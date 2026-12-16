from datetime import datetime
from enum import StrEnum
from uuid import UUID

from backend.core.base_schema import AppBaseModel
from backend.modules.access_requests.model import AccessRequestStatusEnum


class AccessRequestDecisionEnum(StrEnum):
    APPROVE = "approve"
    REJECT = "reject"


class AccessRequestCreate(AppBaseModel):
    """Request payload to share a vehicle's history for 24 hours."""

    vehicle_id: UUID


class AccessRequestRespond(AppBaseModel):
    """Owner decision payload to approve or reject a pending access request."""

    decision: AccessRequestDecisionEnum


class AccessRequestResponse(AppBaseModel):
    """Outgoing representation of a vehicle history access request."""

    id: UUID
    vehicle_id: UUID
    plate_number: str
    requester_id: UUID
    requester_name: str | None = None
    owner_id: UUID
    status: AccessRequestStatusEnum
    expires_at: datetime | None = None
    created_at: datetime

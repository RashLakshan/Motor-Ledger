from datetime import datetime
from uuid import UUID

from pydantic import Field

from backend.core.base_schema import AppBaseModel
from backend.modules.organizations.model import OrgTypeEnum


class OrganizationCreateRequest(AppBaseModel):
    """Request payload for creating an official institution."""

    name: str = Field(..., min_length=1, max_length=150)
    org_type: OrgTypeEnum
    registration_no: str = Field(..., min_length=1, max_length=100)


class OrganizationUpdateRequest(AppBaseModel):
    """Request payload for updating an organization's name or active status."""

    name: str | None = Field(default=None, min_length=1, max_length=150)
    is_active: bool | None = None


class OrganizationResponse(AppBaseModel):
    """Outgoing representation of an organization."""

    id: UUID
    name: str
    org_type: OrgTypeEnum
    registration_no: str
    is_active: bool
    created_at: datetime

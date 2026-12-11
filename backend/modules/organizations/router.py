from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Query, status

from backend.core.dependencies import DmtAdminDep, OrgServiceDep
from backend.modules.organizations.model import OrgTypeEnum
from backend.modules.organizations.schema import (
    OrganizationCreateRequest,
    OrganizationResponse,
    OrganizationUpdateRequest,
)

router = APIRouter(
    prefix="/organizations",
    tags=["Organizations"],
    dependencies=[DmtAdminDep],
)


@router.get(
    path="",
    response_model=list[OrganizationResponse],
    status_code=status.HTTP_200_OK,
)
def list_organizations(
    service: OrgServiceDep,
    org_type: Annotated[OrgTypeEnum | None, Query()] = None,
    is_active: Annotated[bool | None, Query()] = None,
) -> list[OrganizationResponse]:
    """List organizations for DMT management."""
    return service.list_organizations(org_type=org_type, is_active=is_active)


@router.post(
    path="",
    response_model=OrganizationResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_organization(
    payload: OrganizationCreateRequest,
    service: OrgServiceDep,
) -> OrganizationResponse:
    """Create a new official organization."""
    return service.create_organization(payload)


@router.patch(
    path="/{org_id}",
    response_model=OrganizationResponse,
    status_code=status.HTTP_200_OK,
)
def update_organization(
    org_id: UUID,
    payload: OrganizationUpdateRequest,
    service: OrgServiceDep,
) -> OrganizationResponse:
    """Update an organization's name or active status."""
    return service.update_organization(org_id, payload)

from uuid import UUID

from fastapi import HTTPException

from backend.modules.organizations.model import Organization, OrgTypeEnum
from backend.modules.organizations.repo import OrganizationRepository
from backend.modules.organizations.schema import (
    OrganizationCreateRequest,
    OrganizationResponse,
    OrganizationUpdateRequest,
)


class OrganizationService:
    """Business logic for official institutions in public.organizations."""

    def __init__(self, org_repo: OrganizationRepository) -> None:
        self.repo: OrganizationRepository = org_repo

    def list_organizations(
        self,
        *,
        org_type: OrgTypeEnum | None = None,
        is_active: bool | None = None,
    ) -> list[OrganizationResponse]:
        """List organizations with optional type and active-status filters."""

        orgs: list[Organization] = self.repo.list_organizations(
            org_type=org_type,
            is_active=is_active,
        )

        return [OrganizationResponse.model_validate(org) for org in orgs]

    def create_organization(
        self,
        payload: OrganizationCreateRequest,
    ) -> OrganizationResponse:
        """Create an official institution after enforcing unique registration_no."""

        normalized_reg_no: str = payload.registration_no.strip()
        existing: Organization | None = self.repo.get_by_registration_no(
            normalized_reg_no
        )

        if existing is not None:
            raise HTTPException(
                status_code=409,
                detail="An organization with this registration number already exists",
            )

        org: Organization = self.repo.create(
            name=payload.name,
            org_type=payload.org_type,
            registration_no=normalized_reg_no,
            is_active=True,
        )

        return OrganizationResponse.model_validate(org)

    def update_organization(
        self,
        org_id: UUID,
        payload: OrganizationUpdateRequest,
    ) -> OrganizationResponse:
        """Update an organization's name or active status with safety guards."""

        org: Organization | None = self.repo.get_by_id(org_id)

        if org is None:
            raise HTTPException(
                status_code=404,
                detail="Organization not found",
            )

        if payload.is_active is False and org.org_type == OrgTypeEnum.DMT:
            raise HTTPException(
                status_code=400,
                detail="Cannot deactivate the primary DMT organization",
            )

        org: Organization = self.repo.update(
            org,
            name=payload.name,
            is_active=payload.is_active,
        )

        return OrganizationResponse.model_validate(org)

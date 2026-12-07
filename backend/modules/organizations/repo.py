from uuid import UUID

from sqlalchemy import select
from sqlalchemy.orm import Session
from sqlalchemy.sql.selectable import Select

from backend.modules.organizations.model import Organization, OrgTypeEnum


class OrganizationRepository:
    """Data-access layer for public.organizations."""

    def __init__(self, db: Session) -> None:
        self.db: Session = db

    def create(
        self,
        *,
        name: str,
        org_type: OrgTypeEnum,
        registration_no: str,
        is_active: bool = True,
    ) -> Organization:
        """Insert a new organization row and flush to obtain defaults."""

        org = Organization(
            name=name.strip(),
            org_type=org_type,
            registration_no=registration_no.strip(),
            is_active=is_active,
        )

        self.db.add(org)
        self.db.flush()
        return org

    def get_by_id(self, org_id: UUID) -> Organization | None:
        """Fetch an organization by primary key."""

        stmt: Select[tuple[Organization]] = select(Organization).where(Organization.id == org_id)
        return self.db.scalar(stmt)

    def get_org_type(self, org_id: UUID) -> OrgTypeEnum | None:
        """Fetch an active organization's type."""

        org: Organization | None = self.get_by_id(org_id)

        if org is None:
            return None

        if not org.is_active:
            return None

        return org.org_type


    def get_by_registration_no(self, registration_no: str) -> Organization | None:
        """Fetch an organization by its unique registration number."""

        stmt: Select[tuple[Organization]] = select(Organization).where(
            Organization.registration_no == registration_no.strip()
        )

        return self.db.scalar(stmt)

    def list_organizations(
        self,
        *,
        org_type: OrgTypeEnum | None = None,
        is_active: bool | None = None,
    ) -> list[Organization]:
        """List organizations ordered by name with optional type and status filters."""

        stmt: Select[tuple[Organization]] = select(Organization).order_by(
            Organization.name.asc()
        )

        if org_type is not None:
            stmt = stmt.where(Organization.org_type == org_type)
        if is_active is not None:
            stmt = stmt.where(Organization.is_active == is_active)

        return list(self.db.scalars(stmt).all())

    def update(
        self,
        org: Organization,
        *,
        name: str | None = None,
        is_active: bool | None = None,
    ) -> Organization:
        """Update mutable fields on an existing organization."""

        if name is not None:
            org.name = name.strip()
        if is_active is not None:
            org.is_active = is_active

        self.db.flush()
        return org

from uuid import UUID

from sqlalchemy import select
from sqlalchemy.orm import Session
from sqlalchemy.sql.selectable import Select

from backend.modules.auth_users.model import User, UserRoleEnum
from backend.modules.organizations.model import Organization


class UserRepository:
    """Data-access layer for public.users and joined organization state."""

    def __init__(self, db: Session) -> None:
        self.db: Session = db

    def get_by_id(self, user_id: UUID) -> User | None:
        """Fetch a user by primary key."""

        stmt: Select[tuple[User]] = select(User).where(User.id == user_id)
        return self.db.scalar(stmt)

    def get_user_with_org_name(self, user_id: UUID) -> tuple[User, str | None] | None:
        """Fetch a user along with their organization's name flag (if linked)."""

        stmt = (
            select(User, Organization.name)
            .outerjoin(Organization, User.organization_id == Organization.id)
            .where(User.id == user_id)
        )

        row = self.db.execute(stmt).first()

        if row is None:
            return None

        user, org_name = row
        return user, org_name

    def get_user_by_email_with_org_name(
        self, email: str
    ) -> tuple[User, str | None] | None:
        """Fetch a user along with their organization's name flag (if linked)."""

        stmt = (
            select(User, Organization.name)
            .outerjoin(Organization, User.organization_id == Organization.id)
            .where(User.email == email)
        )

        row = self.db.execute(stmt).first()

        if row is None:
            return None

        user, org_name = row
        return user, org_name

    def get_by_id_with_org_status(
        self, user_id: UUID
    ) -> tuple[User, bool | None] | None:
        """Fetch a user along with their organization's is_active flag (if linked)."""

        stmt = (
            select(User, Organization.is_active)
            .outerjoin(Organization, User.organization_id == Organization.id)
            .where(User.id == user_id)
        )

        row = self.db.execute(stmt).first()

        if row is None:
            return None

        user, org_is_active = row
        return user, org_is_active

    def get_by_email(self, email: str) -> User | None:
        """Fetch a user by email address."""

        stmt: Select[tuple[User]] = select(User).where(User.email == email)
        return self.db.scalar(stmt)

    def get_by_nic(self, nic: str) -> User | None:
        """Fetch a user by national identity card number (NIC)."""

        stmt: Select[tuple[User]] = select(User).where(User.nic == nic)
        return self.db.scalar(stmt)

    def list_users(
        self,
        *,
        role: UserRoleEnum | None = None,
        organization_id: UUID | None = None,
        is_active: bool | None = None,
    ) -> list[tuple[User, str | None]]:
        """List users with optional filters, paired with organization name if present."""

        stmt = (
            select(User, Organization.name)
            .outerjoin(Organization, User.organization_id == Organization.id)
            .order_by(User.created_at.desc())
        )

        if role is not None:
            stmt = stmt.where(User.role == role)
        if organization_id is not None:
            stmt = stmt.where(User.organization_id == organization_id)
        if is_active is not None:
            stmt = stmt.where(User.is_active == is_active)

        return list(self.db.execute(stmt).tuples().all())

    def update_profile(
        self,
        user: User,
        *,
        full_name: str | None,
        phone: str | None,
        nic: str | None,
        address: str | None,
    ) -> User:
        """Update mutable profile fields for a user."""

        if full_name is not None:
            user.full_name = full_name

        if phone is not None:
            user.phone = phone

        if nic is not None:
            user.nic = nic

        if address is not None:
            user.address = address

        self.db.flush()
        return user

    def set_active_status(self, user: User, *, is_active: bool) -> User:
        """Activate or deactivate a user account."""

        user.is_active = is_active
        self.db.flush()
        return user

    def create_user(self, user: User) -> User:
        self.db.add(user)
        self.db.flush()
        self.db.refresh(user)

        return user

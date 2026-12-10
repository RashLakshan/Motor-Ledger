from datetime import datetime
from enum import StrEnum
from typing import TYPE_CHECKING
from uuid import UUID

from sqlalchemy import Boolean, DateTime, Enum, ForeignKey, Index, String, Text, func
from sqlalchemy.dialects.postgresql import UUID as PG_UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from backend.infra.postgres import Base

if TYPE_CHECKING:
    from backend.modules.access_requests.model import AccessRequest
    from backend.modules.organizations.model import Organization
    from backend.modules.insurance.model import Insurance
    from backend.modules.vehicles.model import Accident
    from backend.modules.inspections.model import InspectionRecord


class UserRoleEnum(StrEnum):
    DMT_ADMIN = "dmt_admin"
    PUBLIC_USER = "public_user"
    VEHICLE_OWNER = "vehicle_owner"
    POLICE_OFFICER = "police_officer"
    SERVICE_PROVIDER = "service_provider"
    INSURANCE_PROVIDER = "insurance_provider"
    INSPECTION_PROVIDER = "inspection_provider"


class User(Base):
    __tablename__ = "users"
    __table_args__ = (
        Index("ix_users_role", "role"),
        Index("ix_users_organization_id", "organization_id"),
        Index("ix_users_is_active", "is_active"),
    )

    id: Mapped[UUID] = mapped_column(
        PG_UUID(as_uuid=True),
        ForeignKey("auth.users.id", ondelete="CASCADE"),
        primary_key=True,
    )
    email: Mapped[str] = mapped_column(String(255), unique=True, nullable=False)
    full_name: Mapped[str] = mapped_column(String(150), nullable=False)
    phone: Mapped[str] = mapped_column(String(20), nullable=False)
    nic: Mapped[str] = mapped_column(String(20), unique=True, nullable=False)
    address: Mapped[str] = mapped_column(Text, nullable=False)
    role: Mapped[UserRoleEnum] = mapped_column(
        Enum(
            UserRoleEnum,
            name="user_role_enum",
            values_callable=lambda enum_cls: [item.value for item in enum_cls],
        ),
        nullable=False,
        default=UserRoleEnum.PUBLIC_USER,
        server_default=UserRoleEnum.PUBLIC_USER.value,
    )
    organization_id: Mapped[UUID | None] = mapped_column(
        PG_UUID(as_uuid=True),
        ForeignKey("organizations.id", ondelete="SET NULL"),
        nullable=True,
    )
    is_active: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=True,
        server_default="true",
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )

    organization: Mapped["Organization | None"] = relationship(
        back_populates="users",
    )
    outgoing_access_requests: Mapped[list["AccessRequest"]] = relationship(
        foreign_keys="AccessRequest.requester_id",
        back_populates="requester",
    )
    incoming_access_requests: Mapped[list["AccessRequest"]] = relationship(
        foreign_keys="AccessRequest.owner_id",
        back_populates="owner",
    )

    created_insurances: Mapped[list["Insurance"]] = relationship(
    foreign_keys="Insurance.created_by",
    back_populates="creator",
    )

    created_accidents: Mapped[list["Accident"]] = relationship(
    back_populates="creator"
    )

    created_inspection_records: Mapped[list["InspectionRecord"]] = relationship(
    back_populates="creator",
    foreign_keys="InspectionRecord.created_by",
    )
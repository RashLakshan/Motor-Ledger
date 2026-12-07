from datetime import datetime
from enum import StrEnum
from typing import TYPE_CHECKING
from uuid import UUID, uuid4

from sqlalchemy import Boolean, DateTime, Enum, Index, String, func
from sqlalchemy.dialects.postgresql import UUID as PG_UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from backend.infra.postgres import Base

if TYPE_CHECKING:
    from backend.modules.auth_users.model import User


class OrgTypeEnum(StrEnum):
    DMT = "dmt"
    POLICE = "police"
    INSURANCE = "insurance"
    SERVICE = "service"
    INSPECTION = "inspection"


class Organization(Base):
    __tablename__ = "organizations"
    __table_args__ = (
        Index("ix_organizations_org_type", "org_type"),
        Index("ix_organizations_is_active", "is_active"),
    )

    id: Mapped[UUID] = mapped_column(
        PG_UUID(as_uuid=True),
        primary_key=True,
        default=uuid4,
    )
    name: Mapped[str] = mapped_column(String(150), nullable=False)
    org_type: Mapped[OrgTypeEnum] = mapped_column(
        Enum(
            OrgTypeEnum,
            name="org_type_enum",
            values_callable=lambda enum_cls: [item.value for item in enum_cls],
        ),
        nullable=False,
    )
    registration_no: Mapped[str] = mapped_column(
        String(100),
        unique=True,
        nullable=False,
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

    users: Mapped[list["User"]] = relationship(
        back_populates="organization",
    )

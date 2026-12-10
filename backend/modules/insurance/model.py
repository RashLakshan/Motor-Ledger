
from datetime import date, datetime
from enum import StrEnum
from typing import TYPE_CHECKING
from uuid import UUID, uuid4

from sqlalchemy import Date, DateTime, Enum, ForeignKey, Index, String, Text, func
from sqlalchemy.dialects.postgresql import UUID as PG_UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from backend.infra.postgres import Base

if TYPE_CHECKING:
    from backend.modules.auth_users.model import User
    from backend.modules.vehicles.model import Vehicle


class CoverageTypeEnum(StrEnum):
    THIRD_PARTY = "third_party"
    COMPREHENSIVE = "comprehensive"
    THIRD_PARTY_FIRE_THEFT = "third_party_fire_theft"


class Insurance(Base):
    __tablename__ = "insurances"
    __table_args__ = (
        Index("ix_insurances_vehicle_id", "vehicle_id"),
        Index("ix_insurances_created_by", "created_by"),
        Index("ix_insurances_valid_to", "valid_to"),
    )

    id: Mapped[UUID] = mapped_column(
        PG_UUID(as_uuid=True),
        primary_key=True,
        default=uuid4,
    )

    vehicle_id: Mapped[UUID] = mapped_column(
        PG_UUID(as_uuid=True),
        ForeignKey("vehicles.id", ondelete="CASCADE"),
        nullable=False,
    )

    policy_no: Mapped[str] = mapped_column(
        String,
        unique=True,
        nullable=False,
    )

    coverage_type: Mapped[CoverageTypeEnum] = mapped_column(
        Enum(
            CoverageTypeEnum,
            name="coverage_type_enum",
            values_callable=lambda enum_cls: [item.value for item in enum_cls],
        ),
        nullable=False,
    )

    valid_from: Mapped[date] = mapped_column(
        Date,
        nullable=False,
    )

    valid_to: Mapped[date] = mapped_column(
        Date,
        nullable=False,
    )

    claim_notes: Mapped[str | None] = mapped_column(
        Text,
        nullable=True,
    )

    created_by: Mapped[UUID] = mapped_column(
        PG_UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
    )

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
        server_default=func.now(),
    )

    vehicle: Mapped["Vehicle"] = relationship(
        back_populates="insurances",
    )

    creator: Mapped["User"] = relationship(
        foreign_keys=[created_by],
        back_populates="created_insurances",
    )

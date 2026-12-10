

from datetime import datetime
from enum import StrEnum
from typing import TYPE_CHECKING
from uuid import UUID, uuid4

from sqlalchemy import DateTime, Enum, ForeignKey, Index, String, Text, func
from sqlalchemy.dialects.postgresql import UUID as PG_UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from backend.infra.postgres import Base

if TYPE_CHECKING:
    from backend.modules.auth_users.model import User
    from backend.modules.vehicles.model import Vehicle


class AccidentSeverityEnum(StrEnum):
    LOW = "low"
    MEDIUM = "medium"
    HIGH = "high"
    CRITICAL = "critical"


class Accident(Base):
    __tablename__ = "accidents"
    __table_args__ = (
        Index("ix_accidents_vehicle_id", "vehicle_id"),
        Index("ix_accidents_created_by", "created_by"),
        Index("ix_accidents_severity", "severity"),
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
    incident_date: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
    )
    location: Mapped[str] = mapped_column(
        String,
        nullable=False,
    )
    severity: Mapped[AccidentSeverityEnum] = mapped_column(
        Enum(
            AccidentSeverityEnum,
            name="accident_severity_enum",
            values_callable=lambda enum_cls: [item.value for item in enum_cls],
        ),
        nullable=False,
    )
    description: Mapped[str] = mapped_column(
        Text,
        nullable=False,
    )
    police_report_no: Mapped[str] = mapped_column(
        String,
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

    vehicle: Mapped["Vehicle"] = relationship(back_populates="accidents")
    creator: Mapped["User"] = relationship(
        foreign_keys=[created_by],
        back_populates="created_accidents",
    )

from datetime import date, datetime
from enum import StrEnum
from typing import TYPE_CHECKING
from uuid import UUID, uuid4

from sqlalchemy import Date, DateTime, Enum, ForeignKey, Index, Text, func
from sqlalchemy.dialects.postgresql import UUID as PG_UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from backend.infra.postgres import Base

if TYPE_CHECKING:
    from backend.modules.auth_users.model import User
    from backend.modules.vehicles.model import Vehicle


class InspectionTypeEnum(StrEnum):
    # Replace these examples with your actual database enum values.
    REGULAR = "regular"
    ANNUAL = "annual"
    EMISSION = "emission"


class InspectionResultEnum(StrEnum):
    # Replace these examples with your actual database enum values.
    PASSED = "passed"
    FAILED = "failed"
    CONDITIONAL = "conditional"


class InspectionRecord(Base):
    __tablename__ = "inspection_records"
    __table_args__ = (
        Index("ix_inspection_records_vehicle_id", "vehicle_id"),
        Index("ix_inspection_records_created_by", "created_by"),
        Index("ix_inspection_records_inspection_date", "inspection_date"),
    )

    id: Mapped[UUID] = mapped_column(
        PG_UUID(as_uuid=True),
        primary_key=True,
        default=uuid4,
    )
    vehicle_id: Mapped[UUID] = mapped_column(
        PG_UUID(as_uuid=True),
        ForeignKey("vehicles.id"),
        nullable=False,
    )
    inspection_type: Mapped[InspectionTypeEnum] = mapped_column(
        Enum(
            InspectionTypeEnum,
            name="inspection_type_enum",
            values_callable=lambda enum_cls: [item.value for item in enum_cls],
        ),
        nullable=False,
    )
    inspection_date: Mapped[date] = mapped_column(
        Date,
        nullable=False,
    )
    result: Mapped[InspectionResultEnum] = mapped_column(
        Enum(
            InspectionResultEnum,
            name="inspection_result_enum",
            values_callable=lambda enum_cls: [item.value for item in enum_cls],
        ),
        nullable=False,
    )
    valid_until: Mapped[date | None] = mapped_column(
        Date,
        nullable=True,
    )
    notes: Mapped[str | None] = mapped_column(
        Text,
        nullable=True,
    )
    created_by: Mapped[UUID] = mapped_column(
        PG_UUID(as_uuid=True),
        ForeignKey("users.id"),
        nullable=False,
    )
    created_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
        server_default=func.now(),
    )

    vehicle: Mapped["Vehicle"] = relationship(
        back_populates="inspection_records",
    )
    creator: Mapped["User"] = relationship(
        foreign_keys=[created_by],
        back_populates="created_inspection_records",
    )

from datetime import date, datetime
from enum import StrEnum
from typing import TYPE_CHECKING
from uuid import UUID, uuid4

from sqlalchemy import (
    CheckConstraint,
    Date,
    DateTime,
    Enum,
    ForeignKey,
    Index,
    Integer,
    String,
    func,
)
from sqlalchemy.dialects.postgresql import UUID as PG_UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from backend.infra.postgres import Base

if TYPE_CHECKING:
    from backend.modules.access_requests.model import AccessRequest
    from backend.modules.auth_users.model import User
    from backend.modules.accidents.model import Accident
    from backend.modules.insurance.model import Insurance
    from backend.modules.inspections.model import InspectionRecord

class VehicleTypeEnum(StrEnum):
    MOTORCYCLE = "motorcycle"
    CAR = "car"
    THREE_WHEELER = "three_wheeler"
    VAN = "van"
    TRUCK = "truck"
    BUS = "bus"
    OTHER = "other"


class FuelTypeEnum(StrEnum):
    PETROL = "petrol"
    DIESEL = "diesel"
    ELECTRIC = "electric"
    HYBRID = "hybrid"


class RegistrationStatusEnum(StrEnum):
    ACTIVE = "active"
    SUSPENDED = "suspended"
    CANCELLED = "cancelled"


class Vehicle(Base):
    __tablename__ = "vehicles"
    __table_args__ = (
        CheckConstraint("year >= 1886", name="ck_vehicles_year_valid"),
        Index("ix_vehicles_reg_status", "reg_status"),
        Index("ix_vehicles_vehicle_type", "vehicle_type"),
    )

    id: Mapped[UUID] = mapped_column(
        PG_UUID(as_uuid=True),
        primary_key=True,
        default=uuid4,
    )
    plate_number: Mapped[str] = mapped_column(String(20), unique=True, nullable=False)
    vin_chassis: Mapped[str] = mapped_column(String(50), unique=True, nullable=False)
    engine_no: Mapped[str] = mapped_column(String(50), unique=True, nullable=False)
    vehicle_type: Mapped[VehicleTypeEnum] = mapped_column(
        Enum(
            VehicleTypeEnum,
            name="vehicle_type_enum",
            values_callable=lambda enum_cls: [item.value for item in enum_cls],
        ),
        nullable=False,
    )
    make: Mapped[str] = mapped_column(String(50), nullable=False)
    model: Mapped[str] = mapped_column(String(50), nullable=False)
    year: Mapped[int] = mapped_column(Integer, nullable=False)
    color: Mapped[str] = mapped_column(String(30), nullable=False)
    fuel_type: Mapped[FuelTypeEnum | None] = mapped_column(
        Enum(
            FuelTypeEnum,
            name="fuel_type_enum",
            values_callable=lambda enum_cls: [item.value for item in enum_cls],
        ),
        nullable=True,
    )
    reg_status: Mapped[RegistrationStatusEnum] = mapped_column(
        Enum(
            RegistrationStatusEnum,
            name="registration_status_enum",
            values_callable=lambda enum_cls: [item.value for item in enum_cls],
        ),
        nullable=False,
        default=RegistrationStatusEnum.ACTIVE,
        server_default=RegistrationStatusEnum.ACTIVE.value,
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
        onupdate=func.now(),
    )

    ownership_history: Mapped[list["OwnershipHistory"]] = relationship(
        back_populates="vehicle",
        cascade="all, delete-orphan",
    )
    access_requests: Mapped[list["AccessRequest"]] = relationship(
        back_populates="vehicle",
        cascade="all, delete-orphan",
    )

    accidents: Mapped[list["Accident"]] = relationship(back_populates="vehicle")

class OwnershipHistory(Base):
    __tablename__ = "ownership_history"
    __table_args__ = (
        CheckConstraint(
            "end_date IS NULL OR end_date >= start_date",
            name="ck_ownership_history_date_range",
        ),
        Index("ix_ownership_history_vehicle_id", "vehicle_id"),
        Index("ix_ownership_history_owner_nic", "owner_nic"),
        Index(
            "uq_ownership_history_active_owner",
            "vehicle_id",
            unique=True,
            postgresql_where="end_date IS NULL",
            )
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
    owner_id: Mapped[UUID] = mapped_column(PG_UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    start_date: Mapped[date] = mapped_column(Date, nullable=False)
    end_date: Mapped[date | None] = mapped_column(Date, nullable=True)

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )

    vehicle: Mapped["Vehicle"] = relationship(back_populates="ownership_history")

    insurances: Mapped[list["Insurance"]] = relationship(back_populates="vehicle",)

    inspection_records: Mapped[list["InspectionRecord"]] = relationship(
    back_populates="vehicle",
    )
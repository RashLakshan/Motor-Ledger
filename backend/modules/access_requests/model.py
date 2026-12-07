from datetime import datetime
from enum import StrEnum
from typing import TYPE_CHECKING
from uuid import UUID, uuid4

from sqlalchemy import DateTime, Enum, ForeignKey, Index, func
from sqlalchemy.dialects.postgresql import UUID as PG_UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from backend.infra.postgres import Base

if TYPE_CHECKING:
    from backend.modules.auth_users.model import User
    from backend.modules.vehicles.model import Vehicle

class AccessRequestStatusEnum(StrEnum):
    PENDING = "pending"
    APPROVED = "approved"
    REJECTED = "rejected"
    EXPIRED = "expired"


class AccessRequest(Base):
    __tablename__ = "access_requests"
    __table_args__ = (
        Index("ix_access_requests_vehicle_id", "vehicle_id"),
        Index("ix_access_requests_requester_id", "requester_id"),
        Index("ix_access_requests_owner_id", "owner_id"),
        Index("ix_access_requests_status", "status"),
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
    requester_id: Mapped[UUID] = mapped_column(
        PG_UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
    )
    owner_id: Mapped[UUID] = mapped_column(
        PG_UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
    )
    status: Mapped[AccessRequestStatusEnum] = mapped_column(
        Enum(
            AccessRequestStatusEnum,
            name="access_request_status_enum",
            values_callable=lambda enum_cls: [item.value for item in enum_cls],
        ),
        nullable=False,
        default=AccessRequestStatusEnum.PENDING,
        server_default=AccessRequestStatusEnum.PENDING.value,
    )
    expires_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )

    vehicle: Mapped["Vehicle"] = relationship(back_populates="access_requests")
    requester: Mapped["User"] = relationship(
        foreign_keys=[requester_id],
        back_populates="outgoing_access_requests",
    )
    owner: Mapped["User"] = relationship(
        foreign_keys=[owner_id],
        back_populates="incoming_access_requests",
    )

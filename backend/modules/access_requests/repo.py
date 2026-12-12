from datetime import datetime, timezone
from uuid import UUID

from sqlalchemy import select, update
from sqlalchemy.orm import Session, aliased
from sqlalchemy.sql.selectable import Select

from backend.modules.access_requests.model import (
    AccessRequest,
    AccessRequestStatusEnum,
)
from backend.modules.auth_users.model import User
from backend.modules.vehicles.model import OwnershipHistory, Vehicle


class AccessRequestRepository:
    """Data-access layer for public.access_requests and related lookups."""

    def __init__(self, db: Session) -> None:
        self.db: Session = db

    def get_by_id(self, request_id: UUID) -> AccessRequest | None:
        """Fetch an access request by primary key."""
        stmt: Select[tuple[AccessRequest]] = select(AccessRequest).where(
            AccessRequest.id == request_id
        )
        return self.db.scalar(stmt)

    def get_vehicle_by_id(self, vehicle_id: UUID) -> Vehicle | None:
        """Fetch a vehicle by ID."""
        stmt: Select[tuple[Vehicle]] = select(Vehicle).where(Vehicle.id == vehicle_id)
        return self.db.scalar(stmt)

    def get_vehicle_by_plate(self, plate_number: str) -> Vehicle | None:
        """Fetch a vehicle by normalized plate number."""
        normalized: str = "".join(plate_number.strip().upper().split())
        stmt: Select[tuple[Vehicle]] = select(Vehicle).where(
            Vehicle.plate_number == normalized
        )
        return self.db.scalar(stmt)

    def get_owner_by_id(self, owner_id: UUID) -> User | None:
        """Fetch a user by owner ID."""
        stmt: Select[tuple[User]] = select(User).where(User.id == owner_id)
        return self.db.scalar(stmt)

    def get_user_by_nic(self, nic: str) -> User | None:
        """Fetch a user by normalized NIC."""
        normalized_nic: str = nic.strip().upper()
        stmt: Select[tuple[User]] = select(User).where(User.nic == normalized_nic)
        return self.db.scalar(stmt)

    def get_current_owner(self, vehicle_id: UUID) -> OwnershipHistory | None:
        """Fetch the active ownership row (end_date is NULL) for a vehicle."""
        stmt: Select[tuple[OwnershipHistory]] = (
            select(OwnershipHistory)
            .where(
                OwnershipHistory.vehicle_id == vehicle_id,
                OwnershipHistory.end_date.is_(None),
            )
            .order_by(OwnershipHistory.start_date.desc())
        )
        return self.db.scalar(stmt)

    def is_current_owner(self, vehicle_id: UUID, user_id: UUID) -> bool:
        """Check if user_id matches the current owner resolved from ownership_history.owner_nic.

        Single shared implementation of "is this user the current vehicle owner" -
        used everywhere that check is needed instead of each module re-deriving it.
        """
        current_owner: OwnershipHistory | None = self.get_current_owner(vehicle_id)
        if current_owner is None or not current_owner.owner_nic:
            return False

        owner_user: User | None = self.get_user_by_nic(current_owner.owner_nic)
        return owner_user is not None and owner_user.id == user_id

    def expire_stale_requests(
        self,
        *,
        vehicle_id: UUID | None = None,
        requester_id: UUID | None = None,
        owner_id: UUID | None = None,
    ) -> None:
        """Mark pending/approved requests whose expires_at has passed as expired.

        expires_at holds two different windows depending on status: for a PENDING
        request it's the 7-day auto-expiry if the owner never responds; for an
        APPROVED request it's the 24-hour viewing window. Either way, once it's in
        the past the request is simply EXPIRED.
        """
        now_utc: datetime = datetime.now(timezone.utc)
        stmt = (
            update(AccessRequest)
            .where(
                AccessRequest.status.in_(
                    [
                        AccessRequestStatusEnum.PENDING,
                        AccessRequestStatusEnum.APPROVED,
                    ]
                ),
                AccessRequest.expires_at <= now_utc,
            )
            .values(status=AccessRequestStatusEnum.EXPIRED)
        )
        if vehicle_id is not None:
            stmt = stmt.where(AccessRequest.vehicle_id == vehicle_id)
        if requester_id is not None:
            stmt = stmt.where(AccessRequest.requester_id == requester_id)
        if owner_id is not None:
            stmt = stmt.where(AccessRequest.owner_id == owner_id)

        self.db.execute(stmt)
        self.db.flush()

    def has_pending_or_active_approved(
        self,
        *,
        vehicle_id: UUID,
        requester_id: UUID,
    ) -> bool:
        """Check if requester already has a pending or unexpired approved request."""
        now_utc: datetime = datetime.now(timezone.utc)
        stmt: Select[tuple[UUID]] = select(AccessRequest.id).where(
            AccessRequest.vehicle_id == vehicle_id,
            AccessRequest.requester_id == requester_id,
            (AccessRequest.status == AccessRequestStatusEnum.PENDING)
            | (
                (AccessRequest.status == AccessRequestStatusEnum.APPROVED)
                & (AccessRequest.expires_at > now_utc)
            ),
        )
        return self.db.execute(stmt).first() is not None

    def create_pending_request(
        self,
        *,
        vehicle_id: UUID,
        requester_id: UUID,
        owner_id: UUID,
        expires_at: datetime,
    ) -> AccessRequest:
        """Insert a new pending access request."""
        req = AccessRequest(
            vehicle_id=vehicle_id,
            requester_id=requester_id,
            owner_id=owner_id,
            status=AccessRequestStatusEnum.PENDING,
            expires_at=expires_at,
        )
        self.db.add(req)
        self.db.flush()
        return req

    def list_by_requester(
        self,
        requester_id: UUID,
    ) -> list[tuple[AccessRequest, Vehicle, str, str]]:
        """List outgoing requests with vehicle summary, requester name, and owner name."""
        requester_user = aliased(User)
        owner_user = aliased(User)
        stmt = (
            select(
                AccessRequest,
                Vehicle,
                requester_user.full_name,
                owner_user.full_name,
            )
            .join(Vehicle, AccessRequest.vehicle_id == Vehicle.id)
            .join(requester_user, AccessRequest.requester_id == requester_user.id)
            .join(owner_user, AccessRequest.owner_id == owner_user.id)
            .where(AccessRequest.requester_id == requester_id)
            .order_by(AccessRequest.created_at.desc())
        )
        return list(self.db.execute(stmt).tuples().all())

    def list_by_owner(
        self,
        owner_id: UUID,
    ) -> list[tuple[AccessRequest, Vehicle, str, str]]:
        """List incoming requests with vehicle summary, requester name, and owner name."""
        requester_user = aliased(User)
        owner_user = aliased(User)
        stmt = (
            select(
                AccessRequest,
                Vehicle,
                requester_user.full_name,
                owner_user.full_name,
            )
            .join(Vehicle, AccessRequest.vehicle_id == Vehicle.id)
            .join(requester_user, AccessRequest.requester_id == requester_user.id)
            .join(owner_user, AccessRequest.owner_id == owner_user.id)
            .where(AccessRequest.owner_id == owner_id)
            .order_by(AccessRequest.created_at.desc())
        )
        return list(self.db.execute(stmt).tuples().all())

    def get_enriched_by_id(
        self,
        request_id: UUID,
    ) -> tuple[AccessRequest, Vehicle, str, str] | None:
        """Fetch a single request joined with vehicle and usernames."""
        requester_user = aliased(User)
        owner_user = aliased(User)
        stmt = (
            select(
                AccessRequest,
                Vehicle,
                requester_user.full_name,
                owner_user.full_name,
            )
            .join(Vehicle, AccessRequest.vehicle_id == Vehicle.id)
            .join(requester_user, AccessRequest.requester_id == requester_user.id)
            .join(owner_user, AccessRequest.owner_id == owner_user.id)
            .where(AccessRequest.id == request_id)
        )
        row = self.db.execute(stmt).first()
        if row is None:
            return None
        req, vehicle, requester_name, owner_name = row
        return req, vehicle, requester_name, owner_name

    def update_status(
        self,
        access_request: AccessRequest,
        *,
        status_value: AccessRequestStatusEnum,
        expires_at: datetime,
    ) -> AccessRequest:
        """Update status and expiration timestamp on a request."""
        access_request.status = status_value
        access_request.expires_at = expires_at
        self.db.flush()
        return access_request

    def has_active_approved_access(
        self,
        *,
        vehicle_id: UUID,
        requester_id: UUID,
    ) -> bool:
        """Return True iff an unexpired approved request exists, expiring stale ones."""
        self.expire_stale_requests(
            vehicle_id=vehicle_id,
            requester_id=requester_id,
        )
        now_utc: datetime = datetime.now(timezone.utc)
        stmt: Select[tuple[UUID]] = select(AccessRequest.id).where(
            AccessRequest.vehicle_id == vehicle_id,
            AccessRequest.requester_id == requester_id,
            AccessRequest.status == AccessRequestStatusEnum.APPROVED,
            AccessRequest.expires_at > now_utc,
        )
        return self.db.execute(stmt).first() is not None

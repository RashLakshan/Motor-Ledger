
from datetime import date
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.orm import Session, aliased
from sqlalchemy.sql.selectable import Select

from backend.modules.insurance.model import Insurance, CoverageTypeEnum
from backend.modules.auth_users.model import User
from backend.modules.vehicles.model import Vehicle


class InsuranceRepository:
    """Data-access layer for public.insurances and related lookups."""

    def __init__(self, db: Session) -> None:
        self.db: Session = db

    def get_by_id(self, insurance_id: UUID) -> Insurance | None:
        """Fetch an insurance record by primary key."""
        stmt: Select[tuple[Insurance]] = select(Insurance).where(
            Insurance.id == insurance_id
        )
        return self.db.scalar(stmt)

    def get_by_policy_no(
        self,
        policy_no: str,
        exclude_id: UUID | None = None,
    ) -> Insurance | None:
        """Fetch an insurance record by policy number."""
        stmt: Select[tuple[Insurance]] = select(Insurance).where(
            Insurance.policy_no == policy_no
        )

        if exclude_id is not None:
            stmt = stmt.where(Insurance.id != exclude_id)

        return self.db.scalar(stmt)

    def get_vehicle_by_id(self, vehicle_id: UUID) -> Vehicle | None:
        """Fetch a vehicle by ID."""
        stmt: Select[tuple[Vehicle]] = select(Vehicle).where(
            Vehicle.id == vehicle_id
        )
        return self.db.scalar(stmt)

    def get_creator_by_id(self, creator_id: UUID) -> User | None:
        """Fetch a user by creator ID."""
        stmt: Select[tuple[User]] = select(User).where(
            User.id == creator_id
        )
        return self.db.scalar(stmt)

    def create_insurance(
        self,
        *,
        vehicle_id: UUID,
        policy_no: str,
        coverage_type: CoverageTypeEnum,
        valid_from: date,
        valid_to: date,
        claim_notes: str | None,
        created_by: UUID,
    ) -> Insurance:
        """Insert a new insurance record."""
        insurance = Insurance(
            vehicle_id=vehicle_id,
            policy_no=policy_no,
            coverage_type=coverage_type,
            valid_from=valid_from,
            valid_to=valid_to,
            claim_notes=claim_notes,
            created_by=created_by,
        )
        self.db.add(insurance)
        self.db.flush()
        return insurance

    def list_by_vehicle(
        self,
        vehicle_id: UUID,
    ) -> list[tuple[Insurance, Vehicle, str]]:
        """List insurance policies belonging to a vehicle with creator names."""
        creator_user = aliased(User)

        stmt = (
            select(
                Insurance,
                Vehicle,
                creator_user.full_name,
            )
            .join(Vehicle, Insurance.vehicle_id == Vehicle.id)
            .join(creator_user, Insurance.created_by == creator_user.id)
            .where(Insurance.vehicle_id == vehicle_id)
            .order_by(Insurance.valid_to.desc())
        )
        return list(self.db.execute(stmt).tuples().all())

    def list_by_creator(
        self,
        creator_id: UUID,
    ) -> list[tuple[Insurance, Vehicle, str]]:
        """List insurance policies created by a user with vehicle and creator details."""
        creator_user = aliased(User)

        stmt = (
            select(
                Insurance,
                Vehicle,
                creator_user.full_name,
            )
            .join(Vehicle, Insurance.vehicle_id == Vehicle.id)
            .join(creator_user, Insurance.created_by == creator_user.id)
            .where(Insurance.created_by == creator_id)
            .order_by(Insurance.created_at.desc())
        )
        return list(self.db.execute(stmt).tuples().all())

    def get_enriched_by_id(
        self,
        insurance_id: UUID,
    ) -> tuple[Insurance, Vehicle, str] | None:
        """Fetch a single insurance record with vehicle and creator information."""
        creator_user = aliased(User)

        stmt = (
            select(
                Insurance,
                Vehicle,
                creator_user.full_name,
            )
            .join(Vehicle, Insurance.vehicle_id == Vehicle.id)
            .join(creator_user, Insurance.created_by == creator_user.id)
            .where(Insurance.id == insurance_id)
        )

        row = self.db.execute(stmt).first()

        if row is None:
            return None

        insurance, vehicle, creator_name = row
        return insurance, vehicle, creator_name

    def update_insurance(
        self,
        insurance: Insurance,
        *,
        policy_no: str,
        coverage_type: CoverageTypeEnum,
        valid_from: date,
        valid_to: date,
        claim_notes: str | None,
    ) -> Insurance:
        """Update insurance details."""
        insurance.policy_no = policy_no
        insurance.coverage_type = coverage_type
        insurance.valid_from = valid_from
        insurance.valid_to = valid_to
        insurance.claim_notes = claim_notes

        self.db.flush()
        return insurance

    def delete_insurance(
        self,
        insurance: Insurance,
    ) -> None:
        """Delete an insurance record."""
        self.db.delete(insurance)
        self.db.flush()

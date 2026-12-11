from datetime import datetime
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.orm import Session, aliased
from sqlalchemy.sql.selectable import Select

from backend.modules.accidents.model import Accident, AccidentSeverityEnum
from backend.modules.auth_users.model import User
from backend.modules.vehicles.model import Vehicle


class AccidentRepository:
    """Data-access layer for public.accident_records and related lookups."""

    def __init__(self, db: Session) -> None:
        self.db: Session = db

    def get_by_id(self, accident_id: UUID) -> Accident | None:
        """Fetch an accident by primary key."""
        stmt: Select[tuple[Accident]] = select(Accident).where(
            Accident.id == accident_id
        )
        return self.db.scalar(stmt)

    def get_vehicle_by_id(self, vehicle_id: UUID) -> Vehicle | None:
        """Fetch a vehicle by ID."""
        stmt: Select[tuple[Vehicle]] = select(Vehicle).where(Vehicle.id == vehicle_id)
        return self.db.scalar(stmt)

    def get_creator_by_id(self, creator_id: UUID) -> User | None:
        """Fetch a user by creator ID."""
        stmt: Select[tuple[User]] = select(User).where(User.id == creator_id)
        return self.db.scalar(stmt)

    def create_accident(
        self,
        *,
        vehicle_id: UUID,
        incident_date: datetime,
        location: str,
        severity: AccidentSeverityEnum,
        description: str,
        police_report_no: str | None,
        created_by: UUID,
    ) -> Accident:
        """Insert a new accident record."""
        accident = Accident(
            vehicle_id=vehicle_id,
            incident_date=incident_date,
            location=location,
            severity=severity,
            description=description,
            police_report_no=police_report_no,
            created_by=created_by,
        )
        self.db.add(accident)
        self.db.flush()
        return accident

    def list_by_vehicle(
        self,
        vehicle_id: UUID,
    ) -> list[tuple[Accident, Vehicle, str]]:
        """List accidents belonging to a vehicle with creator names."""
        creator_user = aliased(User)

        stmt = (
            select(
                Accident,
                Vehicle,
                creator_user.full_name,
            )
            .join(Vehicle, Accident.vehicle_id == Vehicle.id)
            .join(creator_user, Accident.created_by == creator_user.id)
            .where(Accident.vehicle_id == vehicle_id)
            .order_by(Accident.incident_date.desc())
        )
        return list(self.db.execute(stmt).tuples().all())

    def list_by_creator(
        self,
        creator_id: UUID,
    ) -> list[tuple[Accident, Vehicle, str]]:
        """List accidents reported by a user with vehicle and creator details."""
        creator_user = aliased(User)

        stmt = (
            select(
                Accident,
                Vehicle,
                creator_user.full_name,
            )
            .join(Vehicle, Accident.vehicle_id == Vehicle.id)
            .join(creator_user, Accident.created_by == creator_user.id)
            .where(Accident.created_by == creator_id)
            .order_by(Accident.created_at.desc())
        )
        return list(self.db.execute(stmt).tuples().all())

    def get_enriched_by_id(
        self,
        accident_id: UUID,
    ) -> tuple[Accident, Vehicle, str] | None:
        """Fetch a single accident with vehicle and creator information."""
        creator_user = aliased(User)

        stmt = (
            select(
                Accident,
                Vehicle,
                creator_user.full_name,
            )
            .join(Vehicle, Accident.vehicle_id == Vehicle.id)
            .join(creator_user, Accident.created_by == creator_user.id)
            .where(Accident.id == accident_id)
        )

        row = self.db.execute(stmt).first()

        if row is None:
            return None

        accident, vehicle, creator_name = row
        return accident, vehicle, creator_name

    def update_accident(
        self,
        accident: Accident,
        *,
        incident_date: datetime,
        location: str,
        severity: AccidentSeverityEnum,
        description: str,
        police_report_no: str | None,
    ) -> Accident:
        """Update accident details."""
        accident.incident_date = incident_date
        accident.location = location
        accident.severity = severity
        accident.description = description
        accident.police_report_no = police_report_no

        self.db.flush()
        return accident

    def delete_accident(
        self,
        accident: Accident,
    ) -> None:
        """Delete an accident record."""
        self.db.delete(accident)
        self.db.flush()

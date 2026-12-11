

from datetime import date
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.orm import Session, aliased
from sqlalchemy.sql.selectable import Select

from backend.modules.service_records.model import ServiceRecord
from backend.modules.auth_users.model import User
from backend.modules.vehicles.model import Vehicle


class ServiceRecordRepository:
    """Data-access layer for public.service_records and related lookups."""

    def __init__(self, db: Session) -> None:
        self.db: Session = db

    def get_by_id(self, record_id: UUID) -> ServiceRecord | None:
        """Fetch a service record by primary key."""
        stmt: Select[tuple[ServiceRecord]] = select(ServiceRecord).where(
            ServiceRecord.id == record_id
        )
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

    def create_service_record(
        self,
        *,
        vehicle_id: UUID,
        service_date: date,
        mileage: int | None,
        description: str,
        created_by: UUID,
    ) -> ServiceRecord:
        """Insert a new vehicle service record."""
        service_record = ServiceRecord(
            vehicle_id=vehicle_id,
            service_date=service_date,
            mileage=mileage,
            description=description,
            created_by=created_by,
        )

        self.db.add(service_record)
        self.db.flush()

        return service_record

    def list_by_vehicle(
        self,
        vehicle_id: UUID,
    ) -> list[tuple[ServiceRecord, Vehicle, str]]:
        """List service records belonging to a vehicle with creator names."""
        creator_user = aliased(User)

        stmt = (
            select(
                ServiceRecord,
                Vehicle,
                creator_user.full_name,
            )
            .join(Vehicle, ServiceRecord.vehicle_id == Vehicle.id)
            .join(
                creator_user,
                ServiceRecord.created_by == creator_user.id,
            )
            .where(ServiceRecord.vehicle_id == vehicle_id)
            .order_by(ServiceRecord.service_date.desc())
        )

        return list(self.db.execute(stmt).tuples().all())

    def list_by_creator(
        self,
        creator_id: UUID,
    ) -> list[tuple[ServiceRecord, Vehicle, str]]:
        """List service records created by a user with vehicle and creator details."""
        creator_user = aliased(User)

        stmt = (
            select(
                ServiceRecord,
                Vehicle,
                creator_user.full_name,
            )
            .join(Vehicle, ServiceRecord.vehicle_id == Vehicle.id)
            .join(
                creator_user,
                ServiceRecord.created_by == creator_user.id,
            )
            .where(ServiceRecord.created_by == creator_id)
            .order_by(ServiceRecord.created_at.desc())
        )

        return list(self.db.execute(stmt).tuples().all())

    def get_enriched_by_id(
        self,
        record_id: UUID,
    ) -> tuple[ServiceRecord, Vehicle, str] | None:
        """Fetch a service record with vehicle and creator information."""
        creator_user = aliased(User)

        stmt = (
            select(
                ServiceRecord,
                Vehicle,
                creator_user.full_name,
            )
            .join(Vehicle, ServiceRecord.vehicle_id == Vehicle.id)
            .join(
                creator_user,
                ServiceRecord.created_by == creator_user.id,
            )
            .where(ServiceRecord.id == record_id)
        )

        row = self.db.execute(stmt).first()

        if row is None:
            return None

        service_record, vehicle, creator_name = row

        return service_record, vehicle, creator_name

    def update_service_record(
        self,
        service_record: ServiceRecord,
        *,
        service_date: date,
        mileage: int | None,
        description: str,
    ) -> ServiceRecord:
        """Update service record details."""
        service_record.service_date = service_date
        service_record.mileage = mileage
        service_record.description = description

        self.db.flush()

        return service_record

    def delete_service_record(
        self,
        service_record: ServiceRecord,
    ) -> None:
        """Delete a service record."""
        self.db.delete(service_record)
        self.db.flush()

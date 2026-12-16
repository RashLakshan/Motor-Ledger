from uuid import UUID

from sqlalchemy import select
from sqlalchemy.orm import Session
from sqlalchemy.sql.selectable import Select

from backend.modules.inspections.model import InspectionRecord
from backend.modules.vehicles.model import Vehicle


class InspectionRecordRepository:
    """Data-access layer for public.inspection_records."""

    def __init__(self, db: Session) -> None:
        self.db: Session = db

    def get_by_id(self, inspection_id: UUID) -> InspectionRecord | None:
        """Fetch an inspection record by primary key."""
        stmt: Select[tuple[InspectionRecord]] = select(InspectionRecord).where(
            InspectionRecord.id == inspection_id
        )
        return self.db.scalar(stmt)

    def create_inspection_record(
        self,
        inspection_record: InspectionRecord,
    ) -> InspectionRecord:
        """Create a new inspection record."""
        self.db.add(inspection_record)
        self.db.flush()
        self.db.refresh(inspection_record)
        return inspection_record

    def update_inspection_record(
        self,
        inspection_record: InspectionRecord,
        *,
        inspection_type=None,
        inspection_date=None,
        result=None,
        valid_until=None,
        notes=None,
        clear_notes: bool = False,
    ) -> InspectionRecord:
        """Update mutable inspection record fields."""
        if inspection_type is not None:
            inspection_record.inspection_type = inspection_type

        if inspection_date is not None:
            inspection_record.inspection_date = inspection_date

        if result is not None:
            inspection_record.result = result

        if valid_until is not None:
            inspection_record.valid_until = valid_until

        if clear_notes:
            inspection_record.notes = None
        elif notes is not None:
            inspection_record.notes = notes

        self.db.flush()
        return inspection_record

    def delete_inspection_record(
        self,
        inspection_record: InspectionRecord,
    ) -> None:
        """Delete an inspection record."""
        self.db.delete(inspection_record)
        self.db.flush()

    def get_vehicle_by_id(self, vehicle_id: UUID) -> Vehicle | None:
        """Fetch a vehicle by ID."""
        stmt: Select[tuple[Vehicle]] = select(Vehicle).where(Vehicle.id == vehicle_id)
        return self.db.scalar(stmt)

    def list_by_vehicle(self, vehicle_id: UUID) -> list[InspectionRecord]:
        """List inspection records belonging to a vehicle, newest first."""
        stmt: Select[tuple[InspectionRecord]] = (
            select(InspectionRecord)
            .where(InspectionRecord.vehicle_id == vehicle_id)
            .order_by(InspectionRecord.inspection_date.desc())
        )
        return list(self.db.scalars(stmt).all())

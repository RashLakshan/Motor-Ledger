
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.orm import Session
from sqlalchemy.sql.selectable import Select

from backend.modules.inspection_records.model import InspectionRecord


class InspectionRecordRepository:
    """Data-access layer for public.inspection_records."""

    def __init__(self, db: Session) -> None:
        self.db: Session = db

    def get_by_id(self, inspection_id: UUID) -> InspectionRecord | None:
        """Fetch an inspection record by primary key."""

        stmt: Select[tuple[InspectionRecord]] = (
            select(InspectionRecord)
            .where(InspectionRecord.id == inspection_id)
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

        if notes is not None:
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


from __future__ import annotations

from typing import TYPE_CHECKING
from uuid import UUID

from fastapi import HTTPException

if TYPE_CHECKING:
    from backend.core.dependencies import CurrentUser

from backend.core.dependencies import CurrentUser
from backend.modules.auth_users.model import User
from backend.modules.service_records.model import ServiceRecord
from backend.modules.service_records.repo import ServiceRecordRepository
from backend.modules.service_records.schema import (
    ServiceRecordCreate,
    ServiceRecordResponse,
    ServiceRecordUpdate,
)


class ServiceRecordService:
    """Business logic for vehicle service records."""

    def __init__(self, service_repo: ServiceRecordRepository) -> None:
        self.repo: ServiceRecordRepository = service_repo

    def list_service_records(
        self,
        current_user: CurrentUser,
    ) -> list[ServiceRecordResponse]:
        """List service records created by the authenticated user."""

        records = self.repo.list_by_creator(current_user.id)

        return [
            ServiceRecordResponse.model_validate(record)
            for record, vehicle, creator_name in records
        ]

    def get_service_record(
        self,
        record_id: UUID,
        current_user: CurrentUser,
    ) -> ServiceRecordResponse:
        """Get a service record by ID."""

        record: ServiceRecord | None = self.repo.get_by_id(record_id)

        if record is None:
            raise HTTPException(
                status_code=404,
                detail="Service record not found",
            )

        if record.created_by != current_user.id:
            raise HTTPException(
                status_code=403,
                detail="You are not allowed to access this service record",
            )

        return ServiceRecordResponse.model_validate(record)

    def create_service_record(
        self,
        payload: ServiceRecordCreate,
        current_user: CurrentUser,
    ) -> ServiceRecordResponse:
        """Create a service record after validating the vehicle."""

        vehicle = self.repo.get_vehicle_by_id(payload.vehicle_id)

        if vehicle is None:
            raise HTTPException(
                status_code=404,
                detail="Vehicle not found",
            )

        record: ServiceRecord = self.repo.create_service_record(
            vehicle_id=payload.vehicle_id,
            service_date=payload.service_date,
            mileage=payload.mileage,
            description=payload.description,
            created_by=current_user.id,
        )

        return ServiceRecordResponse.model_validate(record)

    def update_service_record(
        self,
        record_id: UUID,
        payload: ServiceRecordUpdate,
        current_user: CurrentUser,
    ) -> ServiceRecordResponse:
        """Update a service record owned by the authenticated user."""

        record: ServiceRecord | None = self.repo.get_by_id(record_id)

        if record is None:
            raise HTTPException(
                status_code=404,
                detail="Service record not found",
            )

        if record.created_by != current_user.id:
            raise HTTPException(
                status_code=403,
                detail="You are not allowed to update this service record",
            )

        record = self.repo.update_service_record(
            record,
            service_date=payload.service_date,
            mileage=payload.mileage,
            description=payload.description,
        )

        return ServiceRecordResponse.model_validate(record)

    def delete_service_record(
        self,
        record_id: UUID,
        current_user: CurrentUser,
    ) -> None:
        """Delete a service record owned by the authenticated user."""

        record: ServiceRecord | None = self.repo.get_by_id(record_id)

        if record is None:
            raise HTTPException(
                status_code=404,
                detail="Service record not found",
            )

        if record.created_by != current_user.id:
            raise HTTPException(
                status_code=403,
                detail="You are not allowed to delete this service record",
            )

        self.repo.delete_service_record(record)

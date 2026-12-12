

from uuid import UUID

from fastapi import APIRouter, status

from backend.core.dependencies import (
    CurrentUserDep,
    InspectionServiceDep,
)
from backend.modules.inspections.schema import (
    InspectionRecordCreateRequest,
    InspectionRecordUpdateRequest,
    InspectionRecordResponse,
)

router = APIRouter(
    prefix="/inspections",
    tags=["Inspections"],
)


@router.post(
    "",
    response_model=InspectionRecordResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_inspection_record(
    payload: InspectionRecordCreateRequest,
    current_user: CurrentUserDep,
    service: InspectionServiceDep,
) -> InspectionRecordResponse:
    """Create a new vehicle inspection record."""
    return service.create_inspection_record(current_user, payload)


@router.get(
    "/vehicle/{vehicle_id}",
    response_model=list[InspectionRecordResponse],
    status_code=status.HTTP_200_OK,
)
def list_vehicle_inspections(
    vehicle_id: UUID,
    current_user: CurrentUserDep,
    service: InspectionServiceDep,
) -> list[InspectionRecordResponse]:
    """List inspection records associated with a vehicle."""
    return service.list_vehicle_inspections(current_user, vehicle_id)


@router.get(
    "/{inspection_id}",
    response_model=InspectionRecordResponse,
    status_code=status.HTTP_200_OK,
)
def get_inspection_record(
    inspection_id: UUID,
    current_user: CurrentUserDep,
    service: InspectionServiceDep,
) -> InspectionRecordResponse:
    """Retrieve an inspection record by its ID."""
    return service.get_inspection_record(current_user, inspection_id)


@router.patch(
    "/{inspection_id}",
    response_model=InspectionRecordResponse,
    status_code=status.HTTP_200_OK,
)
def update_inspection_record(
    inspection_id: UUID,
    payload: InspectionRecordUpdateRequest,
    current_user: CurrentUserDep,
    service: InspectionServiceDep,
) -> InspectionRecordResponse:
    """Update an existing inspection record."""
    return service.update_inspection_record(
        current_user,
        inspection_id,
        payload,
    )


@router.delete(
    "/{inspection_id}",
    status_code=status.HTTP_204_NO_CONTENT,
)
def delete_inspection_record(
    inspection_id: UUID,
    current_user: CurrentUserDep,
    service: InspectionServiceDep,
) -> None:
    """Delete an inspection record."""
    service.delete_inspection_record(current_user, inspection_id)

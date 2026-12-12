

from uuid import UUID

from fastapi import APIRouter, status



from backend.core.dependencies import (
    CurrentUserDep,
    ServiceRecordServiceDep,
)

from backend.modules.services.schema import (
    ServiceRecordCreate,
    ServiceRecordUpdate,
    ServiceRecordResponse
)

router = APIRouter(
    prefix="/service-records",
    tags=["Service Records"],
)


@router.get(
    "/my-records",
    response_model=list[ServiceRecordResponse],
    status_code=status.HTTP_200_OK,
)
def list_my_service_records(
    service: ServiceRecordServiceDep,
    current_user: CurrentUserDep,
) -> list[ServiceRecordResponse]:
    """List service records created by the current user."""
    return service.list_service_records(current_user)


@router.get(
    "/vehicle/{vehicle_id}",
    response_model=list[ServiceRecordResponse],
    status_code=status.HTTP_200_OK,
)
def list_vehicle_service_records(
    vehicle_id: UUID,
    service: ServiceRecordServiceDep,
    current_user: CurrentUserDep,
) -> list[ServiceRecordResponse]:
    """List service records associated with a vehicle."""
    return service.list_vehicle_service_records(vehicle_id, current_user)


@router.get(
    "/{record_id}",
    response_model=ServiceRecordResponse,
    status_code=status.HTTP_200_OK,
)
def get_service_record(
    record_id: UUID,
    service: ServiceRecordServiceDep,
    current_user: CurrentUserDep,
) -> ServiceRecordResponse:
    """Get a specific service record."""
    return service.get_service_record(record_id, current_user)


@router.post(
    "",
    response_model=ServiceRecordResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_service_record(
    payload:  ServiceRecordCreate,
    service: ServiceRecordServiceDep,
    current_user: CurrentUserDep,
) -> ServiceRecordResponse:
    """Create a new vehicle service record."""
    return service.create_service_record(payload, current_user)


@router.patch(
    "/{record_id}",
    response_model=ServiceRecordResponse,
    status_code=status.HTTP_200_OK,
)
def update_service_record(
    record_id: UUID,
    payload: ServiceRecordUpdate,
    service: ServiceRecordServiceDep,
    current_user: CurrentUserDep,
) -> ServiceRecordResponse:
    """Update an existing service record."""
    return service.update_service_record(
        record_id, payload, current_user
    )


@router.delete(
    "/{record_id}",
    status_code=status.HTTP_204_NO_CONTENT,
)
def delete_service_record(
    record_id: UUID,
    service: ServiceRecordServiceDep,
    current_user: CurrentUserDep,
) -> None:
    """Delete a service record."""
    service.delete_service_record(record_id, current_user)

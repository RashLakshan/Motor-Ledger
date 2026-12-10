
from uuid import UUID
from fastapi import APIRouter

from backend.core.dependencies import (
    CurrentUserDep,
    VehicleServiceDep,
    VehicleOwnerRoleDep,
)

from backend.modules.vehicles.schema import (
    VehicleCreate,
    VehicleUpdate,
    VehicleResponse,
)

router = APIRouter(
    prefix="/vehicles",
    tags=["Vehicles"],
)


@router.post(
    path="",
    response_model=VehicleResponse,
    status_code=201,
)
def create_vehicle(
    payload: VehicleCreate,
    current_user: CurrentUserDep,
    service: VehicleServiceDep,
    _: VehicleOwnerRoleDep,
) -> VehicleResponse:
    """Register a new vehicle."""

    return service.create_vehicle(payload, current_user)


@router.get(
    path="/my-vehicles",
    response_model=list[VehicleResponse],
)
def list_my_vehicles(
    current_user: CurrentUserDep,
    service: VehicleServiceDep,
    _: VehicleOwnerRoleDep,
) -> list[VehicleResponse]:
    """List vehicles currently owned by the authenticated user."""

    return service.list_my_vehicles(current_user)


@router.get(
    path="/{vehicle_id}",
    response_model=VehicleResponse,
)
def get_vehicle(
    vehicle_id: UUID,
    current_user: CurrentUserDep,
    service: VehicleServiceDep,
) -> VehicleResponse:
    """Get vehicle details."""

    return service.get_vehicle(vehicle_id, current_user)


@router.patch(
    path="/{vehicle_id}",
    response_model=VehicleResponse,
)
def update_vehicle(
    vehicle_id: UUID,
    payload: VehicleUpdate,
    current_user: CurrentUserDep,
    service: VehicleServiceDep,
    _: VehicleOwnerRoleDep,
) -> VehicleResponse:
    """Update a vehicle owned by the authenticated user."""

    return service.update_vehicle(vehicle_id, payload, current_user)

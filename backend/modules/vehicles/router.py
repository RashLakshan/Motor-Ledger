from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Query

from backend.core.dependencies import (
    CurrentUserDep,
    DmtAdminDep,
    VehicleOwnerRoleDep,
    VehicleServiceDep,
)
from backend.modules.vehicles.model import RegistrationStatusEnum, VehicleTypeEnum
from backend.modules.vehicles.schema import (
    OwnershipHistoryEntryResponse,
    OwnershipTransferRequest,
    OwnershipTransferResponse,
    PublicVehicleLookupResponse,
    VehicleCreate,
    VehicleResponse,
    VehicleUpdate,
)

router = APIRouter(
    prefix="/vehicles",
    tags=["Vehicles"],
)


@router.get(
    path="/lookup",
    response_model=PublicVehicleLookupResponse,
)
def lookup_vehicle_by_plate(
    plate_number: Annotated[str, Query(min_length=1, max_length=20)],
    service: VehicleServiceDep,
) -> PublicVehicleLookupResponse:
    """Publicly look up basic vehicle details by plate number without authentication."""

    return service.lookup_by_plate(plate_number)


@router.get(
    path="",
    response_model=list[VehicleResponse],
)
def list_vehicles(
    service: VehicleServiceDep,
    _: DmtAdminDep,
    vehicle_type: Annotated[VehicleTypeEnum | None, Query()] = None,
    reg_status: Annotated[RegistrationStatusEnum | None, Query()] = None,
) -> list[VehicleResponse]:
    """List all vehicles for DMT management, with optional filters. DMT admin only."""

    return service.list_vehicles(vehicle_type=vehicle_type, reg_status=reg_status)


@router.post(
    path="",
    response_model=VehicleResponse,
    status_code=201,
)
def create_vehicle(
    payload: VehicleCreate,
    current_user: CurrentUserDep,
    service: VehicleServiceDep,
    _: DmtAdminDep,
) -> VehicleResponse:
    """Register a new vehicle. DMT admin only - the owner never registers themselves."""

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
    _: DmtAdminDep,
) -> VehicleResponse:
    """Update a vehicle's registered details. DMT admin only."""

    return service.update_vehicle(vehicle_id, payload, current_user)


@router.get(
    path="/{vehicle_id}/ownership-history",
    response_model=list[OwnershipHistoryEntryResponse],
)
def get_vehicle_ownership_history(
    vehicle_id: UUID,
    current_user: CurrentUserDep,
    service: VehicleServiceDep,
) -> list[OwnershipHistoryEntryResponse]:
    """List a vehicle's ownership history (the 'Ownership' tab)."""

    return service.list_ownership_history(vehicle_id, current_user)


@router.post(
    path="/{vehicle_id}/transfer-ownership",
    response_model=OwnershipTransferResponse,
)
def transfer_vehicle_ownership(
    vehicle_id: UUID,
    payload: OwnershipTransferRequest,
    service: VehicleServiceDep,
    _: DmtAdminDep,
) -> OwnershipTransferResponse:
    """Close the current ownership record and open a new one for the new owner.

    DMT admin only - the new owner physically comes in and has their NIC verified.
    """

    return service.transfer_ownership(vehicle_id, payload)

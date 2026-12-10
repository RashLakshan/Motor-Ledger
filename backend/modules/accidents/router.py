

from uuid import UUID

from fastapi import APIRouter

from backend.core.dependencies import (
    CurrentUserDep,
    AccidentServiceDep,
    OwnedAccidentDep,
)

from backend.modules.accidents.schema import (
    AccidentCreate,
    AccidentUpdate,
    AccidentResponse,
)

router = APIRouter(
    prefix="/accidents",
    tags=["Accidents"],
)


@router.post(
    path="",
    response_model=AccidentResponse,
    status_code=201,
)
def create_accident(
    payload: AccidentCreate,
    current_user: CurrentUserDep,
    service: AccidentServiceDep,
) -> AccidentResponse:
    """Report an accident involving a vehicle."""

    return service.create_accident(payload, current_user)


@router.get(
    path="/my-accidents",
    response_model=list[AccidentResponse],
)
def list_my_accidents(
    current_user: CurrentUserDep,
    service: AccidentServiceDep,
) -> list[AccidentResponse]:
    """List accidents reported by the current user."""

    return service.list_my_accidents(current_user)


@router.get(
    path="/vehicle/{vehicle_id}",
    response_model=list[AccidentResponse],
)
def list_vehicle_accidents(
    vehicle_id: UUID,
    current_user: CurrentUserDep,
    service: AccidentServiceDep,
) -> list[AccidentResponse]:
    """List accidents associated with a vehicle."""

    return service.list_vehicle_accidents(vehicle_id, current_user)


@router.get(
    path="/{accident_id}",
    response_model=AccidentResponse,
)
def get_accident(
    accident: OwnedAccidentDep,
) -> AccidentResponse:
    """Get details of an accident."""

    return accident


@router.patch(
    path="/{accident_id}",
    response_model=AccidentResponse,
)
def update_accident(
    payload: AccidentUpdate,
    accident: OwnedAccidentDep,
    current_user: CurrentUserDep,
    service: AccidentServiceDep,
) -> AccidentResponse:
    """Update an accident reported by the creator or vehicle owner."""

    return service.update_accident(accident, payload , current_user)


@router.delete(
    path="/{accident_id}",
    status_code=204,
)
def delete_accident(
    accident: OwnedAccidentDep,
    current_user: CurrentUserDep,
    service: AccidentServiceDep,
) -> None:
    """Delete an accident reported by the creator or vehicle owner."""

    service.delete_accident(accident,current_user)

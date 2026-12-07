from fastapi import APIRouter

from backend.core.dependencies import (
    CurrentUserDep,
    RequesterRoleDep,
    VehicleOwnerRoleDep,
    AccessRequestServiceDep,
    OwnedAccessRequestDep
)

from backend.modules.access_requests.schema import (
    AccessRequestCreate,
    AccessRequestRespond,
    AccessRequestResponse,
)

router = APIRouter(
    prefix="/access-requests",
    tags=["Access Requests"],
)


@router.post(
    path="",
    response_model=AccessRequestResponse,
    status_code=201,
)
def create_access_request(
    payload: AccessRequestCreate,
    current_user: CurrentUserDep,
    service: AccessRequestServiceDep,
    _: RequesterRoleDep,
) -> AccessRequestResponse:
    """Submit a pending history access request for a vehicle."""

    return service.create_request(payload, current_user)


@router.get(path="/my-requests", response_model=list[AccessRequestResponse])
def list_my_access_requests(
    current_user: CurrentUserDep,
    service: AccessRequestServiceDep,
    _: RequesterRoleDep,
) -> list[AccessRequestResponse]:
    """List outgoing access requests created by the current user."""

    return service.list_my_requests(current_user)


@router.get(path="/incoming", response_model=list[AccessRequestResponse])
def list_incoming_access_requests(
    current_user: CurrentUserDep,
    service: AccessRequestServiceDep,
    _: VehicleOwnerRoleDep,
) -> list[AccessRequestResponse]:
    """List incoming access requests for vehicles owned by the current user."""

    return service.list_incoming_requests(current_user)


@router.patch(path="/{request_id}", response_model=AccessRequestResponse)
def respond_to_access_request(
    payload: AccessRequestRespond,
    access_request: OwnedAccessRequestDep,
    service: AccessRequestServiceDep,
    _: CurrentUserDep = VehicleOwnerRoleDep,
) -> AccessRequestResponse:
    """Approve or reject a pending incoming access request."""

    return service.respond_to_request(access_request, payload)

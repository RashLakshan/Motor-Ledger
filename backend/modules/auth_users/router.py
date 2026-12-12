from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Query, status

from backend.core.dependencies import (
    AuthUserServiceDep,
    CurrentUserDep,
    DmtAdminDep,
    TokenPayloadDep,
)
from backend.modules.auth_users.model import UserRoleEnum
from backend.modules.auth_users.schema import (
    UserInviteRequest,
    UserProfileCreateRequest,
    UserProfileUpdateRequest,
    UserResponse,
    UserStatusUpdateRequest,
)

router = APIRouter(tags=["Users"])


@router.get(
    path="/users/me", response_model=UserResponse, status_code=status.HTTP_200_OK
)
def get_my_profile(
    current_user: CurrentUserDep,
    service: AuthUserServiceDep,
) -> UserResponse:
    """Return the currently authenticated user's profile."""
    return service.get_my_profile(current_user)


@router.patch(
    path="/users/me", response_model=UserResponse, status_code=status.HTTP_200_OK
)
def update_my_profile(
    payload: UserProfileUpdateRequest,
    current_user: CurrentUserDep,
    service: AuthUserServiceDep,
) -> UserResponse:
    """Update the currently authenticated user's profile details."""
    return service.update_my_profile(current_user, payload)


@router.post(
    path="/complete-profile",
    response_model=UserResponse,
    status_code=status.HTTP_201_CREATED,
)
def complete_profile(
    payload: UserProfileCreateRequest,
    token_payload: TokenPayloadDep,
    service: AuthUserServiceDep,
) -> UserResponse:
    """Create the initial user profile after Supabase authentication."""
    return service.complete_profile(token_payload.user_id, payload)


@router.post(
    path="/organizations/{org_id}/users/invite",
    response_model=UserResponse | dict[str, str | bool],
    dependencies=[DmtAdminDep],
)
def invite_org_user(
    org_id: UUID,
    payload: UserInviteRequest,
    service: AuthUserServiceDep,
) -> UserResponse | dict[str, str | bool]:
    """Invite institutional staff with org_id from path and email in body."""
    return service.invite_user_to_org(payload=payload, organization_id=org_id)


@router.post(
    path="/dmt/users/invite-owner",
    response_model=UserResponse | dict[str, str | bool],
    dependencies=[DmtAdminDep],
)
def invite_vehicle_owner(
    payload: UserInviteRequest,
    service: AuthUserServiceDep,
) -> UserResponse | dict[str, str | bool]:
    """Invite a vehicle owner by email. No organization involved - DMT admin only."""
    return service.invite_vehicle_owner(payload)


@router.get(
    path="/dmt/users",
    response_model=list[UserResponse],
    dependencies=[DmtAdminDep],
)
def list_users(
    service: AuthUserServiceDep,
    role: Annotated[UserRoleEnum | None, Query()] = None,
    organization_id: Annotated[UUID | None, Query()] = None,
    is_active: Annotated[bool | None, Query()] = None,
) -> list[UserResponse]:
    """List user accounts with optional filters."""
    return service.list_users(
        role=role,
        organization_id=organization_id,
        is_active=is_active,
    )


@router.patch(
    path="/dmt/users/{user_id}/status",
    response_model=UserResponse,
)
def update_user_status(
    user_id: UUID,
    payload: UserStatusUpdateRequest,
    current_user: CurrentUserDep,
    service: AuthUserServiceDep,
    _: DmtAdminDep,
) -> UserResponse:
    """Activate or deactivate a user account."""
    return service.set_user_status(current_user, user_id, payload)

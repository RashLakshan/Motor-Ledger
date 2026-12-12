from typing import Any
from uuid import UUID

from fastapi import HTTPException, status
from supabase import Client

from backend.core.dependencies import CurrentUser
from backend.modules.auth_users.model import User, UserRoleEnum
from backend.modules.auth_users.repo import UserRepository
from backend.modules.auth_users.schema import (
    UserInviteRequest,
    UserProfileCreateRequest,
    UserProfileUpdateRequest,
    UserResponse,
    UserStatusUpdateRequest,
)
from backend.modules.organizations.model import Organization, OrgTypeEnum
from backend.modules.organizations.repo import OrganizationRepository

ORG_TYPE_TO_ROLE: dict[OrgTypeEnum, UserRoleEnum] = {
    OrgTypeEnum.POLICE: UserRoleEnum.POLICE_OFFICER,
    OrgTypeEnum.INSURANCE: UserRoleEnum.INSURANCE_PROVIDER,
    OrgTypeEnum.SERVICE: UserRoleEnum.SERVICE_PROVIDER,
    OrgTypeEnum.INSPECTION: UserRoleEnum.INSPECTION_PROVIDER,
    OrgTypeEnum.DMT: UserRoleEnum.DMT_ADMIN,
}


class AuthUserService:
    """Business logic for user profiles, DMT invites/upgrades, and account status."""

    def __init__(
        self,
        user_repo: UserRepository,
        org_repo: OrganizationRepository,
        supabase_client: Client,
    ) -> None:
        self.user_repo: UserRepository = user_repo
        self.org_repo: OrganizationRepository = org_repo
        self.supabase: Client = supabase_client

    @staticmethod
    def _to_response(
        user: User,
        organization_name: str | None = None,
    ) -> UserResponse:
        return UserResponse(
            id=user.id,
            email=user.email,
            full_name=user.full_name,
            phone=user.phone,
            nic=user.nic,
            address=user.address,
            role=user.role,
            organization_name=organization_name,
            is_active=user.is_active,
            created_at=user.created_at,
        )

    def get_my_profile(self, current_user: CurrentUser) -> UserResponse:
        """Return the authenticated user's profile and organization name."""
        row: tuple[User, str | None] | None = self.user_repo.get_user_with_org_name(
            current_user.id
        )
        if row is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="User profile not found",
            )
        user, org_name = row
        return self._to_response(user, org_name)

    def update_my_profile(
        self,
        current_user: CurrentUser,
        payload: UserProfileUpdateRequest,
    ) -> UserResponse:
        """Update own profile fields while enforcing NIC uniqueness."""
        user: User | None = self.user_repo.get_by_id(current_user.id)
        if user is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="User profile not found",
            )

        normalized_nic: str | None = payload.nic.upper() if payload.nic else None
        if normalized_nic is not None and normalized_nic != user.nic:
            existing_nic_user: User | None = self.user_repo.get_by_nic(normalized_nic)
            if existing_nic_user is not None and existing_nic_user.id != user.id:
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail="NIC is already registered to another account",
                )

        updated_user: User = self.user_repo.update_profile(
            user,
            full_name=payload.full_name,
            phone=payload.phone,
            nic=normalized_nic,
            address=payload.address,
        )
        _, org_name = self.user_repo.get_user_with_org_name(updated_user.id) or (
            updated_user,
            None,
        )
        return self._to_response(updated_user, org_name)

    def list_users(
        self,
        *,
        role: UserRoleEnum | None = None,
        organization_id: UUID | None = None,
        is_active: bool | None = None,
    ) -> list[UserResponse]:
        """List users with optional filters and joined organization names."""
        rows: list[tuple[User, str | None]] = self.user_repo.list_users(
            role=role,
            organization_id=organization_id,
            is_active=is_active,
        )
        return [self._to_response(user, org_name) for user, org_name in rows]

    def set_user_status(
        self,
        current_user: CurrentUser,
        user_id: UUID,
        payload: UserStatusUpdateRequest,
    ) -> UserResponse:
        """Activate or deactivate a user; prevents DMT Admin from deactivating self."""
        if user_id == current_user.id and payload.is_active is False:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Cannot deactivate your own active account",
            )

        user: User | None = self.user_repo.get_by_id(user_id)
        if user is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="User not found",
            )

        updated: User = self.user_repo.set_active_status(
            user,
            is_active=payload.is_active,
        )
        _, org_name = self.user_repo.get_user_with_org_name(updated.id) or (
            updated,
            None,
        )
        return self._to_response(updated, org_name)

    def invite_user_to_org(
        self,
        *,
        payload: UserInviteRequest,
        organization_id: UUID,
    ) -> UserResponse | dict[str, str | bool]:
        """Invite an institutional user by email for the given organization."""
        org: Organization | None = self.org_repo.get_by_id(organization_id)
        if org is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Organization not found.",
            )
        if not org.is_active:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Cannot invite users to an inactive organization.",
            )

        role: UserRoleEnum | None = ORG_TYPE_TO_ROLE.get(org.org_type)
        if role is None or role in {
            UserRoleEnum.VEHICLE_OWNER,
            UserRoleEnum.PUBLIC_USER,
        }:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Invalid role for organization invite.",
            )

        normalized_email: str = payload.email.lower().strip()
        existing = self.user_repo.get_user_by_email_with_org_name(normalized_email)
        if existing is not None:
            user, org_name = existing
            return self._to_response(user, org_name)

        try:
            response: Any = self.supabase.auth.admin.invite_user_by_email(
                normalized_email
            )
            auth_user = getattr(response, "user", None)
            raw_user_id = getattr(auth_user, "id", None)
            if raw_user_id is None and isinstance(response, dict):
                raw_user_id = (response.get("user") or {}).get("id")
            if raw_user_id is None:
                raise ValueError("Missing user id in Supabase invite response")

            user_id = UUID(str(raw_user_id))
            self.supabase.auth.admin.update_user_by_id(
                str(user_id),
                {
                    "app_metadata": {
                        "role": role.value,
                        "org_id": str(organization_id),
                        "email": normalized_email,
                    }
                },
            )
        except HTTPException:
            raise
        except Exception as exc:
            raise HTTPException(
                status_code=status.HTTP_502_BAD_GATEWAY,
                detail="Failed to update user role in authentication provider",
            ) from exc

        return {"invitation_status": True, "email": normalized_email}

    def invite_vehicle_owner(
        self,
        payload: UserInviteRequest,
    ) -> UserResponse | dict[str, str | bool]:
        """Invite a vehicle owner by email. No organization - owners aren't institutional staff."""
        normalized_email: str = payload.email.lower().strip()
        existing = self.user_repo.get_user_by_email_with_org_name(normalized_email)
        if existing is not None:
            user, org_name = existing
            return self._to_response(user, org_name)

        try:
            response: Any = self.supabase.auth.admin.invite_user_by_email(
                normalized_email
            )
            auth_user = getattr(response, "user", None)
            raw_user_id = getattr(auth_user, "id", None)
            if raw_user_id is None and isinstance(response, dict):
                raw_user_id = (response.get("user") or {}).get("id")
            if raw_user_id is None:
                raise ValueError("Missing user id in Supabase invite response")

            user_id = UUID(str(raw_user_id))
            self.supabase.auth.admin.update_user_by_id(
                str(user_id),
                {
                    "app_metadata": {
                        "role": UserRoleEnum.VEHICLE_OWNER.value,
                        "email": normalized_email,
                    }
                },
            )
        except HTTPException:
            raise
        except Exception as exc:
            raise HTTPException(
                status_code=status.HTTP_502_BAD_GATEWAY,
                detail="Failed to update user role in authentication provider",
            ) from exc

        return {"invitation_status": True, "email": normalized_email}

    def complete_profile(
        self,
        user_id: UUID,
        profile_data: UserProfileCreateRequest,
    ) -> UserResponse:
        """Create a public.users profile using metadata from Supabase Auth."""
        existing_profile: User | None = self.user_repo.get_by_id(user_id)
        if existing_profile is not None:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="User profile already exists",
            )

        try:
            auth_response: Any = self.supabase.auth.admin.get_user_by_id(str(user_id))
        except Exception as exc:
            raise HTTPException(
                status_code=status.HTTP_502_BAD_GATEWAY,
                detail="Failed to fetch user from authentication provider",
            ) from exc

        auth_user = getattr(auth_response, "user", None)
        if auth_user is None and isinstance(auth_response, dict):
            auth_user = auth_response.get("user")
        if auth_user is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Auth user not found",
            )

        app_metadata: dict[str, Any] = (
            getattr(auth_user, "app_metadata", None)
            if not isinstance(auth_user, dict)
            else auth_user.get("app_metadata")
        ) or {}

        raw_role = app_metadata.get("role")
        try:
            resolved_role = (
                UserRoleEnum(raw_role) if raw_role else UserRoleEnum.PUBLIC_USER
            )
        except ValueError:
            resolved_role = UserRoleEnum.PUBLIC_USER

        raw_org_id = app_metadata.get("org_id")
        resolved_org_id: UUID | None = None
        org_name: str | None = None
        if raw_org_id:
            try:
                resolved_org_id = UUID(str(raw_org_id))
            except ValueError as exc:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Invalid organization ID in auth metadata",
                ) from exc

            org: Organization | None = self.org_repo.get_by_id(resolved_org_id)
            if org is None:
                raise HTTPException(
                    status_code=status.HTTP_404_NOT_FOUND,
                    detail="Organization not found",
                )
            org_name = org.name

        raw_email = (
            app_metadata.get("email")
            or (
                getattr(auth_user, "email", None)
                if not isinstance(auth_user, dict)
                else auth_user.get("email")
            )
        )
        if not raw_email or not isinstance(raw_email, str):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Auth user email is missing",
            )

        normalized_nic: str = profile_data.nic.upper()
        if self.user_repo.get_by_nic(normalized_nic) is not None:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="NIC is already registered to another account",
            )

        new_user = User(
            id=user_id,
            email=raw_email.lower().strip(),
            full_name=profile_data.full_name,
            phone=profile_data.phone,
            nic=normalized_nic,
            address=profile_data.address,
            role=resolved_role,
            organization_id=resolved_org_id,
        )

        created_user: User = self.user_repo.create_user(new_user)
        return self._to_response(created_user, org_name)
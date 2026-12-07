from datetime import datetime
from uuid import UUID

from pydantic import EmailStr, Field, field_validator

from backend.core.base_schema import AppBaseModel
from backend.modules.auth_users.model import UserRoleEnum

class UserProfileCreateRequest(AppBaseModel):

    full_name: str = Field(min_length=1, max_length=150)
    phone: str = Field(max_length=20)
    nic: str = Field(max_length=20)
    address: str

    @field_validator("phone", "nic", "address", "full_name" ,mode="before")
    @classmethod
    def _empty_str_to_error(cls, value: object) -> object:
        if isinstance(value, str) and value.strip() == "":
            raise ValueError
        return value

class UserProfileUpdateRequest(AppBaseModel):
    """Allows an authenticated user to update their own profile details."""

    full_name: str | None = Field(default=None, min_length=1, max_length=150)
    phone: str | None = Field(default=None, max_length=20)
    nic: str | None = Field(default=None, max_length=20)
    address: str | None = None

    @field_validator("phone", "nic", "address", "full_name" ,mode="before")
    @classmethod
    def _empty_str_to_none(cls, value: object) -> object:
        if isinstance(value, str) and value.strip() == "":
            return None
        return value


class UserInviteRequest(AppBaseModel):
    """DMT Admin request with only email."""

    email: EmailStr

class UserStatusUpdateRequest(AppBaseModel):
    """DMT Admin request to activate or deactivate a user account."""

    is_active: bool


class UserResponse(AppBaseModel):
    """Safe user profile response including optional organization name."""

    id: UUID
    email: str
    full_name: str
    phone: str
    nic: str
    address: str
    role: UserRoleEnum
    organization_name: str | None = None
    is_active: bool
    created_at: datetime

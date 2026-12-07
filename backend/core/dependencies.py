from collections.abc import Callable, Generator
from functools import lru_cache
from typing import Annotated
from uuid import UUID

from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from pydantic import BaseModel
from sqlalchemy.orm import Session
from supabase import Client

from backend.core.config import Settings, get_settings
from backend.core.security import Security, TokenPayload
from backend.infra.postgres import SessionLocal
from backend.infra.supabase import supabase_client
from backend.modules.access_requests.model import AccessRequest
from backend.modules.access_requests.repo import AccessRequestRepository
from backend.modules.access_requests.service import AccessRequestService
from backend.modules.auth_users.model import User, UserRoleEnum
from backend.modules.auth_users.repo import UserRepository
from backend.modules.auth_users.service import AuthUserService
from backend.modules.organizations.repo import OrganizationRepository
from backend.modules.organizations.service import OrganizationService
from backend.modules.vehicles.repo import VehicleRepository
from backend.modules.vehicles.service import VehicleService

SettingsDep = Annotated[Settings, Depends(get_settings)]


@lru_cache
def get_security() -> Security:
    """Return a cached Security instance so PyJWKClient caches keys across requests."""
    return Security(get_settings())


SecurityDep = Annotated[Security, Depends(get_security)]


def get_supabase() -> Client:
    """Return the shared Supabase Admin client."""
    return supabase_client


SupabaseDep = Annotated[Client, Depends(get_supabase)]


def get_db() -> Generator[Session, None, None]:
    """Provide a request-scoped database session with automatic commit/rollback."""
    db: Session = SessionLocal()
    try:
        yield db
        db.commit()
    except Exception:
        db.rollback()
        raise
    finally:
        db.close()


SessionDep = Annotated[Session, Depends(get_db)]


def get_user_repo(db: SessionDep) -> UserRepository:
    """Provide a request-scoped UserRepository instance."""
    return UserRepository(db)


UserRepoDep = Annotated[UserRepository, Depends(get_user_repo)]


def get_org_repo(db: SessionDep) -> OrganizationRepository:
    """Provide a request-scoped OrganizationRepository instance."""
    return OrganizationRepository(db)


OrgRepoDep = Annotated[OrganizationRepository, Depends(get_org_repo)]


def get_org_service(org_repo: OrgRepoDep) -> OrganizationService:
    """Provide a request-scoped OrganizationService instance."""
    return OrganizationService(org_repo)


OrgServiceDep = Annotated[OrganizationService, Depends(get_org_service)]


def get_auth_user_service(
    user_repo: UserRepoDep,
    org_repo: OrgRepoDep,
    supabase: SupabaseDep,
) -> AuthUserService:
    """Provide a request-scoped AuthUserService instance."""
    return AuthUserService(user_repo, org_repo, supabase)


AuthUserServiceDep = Annotated[AuthUserService, Depends(get_auth_user_service)]


def get_vehicle_repo(db: SessionDep) -> VehicleRepository:
    """Provide a request-scoped VehicleRepository instance."""
    return VehicleRepository(db)


VehicleRepoDep = Annotated[VehicleRepository, Depends(get_vehicle_repo)]


def get_vehicle_service(vehicle_repo: VehicleRepoDep) -> VehicleService:
    """Provide a request-scoped VehicleService instance."""
    return VehicleService(vehicle_repo)


VehicleServiceDep = Annotated[VehicleService, Depends(get_vehicle_service)]


def get_access_request_repo(db: SessionDep) -> AccessRequestRepository:
    """Provide a request-scoped AccessRequestRepository instance."""
    return AccessRequestRepository(db)


AccessRequestRepoDep = Annotated[
    AccessRequestRepository,
    Depends(get_access_request_repo),
]


def get_access_request_service(
    access_request_repo: AccessRequestRepoDep,
    settings: SettingsDep,
) -> AccessRequestService:
    """Provide a request-scoped AccessRequestService instance."""
    return AccessRequestService(access_request_repo, settings)


AccessRequestServiceDep = Annotated[
    AccessRequestService,
    Depends(get_access_request_service),
]

bearer_scheme = HTTPBearer(auto_error=False)
TokenDep = Annotated[HTTPAuthorizationCredentials | None, Depends(bearer_scheme)]


def get_token_payload(credentials: TokenDep, security: SecurityDep) -> TokenPayload:
    """Require a valid Bearer JWT and return its verified TokenPayload."""
    if credentials is None or credentials.scheme.lower() != "bearer":
        raise security.unauthorized_error("Not authenticated")
    return security.verify_access_token(credentials.credentials)


TokenPayloadDep = Annotated[TokenPayload, Depends(get_token_payload)]


class CurrentUser(BaseModel):
    """Live authenticated user profile loaded from public.users."""

    id: UUID
    email: str
    role: str
    organization_id: UUID | None
    is_active: bool


def get_current_user(
    token_payload: TokenPayloadDep,
    user_repo: UserRepoDep,
    security: SecurityDep,
) -> CurrentUser:
    """Load the live user from PostgreSQL and enforce user & organization active status."""
    result: tuple[User, bool | None] | None = user_repo.get_by_id_with_org_status(
        token_payload.user_id
    )

    if result is None:
        raise security.unauthorized_error("User profile not found")

    user, org_is_active = result

    if user.organization_id is not None and not org_is_active:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Organization is deactivated",
        )

    if not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Account is deactivated",
        )

    return CurrentUser(
        id=user.id,
        email=user.email,
        role=user.role,
        organization_id=user.organization_id,
        is_active=user.is_active,
    )


CurrentUserDep = Annotated[CurrentUser, Depends(get_current_user)]


def require_roles(*allowed_roles: str) -> Callable[[CurrentUserDep], CurrentUser]:
    """Dependency factory that enforces one or more allowed user roles."""
    allowed_values: set[str] = {str(role) for role in allowed_roles}

    def role_checker(current_user: CurrentUserDep) -> CurrentUser:
        if current_user.role not in allowed_values:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You do not have permission to perform this action",
            )
        return current_user

    return role_checker


DmtAdminDep = Annotated[
    object,
    Depends(require_roles(UserRoleEnum.DMT_ADMIN)),
]

RequesterRoleDep = Annotated[
    object,
    Depends(
        require_roles(
            UserRoleEnum.PUBLIC_USER,
            UserRoleEnum.VEHICLE_OWNER,
        )
    ),
]

VehicleOwnerRoleDep = Annotated[
    object,
    Depends(require_roles(UserRoleEnum.VEHICLE_OWNER)),
]

def get_owned_access_request(
    request_id: UUID,
    current_user: CurrentUserDep,
    repo: AccessRequestRepoDep,
) -> AccessRequest:
    """Fetch an access request and enforce that current_user is the target owner."""
    access_request: AccessRequest | None = repo.get_by_id(request_id)
    if access_request is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Access request not found",
        )
    if access_request.owner_id != current_user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only the vehicle owner can respond to this access request",
        )
    return access_request


OwnedAccessRequestDep = Annotated[
    AccessRequest,
    Depends(get_owned_access_request),
]
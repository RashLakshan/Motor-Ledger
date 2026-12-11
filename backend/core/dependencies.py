from collections.abc import Callable, Generator
from functools import lru_cache
from typing import TYPE_CHECKING, Annotated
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
from backend.modules.accidents.model import Accident
from backend.modules.accidents.repo import AccidentRepository
from backend.modules.auth_users.model import User, UserRoleEnum
from backend.modules.auth_users.repo import UserRepository
from backend.modules.inspections.repo import InspectionRecordRepository
from backend.modules.insurance.model import Insurance
from backend.modules.insurance.repo import InsuranceRepository
from backend.modules.organizations.repo import OrganizationRepository
from backend.modules.services.repo import ServiceRecordRepository
from backend.modules.vehicles.model import OwnershipHistory
from backend.modules.vehicles.repo import VehicleRepository

if TYPE_CHECKING:
    from backend.modules.access_requests.service import AccessRequestService
    from backend.modules.accidents.service import AccidentService
    from backend.modules.auth_users.service import AuthUserService
    from backend.modules.inspections.service import InspectionRecordService
    from backend.modules.insurance.service import InsuranceService
    from backend.modules.organizations.service import OrganizationService
    from backend.modules.services.service import ServiceRecordService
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


def get_org_service(org_repo: OrgRepoDep) -> "OrganizationService":
    """Provide a request-scoped OrganizationService instance."""
    from backend.modules.organizations.service import OrganizationService

    return OrganizationService(org_repo)


OrgServiceDep = Annotated["OrganizationService", Depends(get_org_service)]


def get_auth_user_service(
    user_repo: UserRepoDep,
    org_repo: OrgRepoDep,
    supabase: SupabaseDep,
) -> "AuthUserService":
    """Provide a request-scoped AuthUserService instance."""
    from backend.modules.auth_users.service import AuthUserService

    return AuthUserService(user_repo, org_repo, supabase)


AuthUserServiceDep = Annotated["AuthUserService", Depends(get_auth_user_service)]


def get_vehicle_repo(db: SessionDep) -> VehicleRepository:
    """Provide a request-scoped VehicleRepository instance."""
    return VehicleRepository(db)


VehicleRepoDep = Annotated[VehicleRepository, Depends(get_vehicle_repo)]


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
) -> "AccessRequestService":
    """Provide a request-scoped AccessRequestService instance."""
    from backend.modules.access_requests.service import AccessRequestService

    return AccessRequestService(access_request_repo, settings)


AccessRequestServiceDep = Annotated[
    "AccessRequestService",
    Depends(get_access_request_service),
]


def get_vehicle_service(
    vehicle_repo: VehicleRepoDep,
    access_request_service: AccessRequestServiceDep,
) -> "VehicleService":
    """Provide a request-scoped VehicleService instance."""
    from backend.modules.vehicles.service import VehicleService

    return VehicleService(vehicle_repo, access_request_service)


VehicleServiceDep = Annotated["VehicleService", Depends(get_vehicle_service)]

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
    nic: str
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
    CurrentUser,
    Depends(require_roles(UserRoleEnum.DMT_ADMIN)),
]

RequesterRoleDep = Annotated[
    CurrentUser,
    Depends(
        require_roles(
            UserRoleEnum.PUBLIC_USER,
            UserRoleEnum.VEHICLE_OWNER,
        )
    ),
]

VehicleOwnerRoleDep = Annotated[
    CurrentUser,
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


def get_accident_repo(db: SessionDep) -> AccidentRepository:
    """Provide a request-scoped AccidentRepository instance."""
    return AccidentRepository(db)


AccidentRepoDep = Annotated[
    AccidentRepository,
    Depends(get_accident_repo),
]


def get_insurance_repo(db: SessionDep) -> InsuranceRepository:
    """Provide a request-scoped InsuranceRepository instance."""
    return InsuranceRepository(db)


InsuranceRepoDep = Annotated[
    InsuranceRepository,
    Depends(get_insurance_repo),
]


def get_service_record_repo(db: SessionDep) -> ServiceRecordRepository:
    """Provide a request-scoped ServiceRecordRepository instance."""
    return ServiceRecordRepository(db)


ServiceRecordRepoDep = Annotated[
    ServiceRecordRepository,
    Depends(get_service_record_repo),
]


def get_inspection_repo(db: SessionDep) -> InspectionRecordRepository:
    """Provide a request-scoped InspectionRecordRepository instance."""
    return InspectionRecordRepository(db)


InspectionRepoDep = Annotated[
    InspectionRecordRepository,
    Depends(get_inspection_repo),
]


def get_accident_service(
    accident_repo: AccidentRepoDep,
    access_request_repo: AccessRequestRepoDep,
    access_request_service: AccessRequestServiceDep,
) -> "AccidentService":
    """Provide a request-scoped AccidentService instance."""
    from backend.modules.accidents.service import AccidentService

    return AccidentService(
        accident_repo,
        access_request_repo,
        access_request_service,
    )


AccidentServiceDep = Annotated[
    "AccidentService",
    Depends(get_accident_service),
]


def get_insurance_service(
    insurance_repo: InsuranceRepoDep,
    access_request_repo: AccessRequestRepoDep,
    access_request_service: AccessRequestServiceDep,
) -> "InsuranceService":
    """Provide a request-scoped InsuranceService instance."""
    from backend.modules.insurance.service import InsuranceService

    return InsuranceService(
        insurance_repo,
        access_request_repo,
        access_request_service,
    )


InsuranceServiceDep = Annotated[
    "InsuranceService",
    Depends(get_insurance_service),
]


def _is_current_vehicle_owner(
    vehicle_id: UUID,
    user_id: UUID,
    access_request_repo: AccessRequestRepository,
    user_repo: UserRepository,
) -> bool:
    """Check if user_id matches the current owner resolved from ownership_history.owner_nic."""
    current_owner: OwnershipHistory | None = access_request_repo.get_current_owner(
        vehicle_id
    )
    if current_owner is None or not current_owner.owner_nic:
        return False

    owner_user: User | None = user_repo.get_by_nic(
        current_owner.owner_nic.strip().upper()
    )
    return owner_user is not None and owner_user.id == user_id


def get_owned_insurance(
    insurance_id: UUID,
    current_user: CurrentUserDep,
    repo: InsuranceRepoDep,
    access_request_repo: AccessRequestRepoDep,
    user_repo: UserRepoDep,
) -> Insurance:
    """Fetch an insurance record and enforce creator or current vehicle owner access."""
    insurance: Insurance | None = repo.get_by_id(insurance_id)

    if insurance is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Insurance record not found",
        )

    if insurance.created_by == current_user.id:
        return insurance

    if not _is_current_vehicle_owner(
        vehicle_id=insurance.vehicle_id,
        user_id=current_user.id,
        access_request_repo=access_request_repo,
        user_repo=user_repo,
    ):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only the insurance creator or current vehicle owner can access this record",
        )

    return insurance


OwnedInsuranceDep = Annotated[
    Insurance,
    Depends(get_owned_insurance),
]


def get_service_record_service(
    service_record_repo: ServiceRecordRepoDep,
    access_request_repo: AccessRequestRepoDep,
    access_request_service: AccessRequestServiceDep,
) -> "ServiceRecordService":
    """Provide a request-scoped ServiceRecordService instance."""
    from backend.modules.services.service import ServiceRecordService

    return ServiceRecordService(
        service_record_repo,
        access_request_repo,
        access_request_service,
    )


ServiceRecordServiceDep = Annotated[
    "ServiceRecordService",
    Depends(get_service_record_service),
]


def get_inspection_service(
    inspection_repo: InspectionRepoDep,
    vehicle_repo: VehicleRepoDep,
    access_request_repo: AccessRequestRepoDep,
    access_request_service: AccessRequestServiceDep,
) -> "InspectionRecordService":
    """Provide a request-scoped InspectionRecordService instance."""
    from backend.modules.inspections.service import InspectionRecordService

    return InspectionRecordService(
        inspection_repo,
        vehicle_repo,
        access_request_repo,
        access_request_service,
    )


InspectionServiceDep = Annotated[
    "InspectionRecordService",
    Depends(get_inspection_service),
]


def get_owned_accident(
    accident_id: UUID,
    current_user: CurrentUserDep,
    repo: AccidentRepoDep,
    access_request_repo: AccessRequestRepoDep,
    user_repo: UserRepoDep,
) -> Accident:
    """Fetch an accident record and enforce creator or current vehicle owner access."""
    accident: Accident | None = repo.get_by_id(accident_id)
    if accident is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Accident record not found",
        )

    if accident.created_by == current_user.id:
        return accident

    if not _is_current_vehicle_owner(
        vehicle_id=accident.vehicle_id,
        user_id=current_user.id,
        access_request_repo=access_request_repo,
        user_repo=user_repo,
    ):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only the accident creator or current vehicle owner can access this record",
        )

    return accident


OwnedAccidentDep = Annotated[
    Accident,
    Depends(get_owned_accident),
]

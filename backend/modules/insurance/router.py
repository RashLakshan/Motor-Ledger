
from uuid import UUID

from fastapi import APIRouter

from backend.core.dependencies import (
    CurrentUserDep,
    InsuranceServiceDep,
    OwnedInsuranceDep,
)

from backend.modules.insurance.schema import (
    InsuranceCreate,
    InsuranceUpdate,
    InsuranceResponse,
)

router = APIRouter(
    prefix="/insurances",
    tags=["Insurances"],
)


@router.post(
    path="",
    response_model=InsuranceResponse,
    status_code=201,
)
def create_insurance(
    payload: InsuranceCreate,
    current_user: CurrentUserDep,
    service: InsuranceServiceDep,
) -> InsuranceResponse:
    """Create an insurance policy for a vehicle."""

    return service.create_insurance(payload, current_user)


@router.get(
    path="/my-insurances",
    response_model=list[InsuranceResponse],
)
def list_my_insurances(
    current_user: CurrentUserDep,
    service: InsuranceServiceDep,
) -> list[InsuranceResponse]:
    """List insurance policies created by the current user."""

    return service.list_my_insurances(current_user)


@router.get(
    path="/vehicle/{vehicle_id}",
    response_model=list[InsuranceResponse],
)
def list_vehicle_insurances(
    vehicle_id: UUID,
    current_user: CurrentUserDep,
    service: InsuranceServiceDep,
) -> list[InsuranceResponse]:
    """List insurance policies associated with a vehicle."""

    return service.list_vehicle_insurances(vehicle_id, current_user)


@router.get(
    path="/{insurance_id}",
    response_model=InsuranceResponse,
)
def get_insurance(
    insurance: OwnedInsuranceDep,
) -> InsuranceResponse:
    """Get details of an insurance policy."""

    return insurance


@router.patch(
    path="/{insurance_id}",
    response_model=InsuranceResponse,
)
def update_insurance(
    payload: InsuranceUpdate,
    insurance: OwnedInsuranceDep,
    current_user: CurrentUserDep,
    service: InsuranceServiceDep,
) -> InsuranceResponse:
    """Update an insurance policy."""

    return service.update_insurance(insurance, payload, current_user)


@router.delete(
    path="/{insurance_id}",
    status_code=204,
)
def delete_insurance(
    insurance: OwnedInsuranceDep,
    current_user: CurrentUserDep,
    service: InsuranceServiceDep,
) -> None:
    """Delete an insurance policy."""

    service.delete_insurance(insurance, current_user)

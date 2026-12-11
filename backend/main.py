from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from backend.core.config import Settings, get_settings
from backend.modules.access_requests.router import router as access_requests_router
from backend.modules.accidents.router import router as accidents_router
from backend.modules.auth_users.router import router as auth_users_router
from backend.modules.inspections.router import router as inspections_router
from backend.modules.insurance.router import router as insurance_router
from backend.modules.organizations.router import router as organizations_router
from backend.modules.services.router import router as services_router
from backend.modules.vehicles.router import router as vehicles_router


def create_app() -> FastAPI:
    settings: Settings = get_settings()

    app = FastAPI(
        title="Smart Vehicle & Road Safety System (SVRSS)",
        version="0.1.0",
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.frontend_origins,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    @app.get(path="/health", tags=["Health"])
    def health_check() -> dict[str, str]:
        return {"status": "ok"}

    app.include_router(auth_users_router)
    app.include_router(organizations_router)
    app.include_router(vehicles_router)
    app.include_router(access_requests_router)
    app.include_router(accidents_router)
    app.include_router(insurance_router)
    app.include_router(services_router)
    app.include_router(inspections_router)

    return app


app: FastAPI = create_app()
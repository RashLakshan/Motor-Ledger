from functools import lru_cache
from pathlib import Path

from pydantic import SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_DIR: Path = Path(__file__).resolve().parent.parent


class Settings(BaseSettings):
    """Application settings loaded from backend/.env."""

    model_config = SettingsConfigDict(
        env_file=BACKEND_DIR / ".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    database_url: SecretStr
    direct_url: SecretStr
    supabase_url: str = "https://hgydumxqjifofstziqfm.supabase.co"
    supabase_secret_key: SecretStr
    supabase_jwks_url: str = (
        "https://hgydumxqjifofstziqfm.supabase.co/auth/v1/.well-known/jwks.json"
    )

    frontend_origins: list[str] = ["http://127.0.0.1:5500", "http://localhost:5500"]
    access_request_expire_hours: int = 24
    access_request_pending_expire_days: int = 7

    supported_jwt_algorithms: list[str] = ["ES256", "RS256"]
    supabase_audience: str = "authenticated"



@lru_cache
def get_settings() -> Settings:
    """Return cached Settings instance."""
    return Settings()  # type: ignore[call-arg]

from typing import Any
from uuid import UUID

import jwt
from fastapi import HTTPException
from jwt import PyJWKClient
from jwt.exceptions import (
    InvalidTokenError,
    PyJWKClientConnectionError,
    PyJWKClientError,
)
from pydantic import BaseModel

from backend.core.config import Settings


class TokenPayload(BaseModel):
    """Verified identity claims extracted from a Supabase JWT."""

    user_id: UUID
    email: str | None
    role: str


class Security:
    """Verifies incoming Supabase JWT access tokens against JWKS."""

    def __init__(self, settings: Settings) -> None:
        self.settings: Settings = settings
        self._jwks_client = PyJWKClient(
            uri=self.settings.supabase_jwks_url,
            cache_keys=True,
            lifespan=300,
        )

    @staticmethod
    def unauthorized_error(detail: str = "Authentication failed") -> HTTPException:
        """Build a standard 401 Unauthorized HTTPException with Bearer challenge."""

        return HTTPException(
            status_code=401,
            detail=detail,
            headers={"WWW-Authenticate": "Bearer"},
        )

    @staticmethod
    def _extract_app_role(decoded_jwt: dict[str, Any]) -> str:
        """Read the tamper-proof app role from app_metadata (never top-level role)."""

        app_metadata = decoded_jwt.get("app_metadata")
        if isinstance(app_metadata, dict):
            role = app_metadata.get("role")
            if isinstance(role, str) and role:
                return role
        return "public_user"

    def verify_access_token(self, token: str) -> TokenPayload:
        """Verify a Supabase access token against JWKS and return its identity claims."""

        expected_issuer: str = f"{self.settings.supabase_url.rstrip('/')}/auth/v1"

        try:
            signing_key = self._jwks_client.get_signing_key_from_jwt(token)
            decoded_jwt: dict[str, Any] = jwt.decode(
                jwt=token,
                key=signing_key.key,
                algorithms=self.settings.supported_jwt_algorithms,
                audience=self.settings.supabase_audience,
                issuer=expected_issuer,
                options={
                    "verify_signature": True,
                    "verify_exp": True,
                    "verify_iat": True,
                    "require": ["sub", "exp", "iat", "aud", "iss"],
                },
            )
            user_id = UUID(str(decoded_jwt["sub"]))

        except PyJWKClientConnectionError as exc:
            raise HTTPException(
                status_code=503,
                detail="Authentication service unavailable",
            ) from exc

        except (PyJWKClientError, InvalidTokenError, ValueError) as exc:
            raise self.unauthorized_error() from exc

        email = decoded_jwt.get("email")

        return TokenPayload(
            user_id=user_id,
            email=email if isinstance(email, str) else None,
            role=self._extract_app_role(decoded_jwt),
        )

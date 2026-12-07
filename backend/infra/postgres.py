from urllib.parse import parse_qsl

from sqlalchemy import URL, Engine, create_engine
from sqlalchemy.orm import DeclarativeBase, sessionmaker

from backend.core.config import Settings, get_settings


def _build_sqlalchemy_url(raw_url: str) -> str | URL:
    """Normalize Postgres URIs to psycopg2 and tolerate unencoded '@' in passwords."""
    
    if "://" not in raw_url:
        return raw_url

    _, rest = raw_url.split("://", 1)
    authority, _, path_and_query = rest.partition("/")

    if authority.count("@") > 1:
        userinfo, hostport = authority.rsplit("@", 1)
        username, _, password = userinfo.partition(":")
        host, _, port_str = hostport.rpartition(":")
        if not host:
            host, port_str = hostport, ""

        database, _, query_str = path_and_query.partition("?")
        query: dict[str, str] = dict(parse_qsl(query_str)) if query_str else {}
        return URL.create(
            drivername="postgresql+psycopg2",
            username=username,
            password=password,
            host=host or hostport,
            port=int(port_str) if port_str.isdigit() else None,
            database=database or None,
            query=query,
        )

    if raw_url.startswith("postgres://"):
        return raw_url.replace("postgres://", "postgresql+psycopg2://", 1)
    if raw_url.startswith("postgresql://"):
        return raw_url.replace("postgresql://", "postgresql+psycopg2://", 1)
    return raw_url


settings: Settings = get_settings()

engine: Engine = create_engine(
    url=_build_sqlalchemy_url(settings.database_url.get_secret_value()),
    pool_size=5,
    max_overflow=10,
    pool_pre_ping=True,
)

SessionLocal: sessionmaker = sessionmaker(
    autocommit=False,
    autoflush=False,
    bind=engine,
)


class Base(DeclarativeBase):
    """Shared declarative base class for all SQLAlchemy models."""


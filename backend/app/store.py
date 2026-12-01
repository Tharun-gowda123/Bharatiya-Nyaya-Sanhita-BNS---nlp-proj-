"""Private PostgreSQL persistence. Engine construction is lazy for /health."""
import hashlib
import uuid
from functools import lru_cache

from fastapi import HTTPException
from sqlalchemy import ForeignKey, String, Text, UniqueConstraint, create_engine
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, Session
from sqlalchemy.types import UserDefinedType

from .config import load_settings


class Base(DeclarativeBase):
    pass


class Vector(UserDefinedType):
    cache_ok = True

    def get_col_spec(self, **kw):
        return "extensions.vector(384)"


class Source(Base):
    __tablename__ = "source"
    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    name: Mapped[str]
    edition: Mapped[str]
    kind: Mapped[str]
    pages: Mapped[int]


class Section(Base):
    __tablename__ = "section"
    __table_args__ = (UniqueConstraint("act", "number"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    act: Mapped[str]
    number: Mapped[str]
    title: Mapped[str]
    body: Mapped[str] = mapped_column(Text)
    start_page: Mapped[int]
    end_page: Mapped[int]
    source_id: Mapped[str] = mapped_column(ForeignKey("source.id"))


class Passage(Base):
    __tablename__ = "passage"
    id: Mapped[int] = mapped_column(primary_key=True)
    section_id: Mapped[int] = mapped_column(ForeignKey("section.id"), index=True)
    body: Mapped[str]
    embedding: Mapped[str] = mapped_column(Vector())
    model: Mapped[str]


class Mapping(Base):
    __tablename__ = "mapping"
    __table_args__ = (UniqueConstraint("bns_id", "ipc_number", "source_id", "page"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    bns_id: Mapped[int] = mapped_column(ForeignKey("section.id"))
    ipc_number: Mapped[str]  # Empty only for an explicit no-equivalent entry.
    relation: Mapped[str]
    source_id: Mapped[str] = mapped_column(ForeignKey("source.id"))
    page: Mapped[int]
    quote: Mapped[str]


class Incident(Base):
    __tablename__ = "incident"
    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    owner: Mapped[str] = mapped_column(String(64))
    original: Mapped[str]
    analysis: Mapped[dict] = mapped_column(JSONB)


class Complaint(Base):
    __tablename__ = "complaint"
    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    incident_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("incident.id"))
    body: Mapped[str]
    revision: Mapped[int] = mapped_column(default=1)


def digest(value: str) -> str:
    return hashlib.sha256(value.encode()).hexdigest()


@lru_cache
def engine():
    url = load_settings().database_url
    if not url:
        raise HTTPException(503, "Configure DATABASE_URL and run Alembic migrations")
    if not url.startswith("postgresql+psycopg://"):
        raise ValueError("DATABASE_URL requires postgresql+psycopg")
    return create_engine(url, pool_pre_ping=True, hide_parameters=True,
                         connect_args={"options": "-c search_path=bns_private,extensions,pg_catalog",
                                       "connect_timeout": 8})


class RequestSession(Session):
    def get_bind(self, *args, **kwargs):
        return engine()


def session():
    with RequestSession() as db:
        yield db

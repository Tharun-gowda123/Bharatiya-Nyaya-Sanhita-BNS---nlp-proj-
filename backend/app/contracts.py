from typing import Literal
from uuid import UUID
from pydantic import BaseModel, ConfigDict, Field, field_validator


class Contract(BaseModel):
    model_config = ConfigDict(extra="forbid")


class IncidentInput(Contract):
    description: str = Field(min_length=8, max_length=6000)

    @field_validator("description")
    @classmethod
    def meaningful(cls, value):
        if len(value.strip()) < 8 or sum(c.isalpha() for c in value) < 4:
            raise ValueError("Describe the incident in words")
        return value


class Facts(Contract):
    language: Literal["en", "hi", "hinglish"]
    summary: str = Field(min_length=1, max_length=1000)
    facts: list[str] = Field(max_length=20)
    entities: list[str] = Field(max_length=20)
    keywords: list[str] = Field(max_length=20)
    categories: list[str] = Field(max_length=8)
    chronology: list[str] = Field(max_length=12)


class Evidence(Contract):
    section_id: int
    condition_quote: str = Field(min_length=4, max_length=600)
    incident_quote: str = Field(max_length=600)
    status: Literal["supported", "missing", "contradicted"]
    explanation: str = Field(min_length=1, max_length=450)


class Assessment(Contract):
    evidence: list[Evidence] = Field(max_length=80)


class Citation(Contract):
    sha256: str
    document: str
    edition: str
    start_page: int
    end_page: int


class Provision(Contract):
    id: int
    act: str
    number: str
    title: str
    original_text: str
    source: Citation
    source_notes: list["SourceNote"] = Field(default_factory=list)


class SourceNote(Contract):
    page: int
    text: str


class Link(Contract):
    ipc_number: str | None
    relation: str
    source: Citation
    quote: str


class Links(Contract):
    status: Literal["mapped", "no_direct_equivalent", "source_unavailable"]
    entries: list[Link]


class Match(Contract):
    section: Provision
    ipc_mapping: Links
    explanation: str
    evidence: list[Evidence]


class Analysis(Contract):
    incident: Facts
    matches: list[Match]
    uncertain: bool
    limitations: list[str]


class IncidentView(Contract):
    id: UUID
    original: str
    analysis: Analysis


class NewIncident(IncidentView):
    access_token: str


class Generate(Contract):
    incident_id: UUID


class Edit(Contract):
    body: str = Field(min_length=1, max_length=40000, pattern=r"\S")
    revision: int = Field(ge=1)


class Draft(Contract):
    id: UUID
    incident_id: UUID
    body: str
    revision: int

from uuid import UUID

from pydantic import BaseModel

from app.schemas import SpeciesResponse


class IdentificationCandidateResponse(BaseModel):
    rank: int
    confidence_band: str
    species: SpeciesResponse


class IdentificationOrganismResponse(BaseModel):
    """One organism (or school of one kind) in the photo, most prominent identifiable one first."""

    position: int
    # [ymin, xmin, ymax, xmax] on a 0-1000 scale of the upright photo, or null.
    box: list[int] | None = None
    group_label: str | None = None
    count: int = 1
    candidates: list[IdentificationCandidateResponse]


class IdentificationJobResponse(BaseModel):
    job_id: UUID
    status: str
    # The first organism's candidates, for app versions that only know one organism per photo.
    candidates: list[IdentificationCandidateResponse]
    organisms: list[IdentificationOrganismResponse] = []
    fallback_available: bool = True
    error_code: str | None = None


class IdentificationJobCreateRequest(BaseModel):
    media_id: UUID

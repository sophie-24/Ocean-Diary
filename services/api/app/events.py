"""App product events (POST /v1/events) and the small per-user profile (GET/PUT /v1/me/profile).

Events feed the admin "나의 바다" card (see admin.py `_sea_stats`). Only allow-listed names are stored and
props are limited to a few short scalar values (ids, counts, enums), never free text.
"""

from datetime import datetime, timedelta, timezone
from typing import Literal
from uuid import UUID

from fastapi import APIRouter, Depends, Response, status
from pydantic import BaseModel, ConfigDict, Field, field_validator
from sqlalchemy.orm import Session

from app.auth import get_current_user_id
from app.database import get_session
from app.models import AppEvent, UserProfile

router = APIRouter(tags=["events"])

EventName = Literal[
    "sea_view",
    "sea_leave",
    "sea_creature_tap",
    "sea_visitor_site_click",
    "sea_sound_set",
    "starter_picked",
    "sea_new_residents_shown",
    # 사진으로 친구 찾기: one per photo when the diver decides (job id, outcome, wait/dwell ms).
    "discover_result",
]
MAX_BATCH = 50
MAX_PROPS = 8
MAX_PROP_CHARS = 40
# Client timestamps are trusted only inside this window (a batch can wait in the app's queue).
CLIENT_PAST = timedelta(hours=24)
CLIENT_FUTURE = timedelta(minutes=5)


class EventIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: EventName
    props: dict[str, str | int | float | bool | None] = Field(default_factory=dict)
    at: datetime | None = None

    @field_validator("props")
    @classmethod
    def small_props(cls, value: dict) -> dict:
        if len(value) > MAX_PROPS:
            raise ValueError("too many props")
        for key, item in value.items():
            if len(key) > 30:
                raise ValueError("prop name too long")
            if isinstance(item, str) and len(item) > MAX_PROP_CHARS:
                raise ValueError("prop value too long")
        return value


class EventBatch(BaseModel):
    model_config = ConfigDict(extra="forbid")

    events: list[EventIn] = Field(min_length=1, max_length=MAX_BATCH)


def _event_time(at: datetime | None, now: datetime) -> datetime:
    if at is None:
        return now
    if at.tzinfo is None:
        at = at.replace(tzinfo=timezone.utc)
    return at if now - CLIENT_PAST <= at <= now + CLIENT_FUTURE else now


@router.post("/v1/events", status_code=status.HTTP_204_NO_CONTENT)
def post_events(
    batch: EventBatch,
    user_id: UUID = Depends(get_current_user_id),
    session: Session = Depends(get_session),
) -> Response:
    now = datetime.now(timezone.utc)
    session.add_all(
        AppEvent(user_id=user_id, name=e.name, props=e.props, created_at=_event_time(e.at, now)) for e in batch.events
    )
    session.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


class ProfileOut(BaseModel):
    starter_species_no: str | None


class ProfileIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    starter_species_no: str | None = Field(default=None, pattern=r"^\d{3}$")


@router.get("/v1/me/profile", response_model=ProfileOut)
def get_profile(user_id: UUID = Depends(get_current_user_id), session: Session = Depends(get_session)) -> ProfileOut:
    profile = session.get(UserProfile, user_id)
    return ProfileOut(starter_species_no=profile.starter_species_no if profile else None)


@router.put("/v1/me/profile", response_model=ProfileOut)
def put_profile(
    payload: ProfileIn,
    user_id: UUID = Depends(get_current_user_id),
    session: Session = Depends(get_session),
) -> ProfileOut:
    profile = session.get(UserProfile, user_id)
    if profile is None:
        profile = UserProfile(user_id=user_id)
        session.add(profile)
    profile.starter_species_no = payload.starter_species_no
    session.commit()
    return ProfileOut(starter_species_no=profile.starter_species_no)

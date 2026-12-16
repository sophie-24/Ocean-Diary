"""
/v1/reports — user-submitted reports for missing species or sites.
"""
from uuid import UUID

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.auth import get_current_user_id
from app.database import get_session
from app.models import UserReport

router = APIRouter(prefix="/v1/reports", tags=["reports"])


class ReportIn(BaseModel):
    type: str = Field(..., pattern=r"^(species|site)$")
    sci_name: str = Field(..., min_length=2, max_length=200)
    note: str | None = Field(None, max_length=1000)


class ReportOut(BaseModel):
    id: str
    type: str
    sci_name: str
    note: str | None
    status: str
    created_at: str


def _out(r: UserReport) -> ReportOut:
    return ReportOut(
        id=str(r.id),
        type=r.type,
        sci_name=r.sci_name,
        note=r.note,
        status=r.status,
        created_at=r.created_at.isoformat(),
    )


# Sync handlers on the shared sync Session (the old async version needed greenlet, which the
# production image does not install, so the API crashed on start).
@router.post("", status_code=201, response_model=ReportOut)
def create_report(
    body: ReportIn,
    user_id: UUID = Depends(get_current_user_id),
    session: Session = Depends(get_session),
) -> ReportOut:
    report = UserReport(user_id=user_id, type=body.type, sci_name=body.sci_name, note=body.note)
    session.add(report)
    session.commit()
    session.refresh(report)
    return _out(report)


@router.get("", response_model=list[ReportOut])
def list_reports(
    user_id: UUID = Depends(get_current_user_id),
    session: Session = Depends(get_session),
) -> list[ReportOut]:
    """List the current user's own reports."""
    rows = session.scalars(
        select(UserReport)
        .where(UserReport.user_id == user_id)
        .order_by(UserReport.created_at.desc())
        .limit(50)
    ).all()
    return [_out(r) for r in rows]

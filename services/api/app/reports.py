"""
/v1/reports — user-submitted reports for missing species or sites.
"""
from datetime import datetime, timezone
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import _resolve_current_user_id
from app.database import SessionLocal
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


@router.post("", status_code=201)
async def create_report(body: ReportIn, user_id: UUID = Depends(_resolve_current_user_id)):
    async with SessionLocal() as db:
        report = UserReport(
            user_id=user_id,
            type=body.type,
            sci_name=body.sci_name,
            note=body.note,
        )
        db.add(report)
        await db.commit()
        await db.refresh(report)
        return ReportOut(
            id=str(report.id),
            type=report.type,
            sci_name=report.sci_name,
            note=report.note,
            status=report.status,
            created_at=report.created_at.isoformat(),
        )


@router.get("")
async def list_reports(user_id: UUID = Depends(_resolve_current_user_id)):
    """List the current user's own reports."""
    async with SessionLocal() as db:
        rows = (await db.execute(
            select(UserReport)
            .where(UserReport.user_id == user_id)
            .order_by(UserReport.created_at.desc())
            .limit(50)
        )).scalars().all()
        return [
            ReportOut(
                id=str(r.id),
                type=r.type,
                sci_name=r.sci_name,
                note=r.note,
                status=r.status,
                created_at=r.created_at.isoformat(),
            )
            for r in rows
        ]

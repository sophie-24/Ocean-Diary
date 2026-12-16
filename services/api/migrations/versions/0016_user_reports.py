"""user_reports: table for /v1/reports (missing species/site reports).

The model existed (app/models.py UserReport) but no migration created the table. Skips creation if
the table was already made by hand.

Revision ID: 0016_user_reports
Revises: 0015_app_events
Create Date: 2026-12-16
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0016_user_reports"
down_revision: Union[str, None] = "0015_app_events"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    if sa.inspect(op.get_bind()).has_table("user_reports"):
        return
    op.create_table(
        "user_reports",
        sa.Column("id", sa.Uuid(as_uuid=True), primary_key=True),
        sa.Column("user_id", sa.Uuid(as_uuid=True), nullable=False),
        sa.Column("type", sa.String(16), nullable=False),
        sa.Column("sci_name", sa.String(200), nullable=False),
        sa.Column("note", sa.Text(), nullable=True),
        sa.Column("status", sa.String(16), nullable=False, server_default="pending"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.Column("reviewed_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.create_index("ix_user_reports_user_id", "user_reports", ["user_id"])
    op.execute('ALTER TABLE "user_reports" ENABLE ROW LEVEL SECURITY')


def downgrade() -> None:
    op.drop_index("ix_user_reports_user_id", table_name="user_reports")
    op.drop_table("user_reports")

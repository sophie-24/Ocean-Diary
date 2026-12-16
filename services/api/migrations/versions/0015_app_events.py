"""나의 바다 MVP: app event log (product metrics) and a small per-user profile (첫 친구).

Revision ID: 0015_app_events
Revises: 0014_enable_rls
Create Date: 2026-12-16
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0015_app_events"
down_revision: Union[str, None] = "0014_enable_rls"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "app_events",
        sa.Column("id", sa.BigInteger(), sa.Identity(always=False), primary_key=True),
        sa.Column("user_id", sa.Uuid(as_uuid=True), nullable=False),
        sa.Column("name", sa.String(40), nullable=False),
        sa.Column("props", postgresql.JSONB(), nullable=False, server_default=sa.text("'{}'::jsonb")),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
    )
    op.create_index("ix_app_events_user_created", "app_events", ["user_id", "created_at"])
    op.create_index("ix_app_events_name_created", "app_events", ["name", "created_at"])

    op.create_table(
        "user_profiles",
        sa.Column("user_id", sa.Uuid(as_uuid=True), primary_key=True),
        sa.Column("starter_species_no", sa.String(3), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
    )

    # Same hardening as 0014: the API connects as owner (bypasses RLS); the Supabase Data API sees nothing.
    op.execute('ALTER TABLE "app_events" ENABLE ROW LEVEL SECURITY')
    op.execute('ALTER TABLE "user_profiles" ENABLE ROW LEVEL SECURITY')


def downgrade() -> None:
    op.drop_table("user_profiles")
    op.drop_index("ix_app_events_name_created", table_name="app_events")
    op.drop_index("ix_app_events_user_created", table_name="app_events")
    op.drop_table("app_events")

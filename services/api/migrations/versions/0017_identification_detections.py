"""identification_detections: several organisms per photo, each with its own ranked candidates.

Old jobs keep their candidates with detection_id NULL (read as one organism). The old unique
(job_id, rank) becomes a partial index for those rows, and new rows are unique per detection.

Revision ID: 0017_identification_detections
Revises: 0016_user_reports
Create Date: 2026-12-21
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0017_identification_detections"
down_revision: Union[str, None] = "0016_user_reports"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "identification_detections",
        sa.Column("id", sa.Uuid(as_uuid=True), primary_key=True),
        sa.Column(
            "job_id",
            sa.Uuid(as_uuid=True),
            sa.ForeignKey("identification_jobs.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("position", sa.SmallInteger(), nullable=False),
        sa.Column("box_ymin", sa.SmallInteger(), nullable=True),
        sa.Column("box_xmin", sa.SmallInteger(), nullable=True),
        sa.Column("box_ymax", sa.SmallInteger(), nullable=True),
        sa.Column("box_xmax", sa.SmallInteger(), nullable=True),
        sa.Column("group_label", sa.String(60), nullable=True),
        sa.Column("count", sa.SmallInteger(), nullable=False, server_default="1"),
        sa.CheckConstraint("position BETWEEN 1 AND 12", name="ck_identification_detections_position"),
        sa.CheckConstraint("count >= 1", name="ck_identification_detections_count"),
        sa.UniqueConstraint("job_id", "position", name="uq_identification_detections_job_position"),
    )
    op.create_index("ix_identification_detections_job_id", "identification_detections", ["job_id"])
    # Same as the other tables since 0014: only the API (service role) reads these.
    op.execute("ALTER TABLE identification_detections ENABLE ROW LEVEL SECURITY")

    op.add_column(
        "identification_candidates",
        sa.Column(
            "detection_id",
            sa.Uuid(as_uuid=True),
            sa.ForeignKey("identification_detections.id", ondelete="CASCADE"),
            nullable=True,
        ),
    )
    op.create_index("ix_identification_candidates_detection_id", "identification_candidates", ["detection_id"])
    op.drop_constraint("uq_identification_candidates_job_rank", "identification_candidates", type_="unique")
    op.create_index(
        "uq_identification_candidates_job_rank",
        "identification_candidates",
        ["job_id", "rank"],
        unique=True,
        postgresql_where=sa.text("detection_id IS NULL"),
    )
    op.create_index(
        "uq_identification_candidates_detection_rank",
        "identification_candidates",
        ["detection_id", "rank"],
        unique=True,
        postgresql_where=sa.text("detection_id IS NOT NULL"),
    )


def downgrade() -> None:
    op.drop_index("uq_identification_candidates_detection_rank", table_name="identification_candidates")
    op.drop_index("uq_identification_candidates_job_rank", table_name="identification_candidates")
    # Multi-organism rows would break the old (job_id, rank) uniqueness: keep only the first organism.
    op.execute(
        """
        DELETE FROM identification_candidates c
        USING identification_detections d
        WHERE c.detection_id = d.id AND d.position > 1
        """
    )
    op.create_unique_constraint(
        "uq_identification_candidates_job_rank", "identification_candidates", ["job_id", "rank"]
    )
    op.drop_index("ix_identification_candidates_detection_id", table_name="identification_candidates")
    op.drop_column("identification_candidates", "detection_id")
    op.drop_index("ix_identification_detections_job_id", table_name="identification_detections")
    op.drop_table("identification_detections")

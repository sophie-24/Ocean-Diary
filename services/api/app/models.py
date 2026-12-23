from datetime import date, datetime, timezone
from uuid import UUID, uuid4

from sqlalchemy import (
    BigInteger,
    Date,
    Integer,
    Boolean,
    CheckConstraint,
    DateTime,
    Float,
    ForeignKey,
    Index,
    SmallInteger,
    String,
    Text,
    UniqueConstraint,
    Uuid,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database import Base


def utc_now() -> datetime:
    return datetime.now(timezone.utc)


class Species(Base):
    __tablename__ = "species"

    id: Mapped[UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=uuid4)
    slug: Mapped[str] = mapped_column(String(100), unique=True, nullable=False)
    common_name_ko: Mapped[str] = mapped_column(String(100), nullable=False, index=True)
    scientific_name: Mapped[str] = mapped_column(String(200), nullable=False, index=True)
    description_ko: Mapped[str] = mapped_column(Text, nullable=False)
    taxonomy_json: Mapped[dict | None] = mapped_column(JSONB, nullable=True)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    # v2 field-guide catalog (data/species/species-v3.json). Null for the legacy v1 coastal set.
    catalog_no: Mapped[str | None] = mapped_column(String(3), unique=True, nullable=True)
    group_ko: Mapped[str | None] = mapped_column(String(40), nullable=True, index=True)
    subgroup_ko: Mapped[str | None] = mapped_column(String(40), nullable=True)
    common_name_en: Mapped[str | None] = mapped_column(String(120), nullable=True)
    art_key: Mapped[str | None] = mapped_column(String(40), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )

    artwork: Mapped["SpeciesArtwork | None"] = relationship(
        back_populates="species", uselist=False, cascade="all, delete-orphan"
    )


class SpeciesArtwork(Base):
    __tablename__ = "species_artworks"

    id: Mapped[UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=uuid4)
    species_id: Mapped[UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("species.id", ondelete="CASCADE"), unique=True, nullable=False
    )
    asset_key: Mapped[str] = mapped_column(String(500), nullable=False)
    thumbnail_key: Mapped[str | None] = mapped_column(String(500), nullable=True)
    style_name: Mapped[str] = mapped_column(String(50), nullable=False, default="storybook")
    license_source: Mapped[str] = mapped_column(String(500), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())

    species: Mapped[Species] = relationship(back_populates="artwork")


class MediaAsset(Base):
    __tablename__ = "media_assets"
    __table_args__ = (
        CheckConstraint("byte_size > 0 AND byte_size <= 15728640", name="ck_media_assets_size"),
        CheckConstraint(
            "upload_byte_size IS NULL OR upload_byte_size BETWEEN 1 AND 15728640",
            name="ck_media_assets_upload_size",
        ),
        CheckConstraint(
            "mime_type IN ('image/jpeg', 'image/png')", name="ck_media_assets_mime_type"
        ),
        CheckConstraint(
            "status IN ('pending_upload', 'processing', 'ready', 'rejected', 'deleted')",
            name="ck_media_assets_status",
        ),
        CheckConstraint(
            "(external_ai_consent_provider IS NULL AND external_ai_consent_at IS NULL AND "
            "external_ai_consent_version IS NULL) OR "
            "(external_ai_consent_provider IS NOT NULL AND external_ai_consent_at IS NOT NULL AND "
            "external_ai_consent_version IS NOT NULL)",
            name="ck_media_assets_ai_consent_complete",
        ),
        UniqueConstraint(
            "owner_user_id", "upload_intent_key", name="uq_media_assets_owner_upload_intent_key"
        ),
    )

    id: Mapped[UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=uuid4)
    owner_user_id: Mapped[UUID] = mapped_column(Uuid(as_uuid=True), nullable=False, index=True)
    storage_key: Mapped[str] = mapped_column(String(500), unique=True, nullable=False)
    upload_storage_key: Mapped[str | None] = mapped_column(String(500), unique=True, nullable=True)
    upload_intent_key: Mapped[str | None] = mapped_column(String(128), nullable=True)
    mime_type: Mapped[str] = mapped_column(String(50), nullable=False)
    byte_size: Mapped[int] = mapped_column(BigInteger, nullable=False)
    upload_byte_size: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    upload_sha256: Mapped[str | None] = mapped_column(String(64), nullable=True)
    width: Mapped[int | None] = mapped_column(nullable=True)
    height: Mapped[int | None] = mapped_column(nullable=True)
    sha256: Mapped[str | None] = mapped_column(String(64), nullable=True)
    external_ai_consent_provider: Mapped[str | None] = mapped_column(String(80), nullable=True)
    external_ai_consent_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    external_ai_consent_version: Mapped[str | None] = mapped_column(String(30), nullable=True)
    status: Mapped[str] = mapped_column(String(30), nullable=False, default="pending_upload")
    captured_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    storage_deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class IdentificationJob(Base):
    __tablename__ = "identification_jobs"
    __table_args__ = (
        CheckConstraint(
            "status IN ('queued', 'running', 'succeeded', 'failed')",
            name="ck_identification_jobs_status",
        ),
    )

    id: Mapped[UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=uuid4)
    user_id: Mapped[UUID] = mapped_column(Uuid(as_uuid=True), nullable=False, index=True)
    media_asset_id: Mapped[UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("media_assets.id", ondelete="CASCADE"), nullable=False
    )
    status: Mapped[str] = mapped_column(String(30), nullable=False, default="queued", index=True)
    provider: Mapped[str | None] = mapped_column(String(80), nullable=True)
    model_version: Mapped[str | None] = mapped_column(String(120), nullable=True)
    error_code: Mapped[str | None] = mapped_column(String(80), nullable=True)
    idempotency_key: Mapped[str | None] = mapped_column(String(128), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    candidates: Mapped[list["IdentificationCandidate"]] = relationship(
        back_populates="job", cascade="all, delete-orphan", order_by="IdentificationCandidate.rank"
    )
    detections: Mapped[list["IdentificationDetection"]] = relationship(
        back_populates="job", cascade="all, delete-orphan", order_by="IdentificationDetection.position"
    )


class IdentificationDetection(Base):
    """One organism (or school of one kind) found in a photo. Candidates hang off it by rank.

    Jobs from before multi-organism identification have no detections; their candidates have
    detection_id NULL and are read as a single organism.
    """

    __tablename__ = "identification_detections"
    __table_args__ = (
        CheckConstraint("position BETWEEN 1 AND 12", name="ck_identification_detections_position"),
        CheckConstraint("count >= 1", name="ck_identification_detections_count"),
        UniqueConstraint("job_id", "position", name="uq_identification_detections_job_position"),
    )

    id: Mapped[UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=uuid4)
    job_id: Mapped[UUID] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("identification_jobs.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    position: Mapped[int] = mapped_column(SmallInteger, nullable=False)
    # Box on a 0-1000 scale of the upright photo; all NULL when the model gave none.
    box_ymin: Mapped[int | None] = mapped_column(SmallInteger, nullable=True)
    box_xmin: Mapped[int | None] = mapped_column(SmallInteger, nullable=True)
    box_ymax: Mapped[int | None] = mapped_column(SmallInteger, nullable=True)
    box_xmax: Mapped[int | None] = mapped_column(SmallInteger, nullable=True)
    group_label: Mapped[str | None] = mapped_column(String(60), nullable=True)
    count: Mapped[int] = mapped_column(SmallInteger, nullable=False, default=1)
    job: Mapped[IdentificationJob] = relationship(back_populates="detections")
    candidates: Mapped[list["IdentificationCandidate"]] = relationship(
        back_populates="detection", order_by="IdentificationCandidate.rank"
    )


class IdentificationCandidate(Base):
    __tablename__ = "identification_candidates"
    __table_args__ = (
        CheckConstraint("rank BETWEEN 1 AND 3", name="ck_identification_candidates_rank"),
        CheckConstraint(
            "confidence_band IN ('high', 'medium', 'low')",
            name="ck_identification_candidates_confidence",
        ),
        # Rank is per organism: unique per detection, and per job for old single-organism rows.
        Index(
            "uq_identification_candidates_job_rank",
            "job_id",
            "rank",
            unique=True,
            postgresql_where=text("detection_id IS NULL"),
        ),
        Index(
            "uq_identification_candidates_detection_rank",
            "detection_id",
            "rank",
            unique=True,
            postgresql_where=text("detection_id IS NOT NULL"),
        ),
    )

    id: Mapped[UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=uuid4)
    job_id: Mapped[UUID] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("identification_jobs.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    species_id: Mapped[UUID | None] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("species.id", ondelete="SET NULL"), nullable=True
    )
    detection_id: Mapped[UUID | None] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("identification_detections.id", ondelete="CASCADE"),
        nullable=True,
        index=True,
    )
    rank: Mapped[int] = mapped_column(SmallInteger, nullable=False)
    score: Mapped[float | None] = mapped_column(Float, nullable=True)
    confidence_band: Mapped[str] = mapped_column(String(20), nullable=False)
    label_raw: Mapped[str | None] = mapped_column(String(200), nullable=True)
    job: Mapped[IdentificationJob] = relationship(back_populates="candidates")
    detection: Mapped["IdentificationDetection | None"] = relationship(back_populates="candidates")
    species: Mapped[Species | None] = relationship()


class Observation(Base):
    __tablename__ = "observations"
    __table_args__ = (
        CheckConstraint(
            "identified_by IN ('ai_confirmed', 'user_selected', 'unidentified')",
            name="ck_observations_identified_by",
        ),
        CheckConstraint(
            "(identified_by = 'unidentified' AND species_id IS NULL) OR "
            "(identified_by IN ('ai_confirmed', 'user_selected') AND species_id IS NOT NULL)",
            name="ck_observations_species_selection",
        ),
        UniqueConstraint("user_id", "idempotency_key", name="uq_observations_idempotency"),
    )

    id: Mapped[UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=uuid4)
    user_id: Mapped[UUID] = mapped_column(Uuid(as_uuid=True), nullable=False, index=True)
    species_id: Mapped[UUID | None] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("species.id", ondelete="RESTRICT"), nullable=True, index=True
    )
    media_asset_id: Mapped[UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("media_assets.id", ondelete="RESTRICT"), nullable=False
    )
    identification_job_id: Mapped[UUID | None] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("identification_jobs.id", ondelete="SET NULL"), nullable=True
    )
    identified_by: Mapped[str] = mapped_column(String(30), nullable=False)
    dive_log_id: Mapped[UUID | None] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("dive_logs.id", ondelete="SET NULL"), nullable=True, index=True
    )
    region_label: Mapped[str | None] = mapped_column(String(100), nullable=True)
    observed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    idempotency_key: Mapped[str] = mapped_column(String(128), nullable=False)
    species: Mapped[Species | None] = relationship()
    media_asset: Mapped[MediaAsset] = relationship()


class ApiRateLimitEvent(Base):
    __tablename__ = "api_rate_limit_events"
    __table_args__ = (Index("ix_api_rate_limit_bucket_occurred", "bucket_key", "occurred_at"),)

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    bucket_key: Mapped[str] = mapped_column(String(64), nullable=False)
    occurred_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now(), index=True
    )


class AiProviderFailureEvent(Base):
    __tablename__ = "ai_provider_failure_events"
    __table_args__ = (Index("ix_ai_provider_failure_provider_occurred", "provider", "occurred_at"),)

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    provider: Mapped[str] = mapped_column(String(80), nullable=False)
    occurred_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )


class AccountDeletionTombstone(Base):
    """Block still-valid access tokens after user data and auth deletion."""

    __tablename__ = "account_deletion_tombstones"
    __table_args__ = (
        CheckConstraint(
            "(status = 'pending' AND completed_at IS NULL AND block_expires_at IS NULL) OR "
            "(status = 'complete' AND completed_at IS NOT NULL AND block_expires_at IS NOT NULL)",
            name="ck_account_deletion_tombstone_state",
        ),
        Index("ix_account_deletion_tombstones_expiry", "block_expires_at"),
    )

    user_id: Mapped[UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True)
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="pending")
    requested_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    block_expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class DiveSite(Base):
    """명소 (wrecks, sculptures, caves, monuments) from data/sites/sites-v1.json."""

    __tablename__ = "dive_sites"

    id: Mapped[UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True)
    catalog_no: Mapped[str] = mapped_column(String(3), unique=True, nullable=False)
    category_ko: Mapped[str] = mapped_column(String(40), nullable=False, index=True)
    name_ko: Mapped[str] = mapped_column(String(100), nullable=False, index=True)
    name_en: Mapped[str] = mapped_column(String(160), nullable=False)
    country_ko: Mapped[str] = mapped_column(String(60), nullable=False)
    region_ko: Mapped[str] = mapped_column(String(100), nullable=False)
    note_ko: Mapped[str] = mapped_column(Text, nullable=False, default="")
    depth_label: Mapped[str | None] = mapped_column(String(40), nullable=True)
    level_label: Mapped[str | None] = mapped_column(String(40), nullable=True)
    art_key: Mapped[str] = mapped_column(String(40), nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)


class DiveLog(Base):
    """A scuba dive, freediving session or snorkel outing. Location is stored by name only (no GPS)."""

    __tablename__ = "dive_logs"
    __table_args__ = (
        CheckConstraint("kind IN ('scuba', 'free', 'snorkel')", name="ck_dive_logs_kind"),
        CheckConstraint("char_length(diary_text) <= 500", name="ck_dive_logs_diary_length"),
        UniqueConstraint("user_id", "kind", "seq", name="uq_dive_logs_user_kind_seq"),
        UniqueConstraint("user_id", "idempotency_key", name="uq_dive_logs_idempotency"),
        Index("ix_dive_logs_user_date", "user_id", "dive_date"),
    )

    id: Mapped[UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=uuid4)
    user_id: Mapped[UUID] = mapped_column(Uuid(as_uuid=True), nullable=False, index=True)
    kind: Mapped[str] = mapped_column(String(10), nullable=False)
    seq: Mapped[int] = mapped_column(Integer, nullable=False)
    dive_date: Mapped[date] = mapped_column(Date, nullable=False)
    region_label: Mapped[str] = mapped_column(String(100), nullable=False)
    point_label: Mapped[str] = mapped_column(String(100), nullable=False)
    title: Mapped[str | None] = mapped_column(String(60), nullable=True)
    details: Mapped[dict] = mapped_column(JSONB, nullable=False, default=dict)
    diary_text: Mapped[str | None] = mapped_column(Text, nullable=True)
    sticker_layout: Mapped[list | None] = mapped_column(JSONB, nullable=True)
    is_draft: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    site_id: Mapped[UUID | None] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("dive_sites.id", ondelete="SET NULL"), nullable=True
    )
    idempotency_key: Mapped[str] = mapped_column(String(128), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    site: Mapped[DiveSite | None] = relationship()


class SiteStamp(Base):
    """First visit to a 명소, stamped from a dive log."""

    __tablename__ = "site_stamps"

    user_id: Mapped[UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True)
    site_id: Mapped[UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("dive_sites.id", ondelete="CASCADE"), primary_key=True
    )
    dive_log_id: Mapped[UUID | None] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("dive_logs.id", ondelete="SET NULL"), nullable=True
    )
    stamped_on: Mapped[date] = mapped_column(Date, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())

    site: Mapped[DiveSite] = relationship()


class UserReport(Base):
    """User-submitted report for a missing species or site."""

    __tablename__ = "user_reports"

    id: Mapped[UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=uuid4)
    user_id: Mapped[UUID] = mapped_column(Uuid(as_uuid=True), nullable=False, index=True)
    type: Mapped[str] = mapped_column(String(16), nullable=False)  # "species" | "site"
    sci_name: Mapped[str] = mapped_column(String(200), nullable=False)
    note: Mapped[str | None] = mapped_column(Text, nullable=True)
    status: Mapped[str] = mapped_column(String(16), nullable=False, default="pending")  # pending | approved | rejected
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    reviewed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class AppEvent(Base):
    """Product-metrics event from the app (POST /v1/events). Names come from an allow-list; props stay small."""

    __tablename__ = "app_events"
    __table_args__ = (
        Index("ix_app_events_user_created", "user_id", "created_at"),
        Index("ix_app_events_name_created", "name", "created_at"),
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    user_id: Mapped[UUID] = mapped_column(Uuid(as_uuid=True), nullable=False)
    name: Mapped[str] = mapped_column(String(40), nullable=False)
    props: Mapped[dict] = mapped_column(JSONB, nullable=False, default=dict)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now())


class UserProfile(Base):
    """Small per-user app profile. starter_species_no = 첫 친구 picked in onboarding (not counted in 도감)."""

    __tablename__ = "user_profiles"

    user_id: Mapped[UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True)
    starter_species_no: Mapped[str | None] = mapped_column(String(3), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())

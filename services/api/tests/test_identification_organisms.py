"""여러 생물 인식: 생물별 박스·후보 파싱, 잘라서 다시 보기, 작업 저장과 API 응답(예전 앱 호환 포함)."""

import io
from datetime import datetime, timedelta, timezone
from uuid import uuid4

import pytest
from PIL import Image
from sqlalchemy import select, text

import app.identification_providers as providers
import app.worker as worker
from app.database import SessionLocal
from app.identification_providers import (
    OrganismPrediction,
    SpeciesLabel,
    SpeciesPrediction,
    crop_box,
    needs_recheck,
    parse_organisms,
)
from app.models import IdentificationDetection, Species
from .conftest import USERS, headers

ALLOWED = {"a", "b", "c", "d"}


def _cand(slug, band="high"):
    return {"slug": slug, "confidence_band": band}


def test_parse_organisms_orders_dedupes_and_keeps_group_only():
    result = {
        "organisms": [
            {"box_2d": [0, 0, 1000, 1000], "group_ko": "새우류", "count": 1, "candidates": []},
            {"box_2d": [100, 200, 300, 400], "group_ko": "나비고기류", "count": 3, "candidates": [_cand("a"), _cand("b", "low")]},
            {"box_2d": [500, 500, 600, 600], "group_ko": "나비고기류", "count": 1, "candidates": [_cand("a")]},
            {"box_2d": [1200, -5, 700, 300], "group_ko": " 곰치류 ", "count": 0, "candidates": [_cand("c", "medium"), _cand("c")]},
            {"box_2d": [1, 2, 3], "group_ko": "", "count": 1, "candidates": []},
        ]
    }
    organisms = parse_organisms(result, ALLOWED)
    # Identifiable first, the duplicate top species dropped, the empty entry dropped.
    assert [o.candidates[0].slug if o.candidates else o.group_ko for o in organisms] == ["a", "c", "새우류"]
    assert organisms[0].count == 3 and organisms[0].box == (100, 200, 300, 400)
    eel = organisms[1]
    assert eel.box == (700, 0, 1000, 300)  # clamped and ordered
    assert eel.group_ko == "곰치류" and eel.count == 1
    assert [c.slug for c in eel.candidates] == ["c"]  # de-duplicated


def test_parse_organisms_rejects_unknown_species():
    with pytest.raises(ValueError):
        parse_organisms({"organisms": [{"box_2d": [0, 0, 10, 10], "group_ko": "x", "count": 1, "candidates": [_cand("zzz")]}]}, ALLOWED)


def test_needs_recheck_small_or_unsure():
    big_sure = OrganismPrediction(box=(0, 0, 800, 800), group_ko=None, count=1, candidates=[SpeciesPrediction("a", "high")])
    small_sure = OrganismPrediction(box=(0, 0, 200, 200), group_ko=None, count=1, candidates=[SpeciesPrediction("a", "high")])
    big_unsure = OrganismPrediction(box=(0, 0, 800, 800), group_ko=None, count=1, candidates=[SpeciesPrediction("a", "low")])
    no_box = OrganismPrediction(box=None, group_ko="x", count=1, candidates=[])
    assert [needs_recheck(o) for o in (big_sure, small_sure, big_unsure, no_box)] == [False, True, True, False]


def _jpeg(w=400, h=300):
    image = Image.new("RGB", (w, h), (10, 60, 120))
    out = io.BytesIO()
    image.save(out, format="JPEG")
    return out.getvalue()


def test_crop_box_has_margin_and_min_size():
    crop = Image.open(io.BytesIO(crop_box(_jpeg(), (100, 100, 200, 200))))
    # 40x30 px box + 20% margin each side = 56x42, upscaled so the short side is 320.
    assert min(crop.size) == 320
    assert crop.size[0] > crop.size[1]


def test_identify_rechecks_cropped_organisms(monkeypatch):
    calls = []

    def fake_call(prompt, image_bytes, mime, schema, name):
        calls.append(name)
        if name == "marine_organisms":
            return {
                "organisms": [
                    {"box_2d": [0, 0, 900, 900], "group_ko": "가오리류", "count": 1, "candidates": [_cand("a")]},
                    {"box_2d": [800, 800, 950, 950], "group_ko": "갯민숭달팽이류", "count": 1, "candidates": [_cand("b", "low")]},
                    {"box_2d": [10, 900, 100, 990], "group_ko": "새우류", "count": 1, "candidates": []},
                ]
            }
        assert mime == "image/jpeg" and schema["required"] == ["candidates"]
        # The close-up of the slug ("b") one is sure it is "d"; the shrimp stays unknown.
        return {"candidates": [_cand("d", "high")] if len([c for c in calls if c != "marine_organisms"]) == 1 else []}

    monkeypatch.setattr(providers, "_call_openai", fake_call)
    monkeypatch.setattr(providers, "settings", providers.settings.__class__(**{
        **providers.settings.__dict__, "identification_provider": "openai", "openai_api_key": "k", "identification_recheck_max": 3,
    }))
    catalog = [SpeciesLabel(s, s, s) for s in sorted(ALLOWED)]
    organisms = providers.identify_with_configured_provider(_jpeg(), "image/jpeg", catalog)
    assert calls.count("marine_organisms") == 1
    assert calls.count("marine_species_candidates") == 2  # the big sure ray is not rechecked
    assert [o.candidates[0].slug if o.candidates else o.group_ko for o in organisms] == ["a", "d", "새우류"]


def test_identify_survives_failed_recheck(monkeypatch):
    def fake_call(prompt, image_bytes, mime, schema, name):
        if name == "marine_organisms":
            return {"organisms": [{"box_2d": [0, 0, 100, 100], "group_ko": "x", "count": 1, "candidates": [_cand("b", "low")]}]}
        raise providers.IdentificationProviderError("AI_PROVIDER_UNAVAILABLE")

    monkeypatch.setattr(providers, "_call_openai", fake_call)
    monkeypatch.setattr(providers, "settings", providers.settings.__class__(**{
        **providers.settings.__dict__, "identification_provider": "openai", "openai_api_key": "k",
    }))
    organisms = providers.identify_with_configured_provider(_jpeg(), "image/jpeg", [SpeciesLabel("b", "b", "b")])
    assert organisms[0].candidates == [SpeciesPrediction("b", "low")]


# --- DB: worker saves organisms, the API returns them, observations accept any organism's candidate ---


def _media_and_job(session):
    uid = USERS["user-a"]
    mid, jid = uuid4(), uuid4()
    now = datetime.now(timezone.utc)
    session.execute(
        text("INSERT INTO media_assets (id, owner_user_id, storage_key, mime_type, byte_size, status, expires_at) "
             "VALUES (:i, :u, :k, 'image/jpeg', :n, 'ready', :e)"),
        {"i": mid, "u": uid, "k": f"media/{mid}.jpg", "n": len(_jpeg()), "e": now + timedelta(days=1)},
    )
    session.execute(
        text("INSERT INTO identification_jobs (id, user_id, media_asset_id, status, created_at) VALUES (:i, :u, :m, 'queued', :c)"),
        {"i": jid, "u": uid, "m": mid, "c": now - timedelta(days=400)},
    )
    return mid, jid


@pytest.fixture()
def two_species():
    with SessionLocal() as s:
        rows = list(s.scalars(select(Species).where(Species.is_active.is_(True)).order_by(Species.slug).limit(3)))
    assert len(rows) == 3, "seed species first (python -m app.seed_species)"
    return rows


def test_worker_saves_organisms_and_api_returns_them(client, monkeypatch, two_species):
    a, b, c = two_species
    with SessionLocal.begin() as s:
        mid, jid = _media_and_job(s)

    class Body(io.BytesIO):
        pass

    class FakeStorage:
        def get_object(self, Bucket, Key):
            return {"Body": Body(_jpeg())}

    monkeypatch.setattr(worker, "storage_client", lambda: FakeStorage())
    monkeypatch.setattr(
        worker,
        "identify_with_configured_provider",
        lambda image, mime, catalog: [
            OrganismPrediction(box=(100, 100, 500, 600), group_ko="쏠배감펭류", count=1,
                               candidates=[SpeciesPrediction(a.slug, "high"), SpeciesPrediction(b.slug, "low")]),
            OrganismPrediction(box=(600, 50, 900, 300), group_ko="나비고기류", count=4,
                               candidates=[SpeciesPrediction(c.slug, "medium")]),
            OrganismPrediction(box=None, group_ko="새우류", count=1, candidates=[]),
        ],
    )
    try:
        # Other queued jobs in the dev DB would be picked first: run until ours is done.
        for _ in range(20):
            worker.run_one_job()
            with SessionLocal() as s:
                if s.scalar(text("SELECT status FROM identification_jobs WHERE id = :j"), {"j": jid}) != "queued":
                    break

        body = client.get(f"/v1/identification-jobs/{jid}", headers=headers()).json()
        assert body["status"] == "succeeded"
        orgs = body["organisms"]
        assert [o["position"] for o in orgs] == [1, 2, 3]
        assert orgs[0]["box"] == [100, 100, 500, 600] and orgs[0]["group_label"] == "쏠배감펭류"
        assert [x["species"]["id"] for x in orgs[0]["candidates"]] == [str(a.id), str(b.id)]
        assert orgs[1]["count"] == 4 and orgs[1]["candidates"][0]["rank"] == 1
        assert orgs[2]["box"] is None and orgs[2]["candidates"] == []
        # Older apps read `candidates`: the first organism's list.
        assert [x["species"]["id"] for x in body["candidates"]] == [str(a.id), str(b.id)]

        # One photo, two confirmed friends: both observations are AI-confirmed from this job.
        for sp, key in ((a, "obs-org-1"), (c, "obs-org-2")):
            r = client.post("/v1/observations", headers=headers(key=f"{key}-{jid.hex[:8]}"), json={
                "media_id": str(mid), "species_id": str(sp.id), "identification_job_id": str(jid),
                "identified_by": "ai_confirmed", "observed_at": "2026-12-20T03:00:00Z",
                "region_label": None, "dive_log_id": None,
            })
            assert r.status_code == 201, r.text
    finally:
        with SessionLocal.begin() as s:
            s.execute(text("DELETE FROM observations WHERE media_asset_id = :m"), {"m": mid})
            s.execute(text("DELETE FROM identification_jobs WHERE id = :j"), {"j": jid})
            assert s.scalar(select(IdentificationDetection.id).where(IdentificationDetection.job_id == jid)) is None


def test_legacy_job_without_detections_is_one_organism(client, two_species):
    a, b, _ = two_species
    with SessionLocal.begin() as s:
        mid, jid = _media_and_job(s)
        s.execute(text("UPDATE identification_jobs SET status = 'succeeded' WHERE id = :j"), {"j": jid})
        for rank, sp in enumerate((a, b), start=1):
            s.execute(
                text("INSERT INTO identification_candidates (id, job_id, species_id, rank, confidence_band) VALUES (:i, :j, :s, :r, 'high')"),
                {"i": uuid4(), "j": jid, "s": sp.id, "r": rank},
            )
    try:
        body = client.get(f"/v1/identification-jobs/{jid}", headers=headers()).json()
        assert len(body["organisms"]) == 1 and body["organisms"][0]["box"] is None
        assert [x["species"]["id"] for x in body["organisms"][0]["candidates"]] == [str(a.id), str(b.id)]
        assert body["candidates"] == body["organisms"][0]["candidates"]
    finally:
        with SessionLocal.begin() as s:
            s.execute(text("DELETE FROM identification_jobs WHERE id = :j"), {"j": jid})


def test_merge_recheck_keeps_first_answer_unless_close_up_is_more_confident():
    from app.identification_providers import SpeciesPrediction, merge_recheck

    clown = SpeciesPrediction("clown", "medium")
    cat = SpeciesPrediction("catfish", "low")
    anemone = SpeciesPrediction("anemone", "medium")
    # Unsure close-up: first answer stays on top, close-up fills the remaining slots.
    assert [c.slug for c in merge_recheck([clown], [cat, anemone])] == ["clown", "catfish", "anemone"]
    # Equally confident close-up does not take over either.
    assert merge_recheck([clown], [anemone])[0].slug == "clown"
    # A more confident close-up leads; the first pick stays as a fallback.
    sure = SpeciesPrediction("ocellaris", "high")
    assert [c.slug for c in merge_recheck([clown, cat], [sure])] == ["ocellaris", "clown", "catfish"]
    # No first candidates (group only): the close-up is used as is.
    assert merge_recheck([], [sure, cat]) == [sure, cat]
    assert merge_recheck([clown], []) == [clown]

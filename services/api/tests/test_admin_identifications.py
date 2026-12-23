"""관리자 AI 식별 로그: 사용자 선택(정답/다른 후보/직접 고름/미결정)과 앱이 보낸 대기·체류 시간."""

import dataclasses
from datetime import datetime, timedelta, timezone
from uuid import uuid4

import pytest
from sqlalchemy import delete, text

import app.admin as admin_mod
from app.database import SessionLocal
from app.models import AppEvent
from app.settings import settings
from .conftest import USERS, headers


@pytest.fixture()
def admin(client, monkeypatch):
    monkeypatch.setattr(admin_mod, "settings", dataclasses.replace(settings, admin_secret="test-admin"))
    monkeypatch.setattr(admin_mod, "_media_url", lambda key: f"https://photos.test/{key}" if key else None)
    created: dict[str, list] = {"species": [], "jobs": []}
    yield client, {"Authorization": "Bearer test-admin"}, created
    with SessionLocal.begin() as s:
        s.execute(delete(AppEvent))
        for job in created["jobs"]:
            s.execute(text("DELETE FROM identification_candidates WHERE job_id = :j"), {"j": job})
            s.execute(text("DELETE FROM identification_jobs WHERE id = :j"), {"j": job})
    with SessionLocal.begin() as s:
        uid = USERS["user-a"]
        s.execute(text("DELETE FROM observations WHERE user_id = :u"), {"u": uid})
        s.execute(text("DELETE FROM media_assets WHERE owner_user_id = :u"), {"u": uid})
        for sp in created["species"]:
            s.execute(text("DELETE FROM species WHERE id = :s"), {"s": sp})


def _species(s, created, name):
    sid = uuid4()
    s.execute(
        text("INSERT INTO species (id, slug, common_name_ko, scientific_name, description_ko) VALUES (:i, :slug, :n, :n, '')"),
        {"i": sid, "slug": f"t-{sid.hex[:10]}", "n": name},
    )
    created["species"].append(sid)
    return sid


def _job(s, created, cands, chosen=None, by=None):
    uid = USERS["user-a"]
    mid, jid = uuid4(), uuid4()
    now = datetime.now(timezone.utc)
    s.execute(
        text("INSERT INTO media_assets (id, owner_user_id, storage_key, mime_type, byte_size, status, expires_at) "
             "VALUES (:i, :u, :k, 'image/jpeg', 100, 'ready', :e)"),
        {"i": mid, "u": uid, "k": f"media/{mid}.jpg", "e": now + timedelta(days=1)},
    )
    s.execute(
        text("INSERT INTO identification_jobs (id, user_id, media_asset_id, status, created_at, started_at, completed_at) "
             "VALUES (:i, :u, :m, 'succeeded', :c, :st, :done)"),
        {"i": jid, "u": uid, "m": mid, "c": now - timedelta(seconds=9), "st": now - timedelta(seconds=8), "done": now - timedelta(seconds=2)},
    )
    created["jobs"].append(jid)
    for rank, sp in enumerate(cands, start=1):
        s.execute(
            text("INSERT INTO identification_candidates (id, job_id, species_id, rank, confidence_band) VALUES (:i, :j, :s, :r, 'high')"),
            {"i": uuid4(), "j": jid, "s": sp, "r": rank},
        )
    if by:
        s.execute(
            text("INSERT INTO observations (id, user_id, media_asset_id, species_id, identified_by, observed_at, idempotency_key) "
                 "VALUES (:i, :u, :m, :s, :b, :o, :k)"),
            {"i": uuid4(), "u": uid, "m": mid, "s": chosen, "b": by, "o": now, "k": f"k-{uuid4().hex}"},
        )
    return str(jid)


def test_admin_identifications_outcomes_and_timing(admin):
    client, auth, created = admin
    with SessionLocal.begin() as s:
        a, b, c = (_species(s, created, n) for n in ("환도상어", "청상아리", "만타"))
        correct = _job(s, created, [a, b], a, "ai_confirmed")
        other = _job(s, created, [a, b], b, "ai_confirmed")
        manual = _job(s, created, [a], c, "user_selected")
        unknown = _job(s, created, [a], None, "unidentified")
        undecided = _job(s, created, [b])

    r = client.post("/v1/events", headers=headers(), json={"events": [
        {"name": "discover_result", "props": {"job": correct, "outcome": "ai_top", "rank": 1, "wait_ms": 3200, "dwell_ms": 5400, "photos": 3}},
    ]})
    assert r.status_code == 204

    body = client.get("/v1/admin/identifications", headers=auth).json()
    by_id = {i["id"]: i for i in body["items"]}
    assert by_id[correct]["outcome"] == "correct"
    assert by_id[correct]["chosen_species"] == "환도상어"
    assert by_id[correct]["wait_ms"] == 3200 and by_id[correct]["dwell_ms"] == 5400
    assert by_id[correct]["photo_url"].startswith("https://photos.test/media/")
    assert [x["name"] for x in by_id[correct]["candidates"]] == ["환도상어", "청상아리"]
    assert by_id[correct]["duration_ms"] == 6000 and by_id[correct]["queue_ms"] == 1000
    assert by_id[other]["outcome"] == "other" and by_id[other]["chosen_species"] == "청상아리"
    assert by_id[manual]["outcome"] == "manual" and by_id[manual]["chosen_species"] == "만타"
    assert by_id[unknown]["outcome"] == "unidentified"
    assert by_id[undecided]["outcome"] == "undecided" and by_id[undecided]["wait_ms"] is None
    assert body["outcomes_30d"]["correct"] >= 1

    only_manual = client.get("/v1/admin/identifications?outcome=manual", headers=auth).json()
    assert [i["id"] for i in only_manual["items"]] == [manual]


def test_admin_counts_second_organism_top_pick_as_correct(admin):
    client, auth, created = admin
    with SessionLocal.begin() as s:
        a, b = (_species(s, created, n) for n in ("쏠배감펭", "나비고기"))
        job = _job(s, created, [], b, "ai_confirmed")
        for position, sp in ((1, a), (2, b)):
            did = uuid4()
            s.execute(
                text("INSERT INTO identification_detections (id, job_id, position, group_label, count) VALUES (:i, :j, :p, :g, 1)"),
                {"i": did, "j": job, "p": position, "g": f"g{position}"},
            )
            s.execute(
                text("INSERT INTO identification_candidates (id, job_id, detection_id, species_id, rank, confidence_band) "
                     "VALUES (:i, :j, :d, :s, 1, 'high')"),
                {"i": uuid4(), "j": job, "d": did, "s": sp},
            )
    item = {i["id"]: i for i in client.get("/v1/admin/identifications", headers=auth).json()["items"]}[job]
    assert item["outcome"] == "correct"
    assert [(c["organism"], c["name"]) for c in item["candidates"]] == [(1, "쏠배감펭"), (2, "나비고기")]
    assert [o["position"] for o in item["organisms"]] == [1, 2]

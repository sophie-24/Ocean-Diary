"""나의 바다 MVP: POST /v1/events, /v1/me/profile, admin `sea` stats, account-deletion cleanup."""

from datetime import datetime, timedelta, timezone

import pytest
from sqlalchemy import delete, select

import app.account as account
from app.database import SessionLocal
from app.models import AppEvent, UserProfile, UserReport
from app.settings import settings
from .conftest import USERS, headers


@pytest.fixture()
def sea_client(client):
    def wipe():
        with SessionLocal.begin() as s:
            s.execute(delete(AppEvent))  # local test DB only: admin stats count every user's events
            for uid in USERS.values():
                s.execute(delete(UserProfile).where(UserProfile.user_id == uid))

    wipe()
    yield client
    wipe()


def _events(user):
    with SessionLocal() as s:
        return list(s.scalars(select(AppEvent).where(AppEvent.user_id == USERS[user]).order_by(AppEvent.id)))


def test_events_require_auth(sea_client):
    r = sea_client.post("/v1/events", json={"events": [{"name": "sea_view"}]})
    assert r.status_code == 401


def test_events_are_stored(sea_client):
    r = sea_client.post(
        "/v1/events",
        headers=headers(),
        json={"events": [
            {"name": "sea_view", "props": {"residents": 3, "visitors": 9}},
            {"name": "sea_creature_tap", "props": {"species_no": "072", "role": "visitor"}},
        ]},
    )
    assert r.status_code == 204
    rows = _events("user-a")
    assert [e.name for e in rows] == ["sea_view", "sea_creature_tap"]
    assert rows[1].props == {"species_no": "072", "role": "visitor"}
    assert _events("user-b") == []


@pytest.mark.parametrize(
    "body",
    [
        {"events": []},
        {"events": [{"name": "not_allowed"}]},
        {"events": [{"name": "sea_view"}] * 51},
        {"events": [{"name": "sea_view", "props": {f"k{i}": i for i in range(9)}}]},
        {"events": [{"name": "sea_view", "props": {"note": "x" * 41}}]},
        {"events": [{"name": "sea_view", "props": {"nested": {"a": 1}}}]},
        {"events": [{"name": "sea_view", "extra": 1}]},
    ],
)
def test_events_reject_bad_batches(sea_client, body):
    r = sea_client.post("/v1/events", headers=headers(), json=body)
    assert r.status_code == 422
    assert _events("user-a") == []


def test_client_time_is_clamped(sea_client):
    now = datetime.now(timezone.utc)
    ok = (now - timedelta(hours=2)).isoformat()
    too_old = (now - timedelta(days=3)).isoformat()
    future = (now + timedelta(hours=1)).isoformat()
    r = sea_client.post(
        "/v1/events",
        headers=headers(),
        json={"events": [{"name": "sea_view", "at": t} for t in (ok, too_old, future)]},
    )
    assert r.status_code == 204
    a, b, c = _events("user-a")
    assert abs((a.created_at - (now - timedelta(hours=2))).total_seconds()) < 5
    assert abs((b.created_at - now).total_seconds()) < 60
    assert abs((c.created_at - now).total_seconds()) < 60


def test_profile_roundtrip(sea_client):
    assert sea_client.get("/v1/me/profile", headers=headers()).json() == {"starter_species_no": None}
    r = sea_client.put("/v1/me/profile", headers=headers(), json={"starter_species_no": "072"})
    assert r.status_code == 200 and r.json() == {"starter_species_no": "072"}
    r = sea_client.put("/v1/me/profile", headers=headers(), json={"starter_species_no": "037"})
    assert r.json() == {"starter_species_no": "037"}
    assert sea_client.get("/v1/me/profile", headers=headers()).json() == {"starter_species_no": "037"}
    assert sea_client.get("/v1/me/profile", headers=headers("user-b")).json() == {"starter_species_no": None}


@pytest.mark.parametrize("bad", ["72", "abc", "0720", 72])
def test_profile_rejects_bad_species_no(sea_client, bad):
    r = sea_client.put("/v1/me/profile", headers=headers(), json={"starter_species_no": bad})
    assert r.status_code == 422


def test_admin_sea_stats(sea_client, monkeypatch):
    import dataclasses

    import app.admin as admin_mod

    monkeypatch.setattr(admin_mod, "settings", dataclasses.replace(settings, admin_secret="test-admin"))
    admin = {"Authorization": "Bearer test-admin"}

    empty = sea_client.get("/v1/admin/stats", headers=admin)
    assert empty.status_code == 200
    sea = empty.json()["sea"]
    assert sea is not None and sea["viewers_7d"] == 0 and sea["tap_rate_7d"] is None

    # user-a: sees the sea, taps a visitor, opens its site, turns scuba on. user-b: sees, sound off.
    sea_client.post("/v1/events", headers=headers(), json={"events": [
        {"name": "sea_view", "props": {"residents": 1, "visitors": 11}},
        {"name": "sea_creature_tap", "props": {"species_no": "072", "role": "visitor"}},
        {"name": "sea_visitor_site_click", "props": {"species_no": "072"}},
        {"name": "sea_sound_set", "props": {"track": "scuba"}},
        {"name": "sea_leave", "props": {"duration_ms": 40000}},
    ]})
    sea_client.post("/v1/events", headers=headers("user-b"), json={"events": [
        {"name": "sea_view", "props": {"residents": 0, "visitors": 12}},
        {"name": "sea_sound_set", "props": {"track": "bubbles"}},
        {"name": "sea_sound_set", "props": {"track": "off"}},
        {"name": "sea_leave", "props": {"duration_ms": 20000}},
    ]})
    sea_client.put("/v1/me/profile", headers=headers(), json={"starter_species_no": "072"})
    sea_client.put("/v1/me/profile", headers=headers("user-b"), json={"starter_species_no": "072"})

    sea = sea_client.get("/v1/admin/stats", headers=admin).json()["sea"]
    assert sea["viewers_7d"] == 2
    assert sea["tap_rate_7d"] == 50.0
    assert sea["visitor_tap_rate_7d"] == 50.0
    assert sea["resident_tap_rate_7d"] == 0.0
    assert sea["sound_on_rate_7d"] == 50.0  # user-b's latest choice is off
    assert sea["sound_tracks_7d"] == {"scuba": 50.0, "bubbles": 0.0}
    assert sea["median_dwell_sec_7d"] == 30.0
    assert sea["visitor_site_ctr_7d"] == 100.0
    starters = {i["species_no"]: i for i in sea["starter_split"]}
    assert starters["072"]["users"] >= 2
    assert len(sea["daily_14d"]) == 14
    assert sea["daily_14d"][-1]["viewers"] == 2


def test_account_deletion_removes_events_and_profile(sea_client, monkeypatch):
    sea_client.post("/v1/events", headers=headers(), json={"events": [{"name": "sea_view"}]})
    sea_client.put("/v1/me/profile", headers=headers(), json={"starter_species_no": "017"})
    sea_client.post("/v1/events", headers=headers("user-b"), json={"events": [{"name": "sea_view"}]})
    monkeypatch.setattr(account, "_delete_supabase_user", lambda _uid: None)
    with SessionLocal() as s:
        account.finish_account_deletion(s, USERS["user-a"])
    assert _events("user-a") == []
    with SessionLocal() as s:
        assert s.get(UserProfile, USERS["user-a"]) is None
    assert len(_events("user-b")) == 1


def test_reports_create_and_list(sea_client):
    with SessionLocal.begin() as s:
        s.execute(delete(UserReport).where(UserReport.user_id.in_(list(USERS.values()))))
    r = sea_client.post("/v1/reports", headers=headers(), json={"type": "species", "sci_name": "Mola mola"})
    assert r.status_code == 201, r.text
    assert r.json()["status"] == "pending"
    mine = sea_client.get("/v1/reports", headers=headers()).json()
    assert [x["sci_name"] for x in mine] == ["Mola mola"]
    assert sea_client.get("/v1/reports", headers=headers("user-b")).json() == []
    assert sea_client.post("/v1/reports", json={"type": "species", "sci_name": "x y"}).status_code == 401
    with SessionLocal.begin() as s:
        s.execute(delete(UserReport).where(UserReport.user_id.in_(list(USERS.values()))))

"""Scheduler API against the synthetic CI fixture. Skips unless that fixture is loaded."""
import os

import pytest

from scheduler import model

fastapi = pytest.importorskip("fastapi")
from fastapi.testclient import TestClient   # noqa: E402

KEY = "ci-scheduler-key"
pytestmark = pytest.mark.needs_db


@pytest.fixture(scope="module")
def client():
    try:
        url = model.database_url()
    except SystemExit:
        pytest.skip("DATABASE_URL not set")
    import psycopg
    with psycopg.connect(url) as conn, conn.cursor() as cur:
        row = cur.execute(
            "select run_id from course_scheduling.schedule_runs where term_id = 'TESTCI' and created_by = 'fixture' order by run_id"
        ).fetchone()
        if not row:
            pytest.skip("CI fixture is not loaded")
        start = row[0]
    os.environ["SCHEDULER_API_KEY"] = KEY
    from service.app import app
    yield TestClient(app), start
    with psycopg.connect(url) as conn, conn.cursor() as cur:
        cur.execute(
            "delete from course_scheduling.schedule_runs where term_id = 'TESTCI' and created_by like 'test%%'"
        )
        conn.commit()


H = {"X-Scheduler-Key": KEY}


def test_health_is_open_and_the_rest_needs_the_key(client):
    api, _ = client
    assert api.get("/health").json()["ok"] is True
    assert api.get("/runs").status_code == 401
    assert api.get("/runs", headers={"X-Scheduler-Key": "wrong"}).status_code == 401
    assert api.get("/runs", headers=H).status_code == 200


def test_applying_a_room_move_saves_a_new_draft(client):
    api, run_id = client
    change = {
        "changes": [{"section_id": "HIS-2", "room_id": "L2", "keep": ["slot_id", "faculty_id"]}],
        "reason": "Room clash fixed",
        "by": "test",
    }
    tried = api.post(f"/runs/{run_id}/try", json=change, headers=H).json()
    assert tried["ok"] is True
    applied = api.post(f"/runs/{run_id}/apply", json=change, headers=H)
    assert applied.status_code == 200
    new_id = applied.json()["run_id"]
    assert new_id != run_id
    assert api.get("/runs", headers=H).json()[0]["run_id"] == new_id

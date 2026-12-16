"""The two devices share one account, but have independent snapshots and clocks."""

from datetime import datetime, timedelta, timezone


def test_offline_replay_preserves_millisecond_order(client, admin_headers):
    url = "/api/events"
    base = datetime.now(timezone.utc).replace(microsecond=100000) - timedelta(hours=3)

    def stamp(ms):
        return (base + timedelta(milliseconds=ms)).isoformat()

    def revision():
        response = client.get(url + "/revision", headers=admin_headers)
        assert response.status_code == 200, response.text
        assert "no-store" in response.headers["cache-control"]
        assert response.json()["server_time"]
        return response.json()["revision"]

    before = revision()
    data = dict(title="initial", client_id="device-a", is_undated=True,
                start_time=stamp(0), client_updated_at=stamp(1))
    first = client.post(url, json=data, headers=admin_headers).json()
    path = url + "/" + first["id"]
    assert datetime.fromisoformat(first["updated_at"]) == base + timedelta(milliseconds=1)
    created = revision()
    assert created != before

    def patch(ms, **fields):
        return client.patch(path, json=dict(client_updated_at=stamp(ms), **fields), headers=admin_headers).json()

    assert patch(3, title="new")["title"] == "new"
    newer = revision()
    assert newer != created
    assert patch(2, title="old")["title"] == "new"
    assert client.post(url, json=data, headers=admin_headers).json()["title"] == "new"
    assert not client.delete(path, params={"client_updated_at": stamp(2)}, headers=admin_headers).json()["hidden"]
    assert revision() == newer
    assert client.delete(path, params={"client_updated_at": stamp(4)}, headers=admin_headers).json()["hidden"]
    assert revision() != newer
    assert patch(3, hidden=False)["hidden"]
    assert not patch(5, hidden=False)["hidden"]
    assert patch(6, status="completed")["status"] == "completed"
    assert patch(7, status="pending")["status"] == "pending"
    items = client.get(url, params=dict(undated=True, include_hidden=True), headers=admin_headers).json()["items"]
    assert len(items) == 1
    assert datetime.fromisoformat(items[0]["updated_at"]) == base + timedelta(milliseconds=7)


def test_series_replay_checks_each_sibling(client, admin_headers):
    base = datetime.now(timezone.utc) - timedelta(hours=1)
    headers = admin_headers
    path = "/api/events"
    series = client.post(path, headers=headers, json={
        "title": "course", "start_time": base.isoformat(), "client_updated_at": base.isoformat(),
        "repeat_frequency": "day", "repeat_count": 2,
    }).json()["items"]
    later = (base + timedelta(seconds=3)).isoformat()
    earlier = (base + timedelta(seconds=1)).isoformat()
    first, second = [path + "/" + item["id"] for item in series]
    client.patch(second, headers=headers, json={"title": "new", "client_updated_at": later})
    client.patch(first, headers=headers, json={"title": "batch", "apply_scope": "all", "client_updated_at": earlier})
    assert client.get(first, headers=headers).json()["title"] == "batch"
    assert client.get(second, headers=headers).json()["title"] == "new"


def test_stale_session_cannot_commit_over_newer_write(client, admin_headers):
    from app.db import session_scope
    from app.models import Event
    from app.services.events import patch_event

    base = datetime.now(timezone.utc) - timedelta(minutes=2)
    event_id = client.post("/api/events", headers=admin_headers, json={
        "title": "original", "start_time": base.isoformat(), "client_updated_at": base.isoformat(),
    }).json()["id"]
    with session_scope() as first:
        snapshot = first.get(Event, event_id)
        with session_scope() as second:
            patch_event(second, event_id, title="latest", client_updated_at=base + timedelta(seconds=2))
        assert snapshot.title == "original"
        winner = patch_event(first, event_id, title="late arrival", client_updated_at=base + timedelta(seconds=1))
        assert winner.title == "latest"
    assert client.get("/api/events/" + event_id, headers=admin_headers).json()["title"] == "latest"

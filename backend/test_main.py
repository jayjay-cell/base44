"""Tests for the chat API's run handling, with a slow fake agent (no network)."""
import asyncio

import pytest
from fastapi.testclient import TestClient

import main
import projects


@pytest.fixture
def app_with_slow_agent(monkeypatch, tmp_path):
    async def slow_agent(p, content, mode):
        yield {"type": "text", "text": "Working on it"}
        await asyncio.sleep(60)
        yield {"type": "done"}

    monkeypatch.setattr(main, "run_agent", slow_agent)
    p = projects.Project("abcd1234", tmp_path, {"id": "abcd1234", "name": "t", "createdAt": 0, "updatedAt": 0,
                                                "webSearch": False, "history": [], "chat": [], "files": {}})
    monkeypatch.setattr(p, "save", lambda: None)
    monkeypatch.setitem(projects._cache, p.id, p)
    return p


def start_run(client):
    with client.stream("POST", "/api/chat", json={"projectId": "abcd1234", "message": "go"}) as r:
        assert next(r.iter_lines()).startswith("data: ")  # the first event arrived; now close the stream


def test_closing_the_stream_keeps_the_run_and_stop_ends_it(app_with_slow_agent):
    p = app_with_slow_agent
    with TestClient(main.app) as client:
        start_run(client)
        assert p.busy  # the page went away, the run didn't
        assert client.post("/api/chat", json={"projectId": "abcd1234", "message": "again"}).status_code == 409
        assert client.post("/api/projects/abcd1234/stop").json() == {"ok": True}
        assert not p.busy
    assert p.meta["chat"][-1]["parts"] == [{"kind": "text", "text": "Working on it"}, {"kind": "note", "text": "Stopped"}]


def test_shutdown_saves_a_run_in_progress_as_stopped(app_with_slow_agent):
    p = app_with_slow_agent
    with TestClient(main.app) as client:
        start_run(client)
    # Leaving the client shut the app down.
    assert not p.busy
    assert p.meta["chat"][-1]["parts"][-1] == {"kind": "note", "text": "Stopped"}

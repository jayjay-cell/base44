"""Tests for the agent loop, with a fake Claude client (no network, no API key)."""
import asyncio
from types import SimpleNamespace

import pytest

import agent


class Block(SimpleNamespace):
    def to_dict(self, mode="json"):
        return dict(self.__dict__)


class FakeStream:
    def __init__(self, message):
        self.message = message

    async def __aenter__(self):
        return self

    async def __aexit__(self, *exc):
        return False

    def __aiter__(self):
        async def events():
            for b in self.message.content:
                if b.type == "text":
                    yield SimpleNamespace(type="text", text=b.text)
        return events()

    async def get_final_message(self):
        return self.message


class FakeClient:
    """Replays scripted replies, one per model call, and records each request."""

    def __init__(self, replies):
        self.replies, self.requests = list(replies), []
        self.messages = SimpleNamespace(stream=self.stream)

    def stream(self, **params):
        self.requests.append(params)
        reply = self.replies.pop(0) if len(self.replies) > 1 else self.replies[0]
        usage = SimpleNamespace(input_tokens=1, cache_read_input_tokens=0, cache_creation_input_tokens=0, output_tokens=1)
        return FakeStream(SimpleNamespace(content=reply, stop_reason="tool_use" if any(b.type == "tool_use" for b in reply) else "end_turn", usage=usage))


def tool_call(name, **args):
    return Block(type="tool_use", id=f"call_{name}", name=name, input=args)


def project(tmp_path, history=()):
    (tmp_path / "src").mkdir(exist_ok=True)
    return SimpleNamespace(dir=tmp_path, meta={"history": list(history), "webSearch": False})


async def collect(p, mode, client):
    return [e async for e in agent.run_agent(p, [{"type": "text", "text": "hi"}], mode, client=client)]


def test_finished_turn_is_saved_and_cached(tmp_path):
    p = project(tmp_path)
    client = FakeClient([[tool_call("write_file", path="src/A.tsx", content="a")], [Block(type="text", text="Done.")]])
    events = asyncio.run(collect(p, "build", client))
    assert [e["type"] for e in events] == ["tool", "text", "done"]
    assert (tmp_path / "src/A.tsx").read_text() == "a"
    assert len(p.meta["history"]) == 4  # user, assistant (tool call), user (result), assistant (text)
    assert all(r["cache_control"] == {"type": "ephemeral"} for r in client.requests)


def test_step_limit_stops_and_keeps_history(tmp_path):
    p = project(tmp_path, history=[{"role": "user", "content": "earlier"}])
    client = FakeClient([[tool_call("list_files")]])  # never stops calling tools
    events = asyncio.run(collect(p, "build", client))
    assert len(client.requests) == agent.MAX_STEPS
    assert events[-1]["type"] == "error" and "Stopped after" in events[-1]["message"]
    assert p.meta["history"] == [{"role": "user", "content": "earlier"}]  # unfinished turn not saved


def test_discuss_mode_blocks_writes_but_keeps_tools(tmp_path):
    p = project(tmp_path)
    client = FakeClient([[tool_call("write_file", path="src/A.tsx", content="a")], [Block(type="text", text="Plan.")]])
    events = asyncio.run(collect(p, "discuss", client))
    assert events[0]["error"].startswith("Discuss mode is on")
    assert not (tmp_path / "src/A.tsx").exists()
    # Same tool list as Build mode: changing it would invalidate the saved conversation.
    assert [t["name"] for t in client.requests[0]["tools"]] == ["list_files", "read_file", "write_file", "edit_file"]
    assert agent.DISCUSS_NOTE in str(p.meta["history"][0])  # the note rides along with the user's message


def test_cancel_saves_nothing(tmp_path):
    p = project(tmp_path)

    class SlowClient(FakeClient):
        def stream(self, **params):
            raise asyncio.CancelledError  # what the Stop button does mid-request

    with pytest.raises(asyncio.CancelledError):
        asyncio.run(collect(p, "build", SlowClient([[]])))
    assert p.meta["history"] == []

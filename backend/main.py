"""Forge's API server. The Next.js UI proxies every /api/* request here.

  GET    /api/projects                   all apps, most recently updated first
  POST   /api/projects {name, webSearch} create an app from the template
  GET    /api/projects/{id}              the app, its chat, and its (started) preview port
  PATCH  /api/projects/{id} {name}       rename
  DELETE /api/projects/{id}              stop its preview server and delete its files
  GET    /api/projects/{id}/files        file list for the Code tab (?path=... for one file)
  GET    /api/projects/{id}/assets/{f}   an image attached in the chat
  POST   /api/projects/{id}/stop         stop the agent run in progress
  POST   /api/chat                       run the agent; stream its events as Server-Sent Events

Run it with `npm run dev` (which starts this and the UI together).
"""
import asyncio
import base64
import binascii
import json
import logging
from contextlib import asynccontextmanager
from typing import Annotated, Literal

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, JSONResponse, StreamingResponse
from pydantic import AfterValidator, BaseModel, Field, StringConstraints

import projects
from agent import delete_files, run_agent, upload_image
from tools import ToolError, list_files, run_tool

logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s: %(message)s")
log = logging.getLogger("forge")

KEEPALIVE_SECONDS = 15  # the UI's proxy drops a stream after 30 s of silence


@asynccontextmanager
async def lifespan(app: FastAPI):
    yield
    # Shutting down: end runs in progress (each saves its turn as "Stopped"), then the preview servers.
    runs = [p.task for p in projects.running()]
    for task in runs:
        task.cancel()
    if runs:
        await asyncio.wait(runs, timeout=10)
    projects.stop_all_servers()


app = FastAPI(lifespan=lifespan)


def error(status: int, message: str) -> JSONResponse:
    return JSONResponse({"error": message}, status_code=status)


@app.exception_handler(RequestValidationError)
async def bad_request(_: Request, exc: RequestValidationError):
    first = exc.errors()[0]
    where = ".".join(str(x) for x in first["loc"] if x != "body")
    return error(400, f"Invalid request: {where} {first['msg']}".strip())


@app.exception_handler(Exception)
async def unexpected(_: Request, exc: Exception):
    log.exception("unhandled error")  # details stay in the server log
    return error(500, "Something went wrong. See the server log.")


class AppNotFound(Exception):
    pass


def find(id: str) -> projects.Project:
    p = projects.get_project(id)
    if not p:
        raise AppNotFound(id)
    return p


@app.exception_handler(AppNotFound)
async def not_found(_: Request, exc: AppNotFound):
    return error(404, "App not found")


# ---- Apps ----

# App names: trimmed, non-empty, and cut to 60 characters (like the UI's names from prompts).
Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1), AfterValidator(lambda s: s[:60])]


class NewApp(BaseModel):
    name: Name = "Untitled app"
    webSearch: bool = False


class Rename(BaseModel):
    name: Name


@app.get("/api/projects")
def list_apps():
    return projects.list_projects()


@app.post("/api/projects")
def create_app(body: NewApp):
    return projects.create_project(body.name, body.webSearch).summary()


@app.get("/api/projects/{id}")
async def open_app(id: str):
    p = find(id)
    port = await projects.start_server(p)
    # While the agent works, include the turn in progress, so a refreshed page can follow it.
    return {**p.summary(), "chat": p.meta["chat"] + p.live, "port": port, "busy": p.busy}


@app.patch("/api/projects/{id}")
def rename_app(id: str, body: Rename):
    p = find(id)
    p.meta["name"] = body.name
    p.save()
    return p.summary()


@app.delete("/api/projects/{id}")
async def delete_app(id: str):
    p = find(id)
    if p.busy:
        return error(409, "The agent is still working on this app")
    file_ids = await projects.delete_project(p)
    await delete_files(file_ids)
    return {"ok": True}


@app.get("/api/projects/{id}/files")
def app_files(id: str, path: str | None = None):
    # Read-only, and it reuses the agent's tools, so the same path checks apply.
    p = find(id)
    if path is None:
        return list_files(p.dir.resolve())
    try:
        return {"path": path, "content": run_tool(p.dir, "read_file", {"path": path})}
    except ToolError as e:
        return error(400, str(e))


@app.get("/api/projects/{id}/assets/{name}")
def app_asset(id: str, name: str):
    """An image attached in the app's chat."""
    p = find(id)
    if not projects.ASSET_PATTERN.match(name) or not (p.assets / name).is_file():
        return error(404, "Not found")
    return FileResponse(p.assets / name, headers={"Cache-Control": "public, max-age=31536000, immutable"})


# ---- Chat ----

class Image(BaseModel):
    mediaType: Literal["image/png", "image/jpeg", "image/gif", "image/webp"]
    data: str = Field(max_length=7_000_000)  # base64, about 5 MB of image

    def decoded(self) -> bytes:
        try:
            return base64.b64decode(self.data, validate=True)
        except binascii.Error:
            raise ValueError("an image is not valid base64")


class ChatRequest(BaseModel):
    projectId: str
    message: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1)]
    mode: Literal["build", "discuss"] = "build"
    images: list[Image] = Field(default=[], max_length=4)


def apply_event(parts: list[dict], e: dict) -> None:
    """Fold one agent event into the saved reply. Mirrors applyEvent() in lib/chat.ts,
    so what the browser shows live is exactly what gets saved."""
    if e["type"] == "text":
        if parts and parts[-1]["kind"] == "text":
            parts[-1]["text"] += e["text"]  # continue the current paragraph
        else:
            parts.append({"kind": "text", "text": e["text"]})
    elif e["type"] == "tool":
        parts.append({"kind": "tool", **{k: v for k, v in e.items() if k != "type"}})
    elif e["type"] == "error":
        parts.append({"kind": "error", "message": e["message"]})
    elif e["type"] == "stopped":
        parts.append({"kind": "note", "text": "Stopped"})


async def image_block(p: projects.Project, media_type: str, data: bytes) -> tuple[str, dict]:
    """Save an attached image and upload it once. Returns its URL (for the chat) and
    the content block that refers to it (for Claude)."""
    name = p.save_image(media_type, data)
    if name not in p.meta["files"]:
        p.meta["files"][name] = await upload_image(name, data, media_type)
    return f"/api/projects/{p.id}/assets/{name}", {"type": "image", "source": {"type": "file", "file_id": p.meta["files"][name]}}


async def run_turn(p: projects.Project, req: ChatRequest, images: list[bytes], events: asyncio.Queue) -> None:
    """Run the agent for one message, put its events on the queue, and save the chat.

    It runs as its own task, independent of the request that started it: the response
    only relays its events (with keep-alives while the agent is quiet), and closing the
    page doesn't stop it. Cancelling the task (the Stop button) cancels the request to Claude.
    """
    user_msg = {"role": "user", "text": req.message, "mode": req.mode, "images": []}
    reply = {"role": "assistant", "parts": []}
    p.live = [user_msg, reply]

    def emit(e: dict) -> None:
        apply_event(reply["parts"], e)
        events.put_nowait(e)

    try:
        # Claude gets the images first, then the text.
        content = []
        for image, data in zip(req.images, images):
            url, block = await image_block(p, image.mediaType, data)
            user_msg["images"].append(url)
            content.append(block)
        content.append({"type": "text", "text": req.message})
        async for e in run_agent(p, content, req.mode):
            emit(e)
    except asyncio.CancelledError:
        emit({"type": "stopped"})
        # Not re-raised: the turn ends normally, as "Stopped", and is saved below.
    except Exception as err:
        # API errors (bad key, rate limit, network) end up here. Log the details,
        # show the user a short message.
        log.exception("agent failed")
        status = getattr(err, "status_code", None)
        emit({"type": "error", "message": f"Claude API error ({status}). See the server log." if status
              else "Something went wrong. See the server log."})
    finally:
        p.meta["chat"] += p.live
        p.live = []
        p.save()
        events.put_nowait(None)  # end of stream


@app.post("/api/chat")
async def chat(req: ChatRequest):
    p = find(req.projectId)
    if p.busy:
        return error(409, "Still working on the last message")
    try:
        images = [i.decoded() for i in req.images]
    except ValueError as e:
        return error(400, str(e))
    events: asyncio.Queue = asyncio.Queue()
    p.task = asyncio.create_task(run_turn(p, req, images, events))

    async def sse():
        while True:
            try:
                e = await asyncio.wait_for(events.get(), KEEPALIVE_SECONDS)
            except TimeoutError:
                yield ": keep-alive\n\n"  # an SSE comment: the browser ignores it
                continue
            if e is None:
                return
            yield f"data: {json.dumps(e, ensure_ascii=False)}\n\n"

    return StreamingResponse(sse(), media_type="text/event-stream", headers={"Cache-Control": "no-cache"})


@app.post("/api/projects/{id}/stop")
async def stop(id: str):
    """The Stop button. The run ends as "Stopped" and its stream closes normally."""
    p = find(id)
    if p.busy:
        p.task.cancel()
        await asyncio.wait([p.task], timeout=10)
    return {"ok": True}

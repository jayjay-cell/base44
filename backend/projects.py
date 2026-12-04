"""Projects ("apps"). Each one is:

  projects/<id>/        a copy of template/ that the agent edits, served by its own Vite server
  projects/<id>.json    its metadata + chat, so apps survive a refresh or a restart
  projects/<id>.assets/ images attached in its chat

The JSON and the images live outside the app folder so the agent's tools can never touch them.
"""
import asyncio
import hashlib
import json
import logging
import os
import re
import secrets
import shutil
import socket
import subprocess
import time
from dataclasses import dataclass, field
from pathlib import Path

import httpx

import children
from config import PROJECTS_DIR, TEMPLATE_DIR

log = logging.getLogger("forge.projects")

ID_PATTERN = re.compile(r"^[a-f0-9]{8}$")  # ids come from URLs: check them before using them in paths
ASSET_PATTERN = re.compile(r"^[a-f0-9]{32}\.(png|jpeg|gif|webp)$")
SHARED_MODULES = TEMPLATE_DIR / "node_modules"


@dataclass
class Project:
    id: str
    dir: Path
    # Saved as projects/<id>.json:
    #   id, name, createdAt, updatedAt (ms timestamps), webSearch (fixed for the app's lifetime),
    #   history (the conversation as Claude sees it, replayed every turn),
    #   chat (the conversation as the UI shows it),
    #   files (attached image -> its Anthropic Files API id, so each image is uploaded once)
    meta: dict
    task: asyncio.Task | None = None  # the agent run in progress, if any
    live: list = field(default_factory=list)  # the in-progress turn's messages, until it's saved to chat
    vite: subprocess.Popen | None = None
    port: int | None = None
    lock: asyncio.Lock = field(default_factory=asyncio.Lock)  # one server start at a time

    @property
    def busy(self) -> bool:
        """True while the agent works, so two runs never edit at once."""
        return self.task is not None and not self.task.done()

    @property
    def assets(self) -> Path:
        return PROJECTS_DIR / f"{self.id}.assets"

    def summary(self) -> dict:
        return {k: self.meta[k] for k in ("id", "name", "createdAt", "updatedAt", "webSearch")}

    def save(self) -> None:
        self.meta["updatedAt"] = now_ms()
        meta_file = PROJECTS_DIR / f"{self.id}.json"
        tmp = meta_file.with_suffix(".tmp")
        # Write a temp file, then swap it in, so a crash mid-write can't corrupt the chat.
        tmp.write_text(json.dumps(self.meta, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
        os.replace(tmp, meta_file)

    def save_image(self, media_type: str, data: bytes) -> str:
        """Store an attached image once, named by its content. Returns its file name."""
        name = f"{hashlib.sha256(data).hexdigest()[:32]}.{media_type.split('/')[1]}"
        self.assets.mkdir(exist_ok=True)
        if not (self.assets / name).exists():
            (self.assets / name).write_bytes(data)
        return name


_cache: dict[str, Project] = {}


def now_ms() -> int:
    return int(time.time() * 1000)


def get_project(id: str) -> Project | None:
    if not ID_PATTERN.match(id):
        return None
    if id in _cache:
        return _cache[id]
    folder = PROJECTS_DIR / id
    if not folder.is_dir():
        return None
    meta_file = PROJECTS_DIR / f"{id}.json"
    if meta_file.exists():
        meta = json.loads(meta_file.read_text(encoding="utf-8"))
    else:  # an app folder made by an older version, without metadata: start a fresh record
        st = folder.stat()
        created = getattr(st, "st_birthtime", st.st_ctime)
        meta = {"id": id, "name": "Untitled app", "createdAt": int(created * 1000), "updatedAt": int(st.st_mtime * 1000),
                "webSearch": False, "history": [], "chat": []}
    meta.setdefault("files", {})
    _cache[id] = Project(id, folder, meta)
    return _cache[id]


def list_projects() -> list[dict]:
    if not PROJECTS_DIR.is_dir():
        return []
    projects = [get_project(d.name) for d in PROJECTS_DIR.iterdir() if d.is_dir()]
    return sorted((p.summary() for p in projects if p), key=lambda s: s["updatedAt"], reverse=True)


def create_project(name: str, web_search: bool) -> Project:
    if not SHARED_MODULES.is_dir():
        raise RuntimeError("template/node_modules is missing: run `npm run setup` first")
    id = secrets.token_hex(4)
    folder = PROJECTS_DIR / id
    # Copy only the template's source (a few KB). Dependencies are shared: the app's
    # node_modules is a link to template/node_modules, so a new app takes no
    # install and no copy of ~90 MB of packages.
    shutil.copytree(TEMPLATE_DIR, folder, ignore=shutil.ignore_patterns("node_modules", ".vite", "dist"))
    _link_dir(folder / "node_modules", SHARED_MODULES)
    meta = {"id": id, "name": name, "createdAt": now_ms(), "updatedAt": now_ms(), "webSearch": web_search,
            "history": [], "chat": [], "files": {}}
    project = _cache[id] = Project(id, folder, meta)
    project.save()
    return project


def _link_dir(link: Path, target: Path) -> None:
    if os.name == "nt":
        # A directory junction: Windows' symlink that needs no admin rights or Developer Mode.
        import _winapi
        _winapi.CreateJunction(str(target), str(link))
    else:
        link.symlink_to(target, target_is_directory=True)


def _is_link(path: Path) -> bool:
    return path.is_symlink() or path.is_junction()


def _unlink_dir(link: Path) -> None:
    """Remove a directory link without touching what it points to."""
    if os.name == "nt":
        os.rmdir(link)  # removes a junction without following it
    else:
        link.unlink()


def _rmtree(path: Path) -> None:
    for attempt in range(5):  # files can stay locked for a moment after a process exits
        try:
            shutil.rmtree(path)
            return
        except FileNotFoundError:
            return
        except OSError:
            if attempt == 4:
                raise
            time.sleep(0.3)


def _use_shared_packages(p: Project) -> None:
    """Apps made before packages were shared carry their own ~90 MB copy of
    template/node_modules. Swap it for a link to the shared one, if the app
    uses exactly the template's packages (the agent can't change them)."""
    modules = p.dir / "node_modules"
    if _is_link(modules) or not SHARED_MODULES.is_dir():
        return
    old = p.dir / ".node_modules-old"
    if old.exists():  # a previous swap was interrupted before the old copy was deleted
        _rmtree(old)
    if not modules.is_dir() or (p.dir / "package.json").read_bytes() != (TEMPLATE_DIR / "package.json").read_bytes():
        return
    # Keep Vite's cache in the app's folder rather than in the shared packages.
    config = p.dir / "vite.config.ts"
    if "cacheDir" not in config.read_text(encoding="utf-8"):
        shutil.copyfile(TEMPLATE_DIR / "vite.config.ts", config)
    for attempt in range(10):  # rename is instant, so the app is never left without packages
        try:
            modules.rename(old)
            break
        except PermissionError:  # Windows: a file inside is briefly held open (a process exiting, antivirus)
            if attempt == 9:
                raise  # keep the app's own copy; this runs again next time the app is opened
            time.sleep(0.5)
    _link_dir(modules, SHARED_MODULES)
    _rmtree(old)
    log.info("app %s now uses the shared packages", p.id)


async def delete_project(p: Project) -> list[str]:
    """Delete the app's files. Returns the Files API ids of its images, for the caller to delete."""
    await asyncio.to_thread(stop_server, p)  # Windows won't delete files a running process holds open
    modules = p.dir / "node_modules"
    if _is_link(modules):
        _unlink_dir(modules)  # first, so deleting the app can never touch the shared packages
    await asyncio.to_thread(_rmtree, p.dir)
    await asyncio.to_thread(_rmtree, p.assets)
    (PROJECTS_DIR / f"{p.id}.json").unlink(missing_ok=True)
    _cache.pop(p.id, None)
    return list(p.meta["files"].values())


# ---- Live preview: one Vite dev server per open app ----

async def start_server(p: Project) -> int:
    """Start the app's Vite dev server if it isn't running yet; returns its port.

    Servers start lazily, when an app is opened, so idle apps cost nothing. The lock
    makes two tabs opening the same app share one server instead of starting two.
    """
    async with p.lock:
        if p.vite and p.vite.poll() is None and p.port:
            return p.port
        try:
            await asyncio.to_thread(_use_shared_packages, p)
        except OSError:
            log.exception("could not switch app %s to the shared packages; keeping its own", p.id)
        port = _free_port()
        node = shutil.which("node")
        if not node:
            raise RuntimeError("node is not on PATH")
        # This is `npx vite --port <port>`, but calling Vite's script with Node directly
        # avoids needing a shell on Windows and makes the process easy to stop.
        vite_js = p.dir / "node_modules" / "vite" / "bin" / "vite.js"
        p.vite = children.spawn([node, str(vite_js), "--port", str(port), "--strictPort"], cwd=p.dir)
        try:
            await _wait_for_server(p.vite, port)
        except Exception:
            stop_server(p)
            raise
        p.port = port
        return port


def stop_server(p: Project) -> None:
    if p.vite and p.vite.poll() is None:
        p.vite.terminate()
        try:
            p.vite.wait(timeout=3)
        except subprocess.TimeoutExpired:
            p.vite.kill()
    p.vite = p.port = None


def running() -> list[Project]:
    """Apps with an agent run in progress."""
    return [p for p in _cache.values() if p.busy]


def stop_all_servers() -> None:
    for p in _cache.values():
        stop_server(p)


def _free_port() -> int:
    """Ask the OS for a free port by binding to port 0, then release it."""
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


async def _wait_for_server(proc: subprocess.Popen, port: int, timeout: float = 30) -> None:
    """Poll until Vite answers, so the iframe doesn't load a "connection refused" page."""
    deadline = time.monotonic() + timeout
    async with httpx.AsyncClient(timeout=2) as http:
        while time.monotonic() < deadline:
            if proc.poll() is not None:
                raise RuntimeError(f"Vite exited with code {proc.returncode}")
            try:
                await http.get(f"http://localhost:{port}/")
                return
            except httpx.HTTPError:
                await asyncio.sleep(0.3)
    raise RuntimeError(f"Vite did not start on port {port}")

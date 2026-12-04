// Projects ("apps"). Each one is:
//   projects/<id>/       a copy of template/ that the agent edits, served by its own Vite server
//   projects/<id>.json   its metadata + chat, so apps survive a refresh or a restart
// The JSON lives outside the app folder so the agent's tools can never read or edit it.
import { spawn, type ChildProcess } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import type Anthropic from "@anthropic-ai/sdk";
import type { ChatMessage } from "./chat";

const TEMPLATE_DIR = path.join(process.cwd(), "template");
const PROJECTS_DIR = path.join(process.cwd(), "projects");

export type ProjectMeta = {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  webSearch: boolean; // may the agent search the web? Fixed for the app's lifetime
  history: Anthropic.MessageParam[]; // the conversation as Claude sees it, replayed every turn
  chat: ChatMessage[]; // the conversation as the UI shows it
};
export type ProjectSummary = Pick<ProjectMeta, "id" | "name" | "createdAt" | "updatedAt" | "webSearch">;

export type Project = {
  id: string;
  dir: string;
  meta: ProjectMeta;
  busy: boolean; // true while the agent works, so two runs never edit at once
  vite?: ChildProcess;
  ready?: Promise<number>; // resolves to the dev server's port once it answers
};

// Next.js dev mode reloads modules when you edit code, which would wipe a plain
// module-level Map. Hanging it off globalThis keeps it alive across reloads.
const g = globalThis as unknown as { projects?: Map<string, Project> };
if (!g.projects) {
  g.projects = new Map();
  // Don't leave orphaned Vite servers running when the builder stops.
  process.once("exit", () => g.projects!.forEach((p) => p.vite?.kill()));
}
const cache = g.projects;

const metaFile = (id: string) => path.join(PROJECTS_DIR, `${id}.json`);
// Ids come from URLs, so check the format before using one in a file path.
const isValidId = (id: string) => /^[a-f0-9]{8}$/.test(id);

export function saveProject(p: Project) {
  p.meta.updatedAt = Date.now();
  fs.writeFileSync(metaFile(p.id), JSON.stringify(p.meta));
}

export function getProject(id: string): Project | undefined {
  if (!isValidId(id)) return;
  const cached = cache.get(id);
  if (cached) return cached;
  const dir = path.join(PROJECTS_DIR, id);
  if (!fs.existsSync(dir)) return;
  // An app folder without metadata (made by an older version) gets a fresh, empty record.
  const meta: ProjectMeta = fs.existsSync(metaFile(id))
    ? JSON.parse(fs.readFileSync(metaFile(id), "utf8"))
    : { id, name: "Untitled app", createdAt: fs.statSync(dir).birthtimeMs, updatedAt: fs.statSync(dir).mtimeMs, webSearch: false, history: [], chat: [] };
  const project: Project = { id, dir, meta, busy: false };
  cache.set(id, project);
  return project;
}

export function summary({ meta }: Project): ProjectSummary {
  return { id: meta.id, name: meta.name, createdAt: meta.createdAt, updatedAt: meta.updatedAt, webSearch: meta.webSearch };
}

export function listProjects(): ProjectSummary[] {
  if (!fs.existsSync(PROJECTS_DIR)) return [];
  return fs
    .readdirSync(PROJECTS_DIR, { withFileTypes: true })
    .filter((e) => e.isDirectory())
    .map((e) => getProject(e.name))
    .filter((p): p is Project => !!p)
    .map(summary)
    .sort((a, b) => b.updatedAt - a.updatedAt);
}

export function createProject(name: string, webSearch: boolean): Project {
  const id = crypto.randomUUID().slice(0, 8);
  // Copy the whole template, node_modules included, so there's no npm install per app.
  fs.cpSync(TEMPLATE_DIR, path.join(PROJECTS_DIR, id), { recursive: true });
  const now = Date.now();
  const meta: ProjectMeta = { id, name, createdAt: now, updatedAt: now, webSearch, history: [], chat: [] };
  fs.writeFileSync(metaFile(id), JSON.stringify(meta));
  return getProject(id)!;
}

export async function deleteProject(p: Project) {
  if (p.vite && p.vite.exitCode === null) {
    // Wait for Vite to exit first: Windows won't delete files a process still has open.
    await new Promise((resolve) => {
      p.vite!.once("exit", resolve);
      p.vite!.kill();
      setTimeout(resolve, 3000);
    });
  }
  fs.rmSync(p.dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  fs.rmSync(metaFile(p.id), { force: true });
  cache.delete(p.id);
}

// Ask the OS for a free port by listening on port 0, then release it.
function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.on("error", reject);
    srv.listen(0, () => {
      const { port } = srv.address() as net.AddressInfo;
      srv.close(() => resolve(port));
    });
  });
}

// Poll until Vite answers, so the iframe doesn't load a "connection refused" page.
async function waitForServer(port: number, timeoutMs = 30_000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      await fetch(`http://localhost:${port}`);
      return;
    } catch {
      await new Promise((r) => setTimeout(r, 300));
    }
  }
  throw new Error(`Vite did not start on port ${port}`);
}

// Start the app's Vite dev server if it isn't running yet; returns its port.
// Servers start lazily, when an app is opened, so idle apps cost nothing.
export function startServer(p: Project): Promise<number> {
  // Reuse a server that is starting or running (two tabs opening the same app share one).
  if (p.ready && (!p.vite || p.vite.exitCode === null)) return p.ready;
  p.ready = (async () => {
    const port = await freePort();
    // This is `npx vite --port <port>`, but calling Vite's script with Node directly
    // avoids needing a shell on Windows and makes the process easy to kill.
    const viteBin = path.join(p.dir, "node_modules", "vite", "bin", "vite.js");
    p.vite = spawn(process.execPath, [viteBin, "--port", String(port), "--strictPort"], { cwd: p.dir, stdio: "ignore" });
    await waitForServer(port);
    return port;
  })();
  p.ready.catch(() => (p.ready = undefined)); // let the next call retry after a failed start
  return p.ready;
}

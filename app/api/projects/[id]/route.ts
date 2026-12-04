// GET    /api/projects/:id          → the app, its chat, and its (started) dev server port
// PATCH  /api/projects/:id { name } → rename
// DELETE /api/projects/:id          → stop its server and delete its files
import { deleteProject, getProject, saveProject, startServer, summary } from "@/lib/projects";

type Ctx = { params: Promise<{ id: string }> };
const notFound = () => Response.json({ error: "App not found" }, { status: 404 });

export async function GET(_req: Request, { params }: Ctx) {
  const project = getProject((await params).id);
  if (!project) return notFound();
  try {
    const port = await startServer(project);
    return Response.json({ ...summary(project), chat: project.meta.chat, port, busy: project.busy });
  } catch (err) {
    console.error("[start server]", err);
    return Response.json({ error: "Could not start the app's dev server." }, { status: 500 });
  }
}

export async function PATCH(req: Request, { params }: Ctx) {
  const project = getProject((await params).id);
  if (!project) return notFound();
  const { name } = await req.json();
  if (typeof name !== "string" || !name.trim()) return Response.json({ error: "Name required" }, { status: 400 });
  project.meta.name = name.trim().slice(0, 60);
  saveProject(project);
  return Response.json(summary(project));
}

export async function DELETE(_req: Request, { params }: Ctx) {
  const project = getProject((await params).id);
  if (!project) return notFound();
  if (project.busy) return Response.json({ error: "The agent is still working on this app" }, { status: 409 });
  await deleteProject(project);
  return Response.json({ ok: true });
}

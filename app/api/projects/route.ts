// GET  /api/projects                     → all apps, most recently updated first
// POST /api/projects { name, webSearch } → copies the template into a new app
import { createProject, listProjects, summary } from "@/lib/projects";

export async function GET() {
  return Response.json(listProjects());
}

export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => ({}));
    const name = typeof body.name === "string" && body.name.trim() ? body.name.trim().slice(0, 60) : "Untitled app";
    return Response.json(summary(createProject(name, body.webSearch === true)));
  } catch (err) {
    console.error("[create project]", err);
    return Response.json({ error: "Could not create the app." }, { status: 500 });
  }
}

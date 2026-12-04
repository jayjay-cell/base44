// GET /api/projects/:id/files             → list of file paths (for the Code tab)
// GET /api/projects/:id/files?path=src/x  → one file's contents
// Read-only, and it reuses the agent's tools, so the same path checks apply.
import { getProject } from "@/lib/projects";
import { runTool, ToolError } from "@/lib/tools";

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const project = getProject((await params).id);
  if (!project) return Response.json({ error: "App not found" }, { status: 404 });
  const filePath = new URL(req.url).searchParams.get("path");
  try {
    if (!filePath) return Response.json(runTool(project.dir, "list_files", {}).split("\n").filter(Boolean));
    return Response.json({ path: filePath, content: runTool(project.dir, "read_file", { path: filePath }) });
  } catch (err) {
    const message = err instanceof ToolError ? err.message : "Could not read files";
    return Response.json({ error: message }, { status: 400 });
  }
}

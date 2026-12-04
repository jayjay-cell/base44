// POST /api/chat { projectId, message, mode, images } → runs the agent and streams its
// events back as Server-Sent Events: lines of the form `data: {...json...}\n\n`.
// When the turn ends (finished, failed or stopped) the chat is saved to disk.
import type Anthropic from "@anthropic-ai/sdk";
import { runAgent } from "@/lib/agent";
import { applyEvent, type AgentEvent, type Attachment, type ChatMessage, type Mode } from "@/lib/chat";
import { getProject, saveProject } from "@/lib/projects";

const IMAGE_TYPES = ["image/png", "image/jpeg", "image/gif", "image/webp"] as const;
const MAX_IMAGES = 4;
const MAX_IMAGE_BASE64 = 7_000_000; // about 5 MB of image data

export async function POST(req: Request) {
  const { projectId, message, mode = "build", images = [] } = await req.json();
  const project = getProject(projectId);
  if (!project) return Response.json({ error: "App not found" }, { status: 404 });
  if (typeof message !== "string" || !message.trim()) return Response.json({ error: "Empty message" }, { status: 400 });
  if (mode !== "build" && mode !== "discuss") return Response.json({ error: "Bad mode" }, { status: 400 });
  // Images come from the browser, so check them before sending them to Claude.
  const valid = (i: Attachment) =>
    IMAGE_TYPES.includes(i?.mediaType as (typeof IMAGE_TYPES)[number]) && typeof i.data === "string" && i.data.length < MAX_IMAGE_BASE64;
  if (!Array.isArray(images) || images.length > MAX_IMAGES || !images.every(valid))
    return Response.json({ error: `Up to ${MAX_IMAGES} PNG/JPEG/GIF/WebP images, 5 MB each` }, { status: 400 });
  if (project.busy) return Response.json({ error: "Still working on the last message" }, { status: 409 });
  project.busy = true;

  // The user's message for Claude: images first, then the text.
  const content: Anthropic.ContentBlockParam[] = [
    ...images.map((i: Attachment) => ({
      type: "image" as const,
      source: { type: "base64" as const, media_type: i.mediaType as (typeof IMAGE_TYPES)[number], data: i.data },
    })),
    { type: "text", text: message },
  ];
  // The same message for the chat UI.
  const userMsg: ChatMessage = { role: "user", text: message, mode: mode as Mode, images: images.map((i: Attachment) => `data:${i.mediaType};base64,${i.data}`) };
  const reply: ChatMessage & { role: "assistant" } = { role: "assistant", parts: [] };

  // Stop button: the browser aborts its request, which aborts the agent.
  const abort = new AbortController();
  req.signal.addEventListener("abort", () => abort.abort());

  const encoder = new TextEncoder();
  const body = new ReadableStream({
    async start(controller) {
      const send = (e: AgentEvent) => {
        reply.parts = applyEvent(reply.parts, e); // build the saved copy of the reply
        try {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(e)}\n\n`));
        } catch {} // the browser already disconnected (Stop): keep building the saved copy
      };
      try {
        for await (const event of runAgent(project, content, mode, abort.signal)) send(event);
      } catch (err) {
        if (abort.signal.aborted) send({ type: "stopped" });
        else {
          // API errors (bad key, rate limit, network) end up here. Log the details,
          // show the user a short message.
          console.error("[agent]", err);
          const status = (err as { status?: number }).status;
          send({ type: "error", message: status ? `Claude API error (${status}). See server logs.` : "Something went wrong. See server logs." });
        }
      } finally {
        project.meta.chat.push(userMsg, reply);
        saveProject(project);
        project.busy = false;
        try {
          controller.close();
        } catch {}
      }
    },
    cancel() {
      abort.abort();
    },
  });

  return new Response(body, { headers: { "Content-Type": "text/event-stream", "Cache-Control": "no-cache" } });
}

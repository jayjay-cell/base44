// Browser-side helpers.
import type { AgentEvent, Attachment, Mode } from "./chat";

// Join class names, skipping falsy ones: cn("a", busy && "b") → "a" or "a b".
export const cn = (...classes: (string | false | null | undefined)[]) => classes.filter(Boolean).join(" ");

export type AppSummary ={ id: string; name: string; createdAt: number; updatedAt: number; webSearch: boolean };
// A message waiting to be sent when the editor opens (set by the home page).
export type PendingMessage = { message: string; mode: Mode; images: Attachment[] };

// POST a chat message and call onEvent for each SSE event as it arrives. The stream ends
// when the run does, including after Stop (POST /api/projects/:id/stop), which ends it as "stopped".
export async function streamChat(
  body: { projectId: string; message: string; mode: Mode; images: Attachment[] },
  onEvent: (e: AgentEvent) => void,
) {
  const res = await fetch("/api/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok || !res.body) throw new Error((await res.json().catch(() => ({}))).error ?? res.statusText);

  // Events are separated by a blank line and each starts with "data: ".
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const chunks = buffer.split("\n\n");
    buffer = chunks.pop()!; // the last chunk may be incomplete; keep it for later
    // Lines starting with ":" are keep-alives from the server; skip them.
    for (const chunk of chunks) if (chunk.startsWith("data: ")) onEvent(JSON.parse(chunk.slice(6)));
  }
}

// Read an image file into the { mediaType, base64 } shape the API expects.
export function readImage(file: File): Promise<Attachment> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve({ mediaType: file.type, data: String(reader.result).split(",")[1] });
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

// "Build a landing page for a coffee shop" → "Landing page for a coffee shop"
export function nameFromPrompt(prompt: string) {
  const words = prompt
    .replace(/^(please\s+)?(build|create|make|design|generate)\s+(me\s+)?(a|an|the)?\s*/i, "")
    .split(/\s+/)
    .slice(0, 6)
    .join(" ")
    .replace(/[.,!?]+$/, "");
  return words ? words[0].toUpperCase() + words.slice(1) : "Untitled app";
}

export function timeAgo(ms: number) {
  const s = Math.round((Date.now() - ms) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}

// A stable hue (0–360) per app, used only as a faint tint so apps are tellable apart.
export function hueFor(id: string) {
  return parseInt(id.slice(0, 4), 16) % 360;
}

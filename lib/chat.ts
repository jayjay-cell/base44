// Chat types, and applyEvent(), which folds the agent's streamed events into a message.
// The Python server saves replies with apply_event() in backend/main.py, which does the
// same thing, so what you see live is exactly what gets saved. Keep the two in sync.

export type Mode = "build" | "discuss"; // discuss = talk and plan, no file changes

// What the agent streams to the browser, one SSE line per event.
export type AgentEvent =
  | { type: "text"; text: string } // a chunk of Claude's reply
  | { type: "tool"; name: string; target?: string; error?: string } // target = file path or search query
  | { type: "error"; message: string }
  | { type: "stopped" } // the user pressed Stop
  | { type: "done" };

export type Part =
  | { kind: "text"; text: string }
  | { kind: "tool"; name: string; target?: string; error?: string }
  | { kind: "error"; message: string }
  | { kind: "note"; text: string };

export type ChatMessage =
  | { role: "user"; text: string; images?: string[]; mode: Mode } // images as data: URLs
  | { role: "assistant"; parts: Part[] };

export type Attachment = { mediaType: string; data: string }; // base64 image, no data: prefix

export function applyEvent(parts: Part[], e: AgentEvent): Part[] {
  switch (e.type) {
    case "text": {
      const last = parts[parts.length - 1];
      // Append to the current text bubble, or start a new one after a tool step.
      return last?.kind === "text"
        ? [...parts.slice(0, -1), { kind: "text", text: last.text + e.text }]
        : [...parts, { kind: "text", text: e.text }];
    }
    case "tool":
      return [...parts, { kind: "tool", name: e.name, target: e.target, error: e.error }];
    case "error":
      return [...parts, { kind: "error", message: e.message }];
    case "stopped":
      return [...parts, { kind: "note", text: "Stopped" }];
    default:
      return parts;
  }
}

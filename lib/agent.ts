// The agent loop. One user message can take many model calls:
//   1. send the conversation + tool definitions to Claude
//   2. Claude answers with text and/or tool calls (e.g. "write_file src/App.tsx")
//   3. we run the tools and send their results back as the next message
//   4. repeat until Claude replies without calling any tool (or we hit MAX_STEPS)
// Along the way we yield small events so the UI can show progress live.
import Anthropic from "@anthropic-ai/sdk";
import type { AgentEvent, Mode } from "./chat";
import type { Project } from "./projects";
import { SYSTEM_PROMPT } from "./system-prompt";
import { runTool, toolDefinitions, ToolError, webSearchTool } from "./tools";

const MODEL = process.env.ANTHROPIC_MODEL || "claude-sonnet-5-5";
const MAX_STEPS = 20;
const client = new Anthropic(); // reads ANTHROPIC_API_KEY from the environment

const WRITE_TOOLS = new Set(["write_file", "edit_file"]);
const DISCUSS_NOTE =
  "[Discuss mode: do not change any files this turn. Answer, explain, or propose a plan. " +
  "The user can switch to Build mode to apply it.]";

export async function* runAgent(
  project: Project,
  content: Anthropic.ContentBlockParam[], // the user's message: text plus any attached images
  mode: Mode,
  signal: AbortSignal, // fires when the user presses Stop
): AsyncGenerator<AgentEvent> {
  if (mode === "discuss") content = [...content, { type: "text", text: DISCUSS_NOTE }];

  // Work on a copy of the history and only save it when the turn finishes cleanly,
  // so a failed or stopped turn never leaves a half-finished conversation behind.
  const messages: Anthropic.MessageParam[] = [...project.meta.history, { role: "user", content }];

  // The tool list must stay identical for the whole conversation: the model's saved
  // reasoning is tied to it, and the API rejects history sent with a different list.
  // So web search is a per-app setting, and Discuss mode blocks writes in runTool
  // below instead of removing the write tools.
  const tools: Anthropic.ToolUnion[] = project.meta.webSearch ? [...toolDefinitions, webSearchTool] : toolDefinitions;

  for (let step = 0; step < MAX_STEPS; step++) {
    // Stream the response so text shows up word by word instead of all at the end.
    const stream = client.messages.stream(
      { model: MODEL, max_tokens: 64000, system: SYSTEM_PROMPT, tools, messages },
      { signal }, // aborting cancels the HTTP request to Claude immediately
    );
    for await (const event of stream) {
      if (event.type === "content_block_delta" && event.delta.type === "text_delta") {
        yield { type: "text", text: event.delta.text };
      }
      // When a web search block finishes, show its query. (Searches can also run
      // inside a server-side code step; we only show the actual web_search calls.)
      if (event.type === "content_block_stop") {
        const block = stream.currentMessage?.content[event.index];
        if (block?.type === "server_tool_use" && block.name === "web_search") {
          const query = (block.input as { query?: unknown }).query;
          yield { type: "tool", name: "web_search", target: typeof query === "string" ? query : undefined };
        }
      }
    }
    const message = await stream.finalMessage();

    // Keep the assistant's full content (text, tool calls, thinking blocks) unchanged:
    // the API needs to see exactly what it produced when we send the history back.
    messages.push({ role: "assistant", content: message.content });

    if (message.stop_reason === "refusal") {
      yield { type: "error", message: "The model declined this request." };
      return;
    }
    if (message.stop_reason === "max_tokens") {
      yield { type: "error", message: "The response was cut off (max_tokens). Try a smaller request." };
      return;
    }
    // A long server-side step (like several web searches) can pause the turn. Sending
    // the conversation back as-is (the assistant part is already appended) resumes it.
    if (message.stop_reason === "pause_turn") continue;

    const toolCalls = message.content.filter((b): b is Anthropic.ToolUseBlock => b.type === "tool_use");
    if (toolCalls.length === 0) {
      // No tool calls means Claude is finished: save the conversation and stop.
      project.meta.history = messages;
      yield { type: "done" };
      return;
    }

    // Run every tool call, then send ALL results back together in one user message.
    const results: Anthropic.ToolResultBlockParam[] = [];
    for (const call of toolCalls) {
      const input = (call.input ?? {}) as Record<string, unknown>;
      const target = typeof input.path === "string" ? input.path : undefined;
      try {
        if (mode === "discuss" && WRITE_TOOLS.has(call.name))
          throw new ToolError("Discuss mode is on, so files can't be changed. Describe the change instead.");
        const output = runTool(project.dir, call.name, input);
        results.push({ type: "tool_result", tool_use_id: call.id, content: output });
        yield { type: "tool", name: call.name, target };
      } catch (err) {
        // Expected errors (bad path, no match) go back to the model so it can retry.
        // Anything else is hidden behind a generic message and logged on the server.
        const msg = err instanceof ToolError ? err.message : "internal error while running the tool";
        if (!(err instanceof ToolError)) console.error(`[tool ${call.name}]`, err);
        results.push({ type: "tool_result", tool_use_id: call.id, content: msg, is_error: true });
        yield { type: "tool", name: call.name, target, error: msg };
      }
    }
    messages.push({ role: "user", content: results });
  }

  // Too many steps: stop safely. Files changed so far stay changed, but this turn
  // isn't added to the history, so the next message starts from the last complete turn.
  yield { type: "error", message: `Stopped after ${MAX_STEPS} steps. Files changed so far are kept.` };
}

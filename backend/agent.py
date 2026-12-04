"""The agent loop. One user message can take many model calls:

  1. send the conversation + tool definitions to Claude
  2. Claude answers with text and/or tool calls (e.g. "write_file src/App.tsx")
  3. we run the tools and send their results back as the next message
  4. repeat until Claude replies without calling any tool (or we hit MAX_STEPS)

Along the way we yield small event dicts so the UI can show progress live.
"""
import logging
from functools import cache
from typing import AsyncIterator

from anthropic import AsyncAnthropic

from config import MODEL
from prompt import SYSTEM_PROMPT
from tools import TOOL_DEFINITIONS, WEB_SEARCH_TOOL, WRITE_TOOLS, ToolError, run_tool

log = logging.getLogger("forge.agent")

MAX_STEPS = 20
DISCUSS_NOTE = (
    "[Discuss mode: do not change any files this turn. Answer, explain, or propose a plan. "
    "The user can switch to Build mode to apply it.]"
)


@cache
def default_client() -> AsyncAnthropic:
    return AsyncAnthropic()  # reads ANTHROPIC_API_KEY from the environment


async def upload_image(name: str, data: bytes, media_type: str, client=None) -> str:
    """Upload an attached image to the Files API once; returns its file id.

    The history then refers to the image by id, instead of carrying (and re-sending on
    every call) its base64 bytes. Files are kept until the app is deleted.
    """
    client = client or default_client()
    return (await client.files.upload(file=(name, data, media_type))).id


async def delete_files(file_ids: list[str], client=None) -> None:
    client = client or default_client()
    for file_id in file_ids:
        try:
            await client.files.delete(file_id)
        except Exception:  # best effort: the app is already gone locally
            log.warning("could not delete file %s", file_id)


async def run_agent(project, content: list[dict], mode: str, client=None) -> AsyncIterator[dict]:
    """Run one user turn. `content` is the user's message: any images, then the text.

    The project's history is replaced only when the turn finishes cleanly, so a
    failed or stopped turn never leaves a half-finished conversation behind.
    Stopping is plain asyncio cancellation: it closes the request to Claude.
    """
    client = client or default_client()
    if mode == "discuss":
        content = [*content, {"type": "text", "text": DISCUSS_NOTE}]
    messages = [*project.meta["history"], {"role": "user", "content": content}]

    # The tool list must stay identical for the whole conversation: the model's saved
    # reasoning is tied to it, and the API rejects history sent with a different list.
    # So web search is a per-app setting, and Discuss mode blocks writes below
    # instead of removing the write tools.
    tools = [*TOOL_DEFINITIONS, WEB_SEARCH_TOOL] if project.meta["webSearch"] else TOOL_DEFINITIONS

    for _ in range(MAX_STEPS):
        # The whole history is re-sent on every call (Claude needs it, and history
        # can only be appended to). Automatic prompt caching marks the end of each
        # request, so the next call reads everything before it from the cache, at
        # about a tenth of the price and much faster, instead of re-processing it.
        async with client.messages.stream(
            model=MODEL,
            max_tokens=64000,
            system=SYSTEM_PROMPT,
            tools=tools,
            messages=messages,
            cache_control={"type": "ephemeral"},
        ) as stream:
            async for event in stream:
                if event.type == "text":  # a chunk of the reply, word by word
                    yield {"type": "text", "text": event.text}
                # When a web search block finishes, show its query. (Searches can also run
                # inside a server-side code step; we only show the actual web_search calls.)
                elif event.type == "content_block_stop":
                    block = event.content_block
                    if block.type == "server_tool_use" and block.name == "web_search":
                        query = (block.input or {}).get("query")
                        yield tool_event("web_search", query)
            message = await stream.get_final_message()
        u = message.usage
        log.info("step tokens: input=%s cache_read=%s cache_write=%s output=%s",
                 u.input_tokens, u.cache_read_input_tokens, u.cache_creation_input_tokens, u.output_tokens)

        # Keep the assistant's full content (text, tool calls, thinking blocks) unchanged:
        # the API needs to see exactly what it produced when we send the history back.
        messages.append({"role": "assistant", "content": [b.to_dict(mode="json") for b in message.content]})

        if message.stop_reason == "refusal":
            yield {"type": "error", "message": "The model declined this request."}
            return
        if message.stop_reason == "max_tokens":
            yield {"type": "error", "message": "The response was cut off (max_tokens). Try a smaller request."}
            return
        # A long server-side step (like several web searches) can pause the turn. Sending
        # the conversation back as-is (the assistant part is already appended) resumes it.
        if message.stop_reason == "pause_turn":
            continue

        calls = [b for b in message.content if b.type == "tool_use"]
        if not calls:
            # No tool calls means Claude is finished: keep the conversation and stop.
            project.meta["history"] = messages
            yield {"type": "done"}
            return

        # Run every tool call, then send ALL results back together in one user message.
        results = []
        for call in calls:
            args = call.input if isinstance(call.input, dict) else {}
            try:
                if mode == "discuss" and call.name in WRITE_TOOLS:
                    raise ToolError("Discuss mode is on, so files can't be changed. Describe the change instead.")
                output = run_tool(project.dir, call.name, args)
                results.append({"type": "tool_result", "tool_use_id": call.id, "content": output})
                yield tool_event(call.name, args.get("path"))
            except Exception as err:
                # Expected errors (bad path, no match) go back to the model so it can retry.
                # Anything else is hidden behind a generic message and logged on the server.
                if isinstance(err, ToolError):
                    msg = str(err)
                else:
                    log.exception("tool %s failed", call.name)
                    msg = "internal error while running the tool"
                results.append({"type": "tool_result", "tool_use_id": call.id, "content": msg, "is_error": True})
                yield tool_event(call.name, args.get("path"), error=msg)
        messages.append({"role": "user", "content": results})

    # Too many steps: stop safely. Files changed so far stay changed, but this turn
    # isn't added to the history, so the next message starts from the last complete turn.
    yield {"type": "error", "message": f"Stopped after {MAX_STEPS} steps. Files changed so far are kept."}


def tool_event(name: str, target: object = None, error: str | None = None) -> dict:
    """A progress event for one tool call. target = the file path or search query."""
    event = {"type": "tool", "name": name}
    if isinstance(target, str):
        event["target"] = target
    if error:
        event["error"] = error
    return event

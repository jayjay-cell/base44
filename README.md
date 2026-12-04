# Forge

A small, readable AI app builder for learning, in the style of Lovable and Base44. Describe an app,
and a Claude agent writes a React project while you watch it update live. Then keep chatting to
change it.

The UI is Next.js (React + TypeScript). The API, the agent loop and the preview servers are a
Python FastAPI server.

> ⚠️ **Warning: this runs AI-generated code on your machine, with no isolation.** The agent writes
> files that are served by a real Vite dev server running as your user. The file tools are limited
> to each app's `src/` folder, but the generated code still runs in your browser and Vite runs it
> through Node. Use it locally, for learning, and don't expose it to a network.

## Setup

Requires Node 20+ and Python 3.12+.

```bash
npm install                     # the UI
npm run setup                   # the starter app's packages + the Python environment (backend/.venv)
cp .env.example .env.local      # then put your ANTHROPIC_API_KEY in .env.local
npm run dev                     # starts the API (port 8000) and the UI: open http://localhost:3000
```

On Windows, keep the folder at a short path (like `C:\dev\forge`): some Python package files have
very long names, and `pip` fails past Windows' 260-character path limit unless
[long paths are enabled](https://pip.pypa.io/warnings/enable-long-paths).

`ANTHROPIC_MODEL` is optional (default `claude-sonnet-5-5`). Run `npm test` for the backend tests
(tools and agent loop; they use a fake Claude client, so they cost nothing).

## Features

- **Home:** a big prompt box. Attach screenshots or mockups (button, paste or drag & drop), pick
  **Build** or **Discuss**, and optionally allow **web search**. Below it are your recent apps and
  starter templates.
- **All apps:** search, rename and delete. Apps are saved to disk, so they survive a refresh or a
  restart.
- **Editor:** chat on the left; **Preview** or **Code** on the right. The preview has a page picker,
  desktop/tablet/mobile sizes, reload and open-in-new-tab. You can rename the app inline and hide
  the chat.
- **Chat:** streams the agent's reply. Its tool calls are grouped into collapsible "steps" cards
  ("Edited 3 files · Read 2 files"). **Stop** cancels a run. A run keeps going if you refresh or
  close the page; reopening the app shows its progress.
- **Discuss mode:** talk through or plan a change without editing files.
- **Web search:** uses Anthropic's server-side `web_search` tool, billed per search. It's chosen
  when an app is created and can't change later (see below).

## Layout

| Path | What it is |
|---|---|
| `backend/main.py` | The FastAPI app: every `/api/*` route, and the chat stream (Server-Sent Events) |
| `backend/agent.py` | The agent loop: call Claude, run tools, repeat (max 20 steps), yield events |
| `backend/tools.py` | `list_files`, `read_file`, `write_file`, `edit_file`, each limited to the app folder |
| `backend/projects.py` | Create, list, load, save and delete apps; start each app's Vite server on demand |
| `backend/children.py` | Makes the Vite servers stop whenever the API stops, even if it's killed |
| `backend/prompt.py` | The agent's standing instructions |
| `backend/config.py` | Paths and settings; loads `.env.local` |
| `backend/test_*.py` | Tests for the tools and the agent loop |
| `app/`, `components/` | The UI: home page, "All apps", the editor and its parts |
| `lib/chat.ts` | Chat types and `applyEvent()`, which turns streamed events into a chat message |
| `lib/client.ts` | Browser helpers: the SSE reader, image reading, app naming |
| `next.config.ts` | Proxies `/api/*` from the UI to the Python server |
| `scripts/` | `npm run setup`, `npm run dev` and `npm test` |
| `template/` | Vite + React + TS + Tailwind starter, with a tiny hash router (`src/router.ts`) |
| `projects/<id>/` | One app: a copy of the template's source that the agent edits |
| `projects/<id>.json` | That app's name, settings and chat. Kept outside the app folder so the agent can't touch it |
| `projects/<id>.assets/` | Images attached in that app's chat |

## How it works: one prompt, end to end

1. **Home.** You type *"Build a landing page for a coffee shop"*. The home page creates an app
   (`POST /api/projects` copies the template's source into `projects/<id>/`), saves your message in
   `sessionStorage`, and opens `/apps/<id>`.
2. **Editor.** The editor loads the app, which starts its Vite dev server on a free port. Then it
   sends the saved message to `POST /api/chat` and reads the response as a stream.
3. **Agent.** `run_agent()` in `backend/agent.py` sends Claude the system prompt, the tool
   definitions, and the full history plus your message (text and any images).
4. **Tools.** Claude replies with tool calls, for example `read_file src/App.tsx`, then
   `write_file src/pages/Home.tsx`. The loop runs them with `run_tool()` and sends the results back.
   This repeats until Claude replies without calling a tool.
5. **Files → Vite → iframe.** Every write lands in `projects/<id>/src/`. That app's Vite server
   sees the change and hot-reloads the preview iframe, so you watch the app appear.
6. **Live chat.** Each text chunk and tool call is an SSE event. The browser runs `applyEvent()`
   on each one; the server runs the same logic (`apply_event()`), so what streams live is exactly
   what's saved to `projects/<id>.json` when the turn ends.

## Design notes

- **The tool list and system prompt never change within a conversation.** Claude's saved reasoning
  is tied to them, and the API rejects history sent with a different list. So web search is a
  per-app setting, and in Discuss mode the write tools stay declared but refuse to run.
- **The whole conversation is re-sent on every call, and cached.** Claude needs the full history,
  and old turns can't be trimmed without invalidating its saved reasoning. Prompt caching makes
  this cheap: each call reads everything before it from the cache (about a tenth of the price) and
  only processes what's new. The server logs the token counts for each call. File reads are capped
  at 100,000 characters, since everything in the history is re-sent.
- **Attached images are stored once.** Each image is saved to `projects/<id>.assets/` (the chat
  shows it from there) and uploaded once to Anthropic's Files API. Claude's history refers to it by
  file id instead of carrying its bytes, so it isn't re-sent on every call. Deleting an app deletes
  its uploaded files too.
- **Apps share one copy of their packages.** A new app copies only the template's source (a few
  KB). Its `node_modules` is a link to `template/node_modules`, so creating an app is instant and
  takes no disk space for packages. Apps made by older versions are switched to the shared link the
  next time they're opened (if they use the template's packages, which the agent can't change).
- **Failed or stopped turns aren't added to Claude's history**, so the next message starts from the
  last complete turn. Files already changed stay changed.
- **Runs belong to the server, not the page.** Each run is a background task; the chat request only
  relays its events. **Stop** (`POST /api/projects/<id>/stop`) cancels the task, which closes the
  request to Claude and saves the turn as "Stopped".
- **Dev servers start lazily**, when you open an app, and stop when the API stops, however it
  stops (see `backend/children.py`).

## Limitations (on purpose)

- No sandbox, auth, database, git, publishing or hosting.
- One agent run per app at a time. After a refresh, the chat follows a run by polling every 1.5 s
  rather than streaming.
- Runs and preview servers live in the API process, so run a single worker, and stopping the API
  ends any run in progress (saved as "Stopped"; if the API is killed, that turn is lost).
- App thumbnails are placeholder wireframes, not screenshots.

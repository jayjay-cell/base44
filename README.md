# Forge

A small, readable AI app builder for learning, in the style of Lovable and Base44. Describe an app,
and a Claude agent writes a React project while you watch it update live. Then keep chatting to
change it.

> ⚠️ **Warning: this runs AI-generated code on your machine, with no isolation.** The agent writes
> files that are served by a real Vite dev server running as your user. The file tools are limited
> to each app's `src/` folder, but the generated code still runs in your browser and Vite runs it
> through Node. Use it locally, for learning, and don't expose it to a network.

## Setup

Requires Node 22.6+ (the tests use Node's built-in TypeScript support).

```bash
npm install                           # the builder app
cd template && npm install && cd ..   # the starter app that every new app copies
cp .env.example .env.local            # then put your ANTHROPIC_API_KEY in .env.local
npm run dev                           # open http://localhost:3000
```

`ANTHROPIC_MODEL` is optional (default `claude-sonnet-5-5`). Run `npm test` for the tool tests.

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
  ("Edited 3 files · Read 2 files"). **Stop** cancels a run.
- **Discuss mode:** talk through or plan a change without editing files.
- **Web search:** uses Anthropic's server-side `web_search` tool, billed per search. It's chosen
  when an app is created and can't change later (see below).

## Layout

| Path | What it is |
|---|---|
| `template/` | Vite + React + TS + Tailwind starter, with a tiny hash router (`src/router.ts`) |
| `projects/<id>/` | One app: a copy of the template that the agent edits |
| `projects/<id>.json` | That app's name, settings and chat. Kept outside the app folder so the agent can't touch it |
| `lib/projects.ts` | Create, list, load, save and delete apps; start each app's Vite server on demand |
| `lib/tools.ts` | `list_files`, `read_file`, `write_file`, `edit_file`, each limited to the app folder |
| `lib/agent.ts` | The agent loop: call Claude, run tools, repeat (max 20 steps), stream events |
| `lib/system-prompt.ts` | The agent's standing instructions |
| `lib/chat.ts` | Chat types and `applyEvent()`, shared by the server (saving) and the browser (rendering) |
| `lib/client.ts` | Browser helpers: the SSE reader, image reading, app naming |
| `app/api/chat/route.ts` | `POST` runs the agent, streams events over SSE, saves the chat |
| `app/api/projects/…` | List/create apps; get/rename/delete one; read its files for the Code tab |
| `app/page.tsx`, `app/apps/…` | The home page, "All apps", and the editor |
| `components/` | Sidebar, prompt box (`Composer`), chat messages, code viewer, app cards |

## How it works: one prompt, end to end

1. **Home.** You type *"Build a landing page for a coffee shop"*. The home page creates an app
   (`POST /api/projects` copies `template/` into `projects/<id>/`), saves your message in
   `sessionStorage`, and opens `/apps/<id>`.
2. **Editor.** The editor loads the app, which starts its Vite dev server on a free port. Then it
   sends the saved message to `POST /api/chat` and reads the response as a stream.
3. **Agent.** `runAgent()` in `lib/agent.ts` sends Claude the system prompt, the tool definitions,
   and the full history plus your message (text and any images).
4. **Tools.** Claude replies with tool calls, for example `read_file src/App.tsx`, then
   `write_file src/pages/Home.tsx`. The loop runs them with `runTool()` and sends the results back.
   This repeats until Claude replies without calling a tool.
5. **Files → Vite → iframe.** Every write lands in `projects/<id>/src/`. That app's Vite server
   sees the change and hot-reloads the preview iframe, so you watch the app appear.
6. **Live chat.** Each text chunk and tool call is an SSE event. The browser and the server both
   run the same `applyEvent()`, so what streams live is exactly what's saved to
   `projects/<id>.json` when the turn ends.

## Design notes

- **The tool list never changes within a conversation.** Claude's saved reasoning is tied to the
  exact tool list, and the API rejects history sent with a different one. So web search is a
  per-app setting. In Discuss mode, the write tools stay declared but refuse to run.
- **Failed or stopped turns aren't added to Claude's history**, so the next message starts from the
  last complete turn. Files already changed stay changed.
- **Dev servers start lazily**, when you open an app, and stop when the builder stops.

## Limitations (on purpose)

- No sandbox, auth, database, git, publishing or hosting.
- One agent run per app at a time. If you refresh during a run, you can't rejoin its stream; the
  editor shows "still working" until the run finishes.
- App thumbnails are placeholder wireframes, not screenshots.

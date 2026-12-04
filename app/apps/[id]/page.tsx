"use client";
// The editor: chat on the left, Preview / Code on the right.
import { ArrowLeft, Code2, ExternalLink, Eye, Globe, Loader2, Monitor, PanelLeftClose, PanelLeftOpen, RotateCw, Smartphone, Tablet } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { ChatMessages } from "@/components/ChatMessages";
import { CodeView } from "@/components/CodeView";
import { Composer } from "@/components/Composer";
import { Logo } from "@/components/Sidebar";
import { applyEvent, type AgentEvent, type Attachment, type ChatMessage, type Mode } from "@/lib/chat";
import { cn, streamChat, type AppSummary, type PendingMessage } from "@/lib/client";

const DEVICES = {
  desktop: { icon: Monitor, width: "100%" },
  tablet: { icon: Tablet, width: "768px" },
  mobile: { icon: Smartphone, width: "390px" },
};

// src/pages/Home.tsx → "/", src/pages/PricingPlans.tsx → "/pricing-plans" (matches the system prompt).
function pagesFrom(files: string[]) {
  return files
    .map((f) => f.match(/^src\/pages\/([A-Za-z0-9]+)\.tsx$/)?.[1])
    .filter((n): n is string => !!n)
    .map((n) => ({ name: n.replace(/([a-z0-9])([A-Z])/g, "$1 $2"), route: n === "Home" ? "/" : "/" + n.replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase() }))
    .sort((a, b) => (a.route === "/" ? -1 : b.route === "/" ? 1 : a.name.localeCompare(b.name)));
}

export default function EditorPage() {
  const { id } = useParams<{ id: string }>();
  const [app, setApp] = useState<AppSummary | null>(null);
  const [port, setPort] = useState<number | null>(null);
  const [chat, setChat] = useState<ChatMessage[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false); // our own message is streaming
  const [serverBusy, setServerBusy] = useState(false); // a run from before a page refresh is still going
  const [input, setInput] = useState("");
  const [mode, setMode] = useState<Mode>("build");
  const [images, setImages] = useState<Attachment[]>([]);
  const [tab, setTab] = useState<"preview" | "code">("preview");
  const [device, setDevice] = useState<keyof typeof DEVICES>("desktop");
  const [route, setRoute] = useState("/");
  const [files, setFiles] = useState<string[]>([]);
  const [chatOpen, setChatOpen] = useState(true);
  const [reloadKey, setReloadKey] = useState(0); // bump to reload the iframe
  const [editingName, setEditingName] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);

  const loadFiles = useCallback(
    () => fetch(`/api/projects/${id}/files`).then((r) => (r.ok ? r.json() : [])).then(setFiles),
    [id],
  );

  // Send a message and apply the streamed events to the last (assistant) message.
  const send = useCallback(
    async ({ message, mode, images }: PendingMessage) => {
      const ctrl = new AbortController();
      abortRef.current = ctrl;
      setBusy(true);
      const userMsg: ChatMessage = { role: "user", text: message, mode, images: images.map((i) => `data:${i.mediaType};base64,${i.data}`) };
      setChat((c) => [...c, userMsg, { role: "assistant", parts: [] }]);
      const update = (e: AgentEvent) =>
        setChat((c) => {
          const last = c[c.length - 1];
          return last?.role === "assistant" ? [...c.slice(0, -1), { ...last, parts: applyEvent(last.parts, e) }] : c;
        });
      try {
        await streamChat({ projectId: id, message, mode, images }, update, ctrl.signal);
      } catch (err) {
        update(ctrl.signal.aborted ? { type: "stopped" } : { type: "error", message: (err as Error).message });
      } finally {
        abortRef.current = null;
        setBusy(false);
        loadFiles();
      }
    },
    [id, loadFiles],
  );

  // Load the app (this also starts its dev server), then send the message the home page left.
  useEffect(() => {
    let cancelled = false; // React dev mode runs effects twice; only the last run continues
    (async () => {
      const res = await fetch(`/api/projects/${id}`);
      const data = await res.json();
      if (cancelled) return;
      if (!res.ok) return setError(data.error);
      setApp(data);
      setChat(data.chat);
      setPort(data.port);
      setServerBusy(data.busy);
      loadFiles();
      const key = `pending:${id}`;
      const pending = sessionStorage.getItem(key);
      if (pending) {
        sessionStorage.removeItem(key);
        send(JSON.parse(pending));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [id, loadFiles, send]);

  // If the page was refreshed mid-run we can't rejoin the stream, so poll until it ends.
  useEffect(() => {
    if (!serverBusy) return;
    const timer = setInterval(async () => {
      const data = await fetch(`/api/projects/${id}`).then((r) => r.json());
      if (!data.busy) {
        setChat(data.chat);
        setServerBusy(false);
        loadFiles();
      }
    }, 2000);
    return () => clearInterval(timer);
  }, [serverBusy, id, loadFiles]);

  // Keep the chat scrolled to the newest message.
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [chat]);

  function submit() {
    if (!input.trim() || busy || serverBusy) return;
    send({ message: input.trim(), mode, images });
    setInput("");
    setImages([]);
  }

  async function rename(name: string) {
    setEditingName(false);
    if (!name.trim() || name === app?.name) return;
    const res = await fetch(`/api/projects/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name }) });
    if (res.ok) setApp(await res.json());
  }

  if (error)
    return (
      <div className="grid h-screen place-items-center bg-base text-center">
        <div>
          <p className="text-[15px] text-fg">{error}</p>
          <Link href="/" className="mt-3 inline-block text-[13px] text-muted hover:text-fg">← Back home</Link>
        </div>
      </div>
    );

  const pages = pagesFrom(files);
  const previewUrl = port ? `http://localhost:${port}/#${route}` : "";
  const working = busy || serverBusy;
  // First build: cover the blank preview until the agent writes its first file.
  const lastMsg = chat[chat.length - 1];
  const firstBuild = working && chat.length <= 2 && !(lastMsg?.role === "assistant" && lastMsg.parts.some((p) => p.kind === "tool" && (p.name === "write_file" || p.name === "edit_file")));
  const iconBtn = "rounded-md p-1.5 text-faint transition hover:bg-raised hover:text-fg";

  return (
    <div className="flex h-screen flex-col bg-base">
      {/* Top bar */}
      <header className="relative flex h-12 shrink-0 items-center gap-1.5 border-b border-line px-2.5">
        <Link href="/" title="All apps" className={iconBtn}>
          <ArrowLeft size={15} />
        </Link>
        <Logo withName={false} />
        <span className="mx-1.5 text-line-strong">/</span>
        {editingName ? (
          <input autoFocus defaultValue={app?.name}
            onBlur={(e) => rename(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") e.currentTarget.blur();
              if (e.key === "Escape") setEditingName(false);
            }}
            className="h-7 w-56 rounded-md border border-line-strong bg-surface px-2 text-[13px] font-medium text-fg outline-none" />
        ) : (
          <button onClick={() => setEditingName(true)} title="Rename"
            className="max-w-64 truncate rounded-md px-1.5 py-1 text-[13px] font-medium text-fg transition hover:bg-raised">
            {app?.name ?? "…"}
          </button>
        )}
        {app?.webSearch && <span title="Web search enabled"><Globe size={13} className="text-faint" /></span>}
        {working && (
          <span className="ml-1 flex items-center gap-1.5 text-xs text-faint">
            <Loader2 size={12} className="animate-spin" /> Working
          </span>
        )}

        {/* Preview / Code */}
        <div className="absolute left-1/2 flex -translate-x-1/2 gap-0.5 rounded-lg bg-surface p-0.5 ring-1 ring-line">
          {([["preview", Eye, "Preview"], ["code", Code2, "Code"]] as const).map(([t, Icon, label]) => (
            <button key={t} onClick={() => setTab(t)}
              className={cn("flex h-7 items-center gap-1.5 rounded-md px-3 text-[13px] transition",
                tab === t ? "bg-raised text-fg ring-1 ring-line" : "text-faint hover:text-fg")}>
              <Icon size={14} strokeWidth={1.75} /> {label}
            </button>
          ))}
        </div>

        <button onClick={() => setChatOpen(!chatOpen)} title={chatOpen ? "Hide chat" : "Show chat"} className={cn(iconBtn, "ml-auto")}>
          {chatOpen ? <PanelLeftClose size={15} /> : <PanelLeftOpen size={15} />}
        </button>
        <a href={previewUrl} target="_blank" rel="noreferrer" className="btn-secondary flex h-7 items-center gap-1.5 rounded-md px-2.5 text-[13px]">
          <ExternalLink size={13} /> Open
        </a>
      </header>

      <div className="flex min-h-0 flex-1">
        {/* Chat */}
        {chatOpen && (
          <aside className="flex w-[380px] shrink-0 flex-col border-r border-line">
            <div className="flex-1 overflow-y-auto px-4 py-6">
              {chat.length === 0 && !working ? (
                <div className="pt-16 text-center">
                  <p className="text-[15px] font-medium text-fg">What should we build?</p>
                  <p className="mt-1.5 text-[13px] text-faint">Describe your app below. Changes appear live on the right.</p>
                </div>
              ) : (
                <ChatMessages messages={chat} busy={busy} />
              )}
              {serverBusy && (
                <p className="mt-4 flex items-center gap-2 text-[13px] text-faint">
                  <Loader2 size={13} className="animate-spin" /> Still working on your last message…
                </p>
              )}
              <div ref={bottomRef} />
            </div>
            <div className="p-3 pt-0">
              <Composer
                value={input} onChange={setInput} onSubmit={submit} busy={working}
                onStop={busy ? () => abortRef.current?.abort() : undefined}
                mode={mode} onModeChange={setMode} images={images} onImagesChange={setImages}
                placeholder={working ? "Working…" : mode === "discuss" ? "Ask a question or plan a change…" : "Describe a change…"}
              />
            </div>
          </aside>
        )}

        {/* Preview or code */}
        <main className="flex min-w-0 flex-1 flex-col">
          {tab === "preview" ? (
            <>
              <div className="flex h-11 shrink-0 items-center gap-2 border-b border-line px-2.5">
                <button onClick={() => setReloadKey((k) => k + 1)} title="Reload preview" className={iconBtn}>
                  <RotateCw size={14} />
                </button>
                {/* Address bar with page picker */}
                <div className="flex h-7 min-w-0 flex-1 items-center gap-2 rounded-md bg-surface px-2.5 text-[12.5px] ring-1 ring-line">
                  <span className="truncate text-faint">localhost:{port}<span className="text-muted">/#{route}</span></span>
                  <select value={route} onChange={(e) => setRoute(e.target.value)}
                    className="ml-auto cursor-pointer bg-transparent text-[12.5px] text-fg outline-none">
                    {(pages.length ? pages : [{ name: "Home", route: "/" }]).map((p) => (
                      <option key={p.route} value={p.route}>{p.name}</option>
                    ))}
                  </select>
                </div>
                <div className="flex gap-0.5 rounded-md bg-surface p-0.5 ring-1 ring-line">
                  {(Object.keys(DEVICES) as (keyof typeof DEVICES)[]).map((d) => {
                    const Icon = DEVICES[d].icon;
                    return (
                      <button key={d} onClick={() => setDevice(d)} title={d}
                        className={cn("grid h-6 w-7 place-items-center rounded transition",
                          device === d ? "bg-raised text-fg" : "text-faint hover:text-fg")}>
                        <Icon size={13} strokeWidth={1.75} />
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className={cn("flex min-h-0 flex-1 justify-center overflow-auto", device !== "desktop" && "bg-surface/40 p-8")}>
                <div style={{ width: DEVICES[device].width }}
                  className={cn("relative h-full max-w-full bg-white",
                    device !== "desktop" && "overflow-hidden rounded-[20px] ring-1 ring-line-strong shadow-[0_30px_80px_-30px_rgba(0,0,0,0.9)]")}>
                  {port && <iframe key={`${reloadKey}`} src={previewUrl} title="Preview" className="h-full w-full" />}
                  {(firstBuild || !port) && (
                    <div className="absolute inset-0 grid place-items-center bg-base">
                      <div className="text-center">
                        <Loader2 size={20} className="mx-auto animate-spin text-muted" />
                        <p className="mt-4 text-[15px] font-medium text-fg">{port ? "Building your app" : "Starting preview"}</p>
                        <p className="mt-1 text-[13px] text-faint">{port ? "It appears here as soon as the first file is written." : "Starting the dev server…"}</p>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </>
          ) : (
            <CodeView projectId={id} files={files} />
          )}
        </main>
      </div>
    </div>
  );
}

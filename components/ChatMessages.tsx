"use client";
// Renders a conversation. Consecutive tool calls are grouped into one collapsible
// "steps" row (like "Edited 3 files · Read 2 files"), so the chat stays readable.
import { AlertCircle, Check, ChevronRight, Eye, FilePlus2, FolderTree, Globe, Loader2, Pencil, Wrench } from "lucide-react";
import type { ChatMessage, Part } from "@/lib/chat";
import { cn } from "@/lib/client";

type ToolPart = Extract<Part, { kind: "tool" }>;

const TOOLS: Record<string, { icon: typeof Eye; verb: string }> = {
  list_files: { icon: FolderTree, verb: "Listed files" },
  read_file: { icon: Eye, verb: "Read" },
  write_file: { icon: FilePlus2, verb: "Wrote" },
  edit_file: { icon: Pencil, verb: "Edited" },
  web_search: { icon: Globe, verb: "Searched" },
};

// "Edited 3 files · Read 2 files · 1 search"
function summarize(steps: ToolPart[]) {
  const count = (names: string[]) => steps.filter((s) => names.includes(s.name)).length;
  const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
  const [edits, reads, searches] = [count(["write_file", "edit_file"]), count(["read_file"]), count(["web_search"])];
  const bits = [
    edits && `Edited ${plural(edits, "file")}`,
    reads && `Read ${plural(reads, "file")}`,
    searches && plural(searches, "search").replace("searchs", "searches"),
  ].filter(Boolean);
  return bits.join(" · ") || plural(steps.length, "step");
}

// Minimal markdown: paragraphs, "- " bullets, **bold** and `code`. Enough for chat replies.
function Inline({ text }: { text: string }) {
  return text.split(/(\*\*[^*]+\*\*|`[^`]+`)/).map((s, i) =>
    s.startsWith("**") ? <strong key={i} className="font-medium text-fg">{s.slice(2, -2)}</strong>
    : s.startsWith("`") ? <code key={i} className="rounded bg-raised px-1 py-px font-mono text-[0.85em] text-fg">{s.slice(1, -1)}</code>
    : s,
  );
}
function Markdown({ text }: { text: string }) {
  return (
    <div className="space-y-1.5 text-[13.5px] leading-[1.65] text-muted">
      {text.trim().split("\n").map((line, i) => {
        const bullet = line.match(/^\s*[-*]\s+(.*)/);
        const heading = line.match(/^#{1,4}\s+(.*)/);
        if (!line.trim()) return <div key={i} className="h-1" />;
        if (bullet) return <div key={i} className="flex gap-2.5 pl-0.5"><span className="mt-[10px] h-[3px] w-[3px] shrink-0 rounded-full bg-faint" /><span><Inline text={bullet[1]} /></span></div>;
        if (heading) return <p key={i} className="pt-1 font-medium text-fg"><Inline text={heading[1]} /></p>;
        return <p key={i}><Inline text={line} /></p>;
      })}
    </div>
  );
}

function Steps({ steps, live }: { steps: ToolPart[]; live: boolean }) {
  const last = steps[steps.length - 1];
  const failed = steps.filter((s) => s.error).length;
  return (
    <details open={live} className="group rounded-lg border border-line">
      <summary className="flex cursor-pointer list-none items-center gap-2 px-3 py-2 text-[12.5px] text-muted transition hover:text-fg">
        {live ? <Loader2 size={13} className="animate-spin" /> : <Check size={13} className="text-faint" />}
        <span className="flex-1 truncate">
          {live ? <>{TOOLS[last.name]?.verb ?? last.name} <span className="font-mono text-[12px] text-fg">{last.target}</span></> : summarize(steps)}
          {failed > 0 && <span className="text-faint"> · {failed} retried</span>}
        </span>
        <ChevronRight size={13} className="text-faint transition group-open:rotate-90" />
      </summary>
      <div className="space-y-1.5 border-t border-line px-3 py-2.5">
        {steps.map((s, i) => {
          const { icon: Icon, verb } = TOOLS[s.name] ?? { icon: Wrench, verb: s.name };
          return (
            <div key={i} className="flex items-start gap-2 text-[12.5px]">
              <Icon size={12.5} strokeWidth={1.75} className={cn("mt-[3px] shrink-0", s.error ? "text-amber-500/80" : "text-faint")} />
              <span className="min-w-0 text-faint">
                {verb} {s.target && <span className="font-mono text-[12px] text-muted">{s.name === "web_search" ? `“${s.target}”` : s.target}</span>}
                {s.error && <span className="block text-amber-500/80">{s.error}</span>}
              </span>
            </div>
          );
        })}
      </div>
    </details>
  );
}

function AssistantMessage({ parts, live }: { parts: Part[]; live: boolean }) {
  // Group consecutive tool parts so they render as one "steps" row.
  const groups: (Part | ToolPart[])[] = [];
  for (const p of parts) {
    const prev = groups[groups.length - 1];
    if (p.kind === "tool" && Array.isArray(prev)) prev.push(p);
    else groups.push(p.kind === "tool" ? [p] : p);
  }
  if (groups.length === 0 && live)
    return (
      <div className="flex items-center gap-2 text-[13px] text-faint">
        <Loader2 size={13} className="animate-spin" /> Thinking…
      </div>
    );
  return (
    <div className="space-y-3">
      {groups.map((g, i) => {
        if (Array.isArray(g)) return <Steps key={i} steps={g} live={live && i === groups.length - 1} />;
        if (g.kind === "text") return <Markdown key={i} text={g.text} />;
        if (g.kind === "error")
          return (
            <div key={i} className="flex gap-2 rounded-lg border border-red-500/20 bg-red-500/[0.06] px-3 py-2 text-[13px] text-red-300/90">
              <AlertCircle size={14} className="mt-0.5 shrink-0" /> {g.message}
            </div>
          );
        return <p key={i} className="text-xs text-faint">{g.kind === "note" ? g.text : ""}</p>;
      })}
      {live && groups.length > 0 && !Array.isArray(groups[groups.length - 1]) && (
        <Loader2 size={13} className="animate-spin text-faint" />
      )}
    </div>
  );
}

export function ChatMessages({ messages, busy }: { messages: ChatMessage[]; busy: boolean }) {
  return (
    <div className="space-y-7">
      {messages.map((m, i) =>
        m.role === "user" ? (
          <div key={i} className="ml-12 flex flex-col items-end gap-2">
            {m.images && m.images.length > 0 && (
              <div className="flex flex-wrap justify-end gap-1.5">
                {m.images.map((src, j) => <img key={j} src={src} alt="" className="h-20 w-20 rounded-md border border-line object-cover" />)}
              </div>
            )}
            <div className="rounded-xl bg-raised px-3.5 py-2.5 text-[13.5px] leading-[1.6] text-fg">
              {m.mode === "discuss" && <span className="mb-0.5 block text-[11px] font-medium text-faint">Discuss</span>}
              <span className="whitespace-pre-wrap">{m.text}</span>
            </div>
          </div>
        ) : (
          <AssistantMessage key={i} parts={m.parts} live={busy && i === messages.length - 1} />
        ),
      )}
    </div>
  );
}

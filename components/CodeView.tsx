"use client";
// The editor's "Code" tab: a read-only file tree and viewer for the app's source.
import { ChevronDown, FileCode2 } from "lucide-react";
import { useEffect, useState } from "react";
import { cn } from "@/lib/client";

export function CodeView({ projectId, files }: { projectId: string; files: string[] }) {
  const [selected, setSelected] = useState("src/App.tsx");
  const [content, setContent] = useState("");

  // Reload the open file whenever the file list changes (i.e. after the agent edits).
  useEffect(() => {
    fetch(`/api/projects/${projectId}/files?path=${encodeURIComponent(selected)}`)
      .then((r) => r.json())
      .then((d) => setContent(d.content ?? d.error ?? ""));
  }, [projectId, selected, files]);

  // Show src/ first (that's what the agent edits), then the config files.
  const sorted = [...files].sort((a, b) => Number(!a.startsWith("src/")) - Number(!b.startsWith("src/")) || a.localeCompare(b));
  let lastDir = "";

  return (
    <div className="flex min-h-0 flex-1 bg-base">
      <nav className="w-60 shrink-0 overflow-y-auto border-r border-line py-3 text-[13px]">
        <p className="px-4 pb-2 text-xs font-medium text-faint">Files</p>
        {sorted.map((f) => {
          const parts = f.split("/");
          const dir = parts.slice(0, -1).join("/");
          const header = dir !== lastDir && dir ? (
            <div key={`dir:${dir}`} className="flex items-center gap-1 pb-0.5 pt-2.5 text-xs text-faint"
              style={{ paddingLeft: 14 + (parts.length - 2) * 12 }}>
              <ChevronDown size={12} /> {parts[parts.length - 2]}
            </div>
          ) : null;
          lastDir = dir;
          return [
            header,
            <button key={f} onClick={() => setSelected(f)}
              className={cn("flex w-full items-center gap-1.5 py-[5px] pr-3 text-left text-[13px] transition",
                selected === f ? "bg-raised text-fg" : "text-muted hover:text-fg")}
              style={{ paddingLeft: 16 + (parts.length - 1) * 12 }}>
              <FileCode2 size={13} strokeWidth={1.75} className="shrink-0 text-faint" /> <span className="truncate">{parts[parts.length - 1]}</span>
            </button>,
          ];
        })}
      </nav>
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex h-10 items-center border-b border-line px-4 font-mono text-xs text-muted">
          {selected}
          <span className="ml-auto font-sans text-faint">Read-only</span>
        </div>
        <pre className="flex-1 overflow-auto py-3 font-mono text-[12.5px] leading-[1.7]">
          {content.split("\n").map((line, i) => (
            <div key={i} className="flex">
              <span className="w-14 shrink-0 select-none pr-5 text-right text-white/15">{i + 1}</span>
              <span className="whitespace-pre text-[#d4d4d4]">{line}</span>
            </div>
          ))}
        </pre>
      </div>
    </div>
  );
}

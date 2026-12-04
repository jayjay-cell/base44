"use client";
// A tile for one app in the "Recent apps" and "All apps" grids: a quiet browser-window
// frame with the app's name, since we don't capture real screenshots.
import { Globe, Pencil, Trash2 } from "lucide-react";
import Link from "next/link";
import { hueFor, timeAgo, type AppSummary } from "@/lib/client";

type Props = { app: AppSummary; onRename?: () => void; onDelete?: () => void };

export function AppCard({ app, onRename, onDelete }: Props) {
  const hue = hueFor(app.id);
  return (
    <div className="group relative">
      <Link href={`/apps/${app.id}`} className="block">
        <div className="overflow-hidden rounded-lg border border-line bg-surface transition duration-200 group-hover:border-line-strong">
          {/* mini window: a title bar, then a faint wireframe of a page in a soft single-hue light */}
          <div className="flex h-6 items-center gap-1 border-b border-line px-2.5">
            {[0, 1, 2].map((i) => <span key={i} className="h-1.5 w-1.5 rounded-full bg-white/10" />)}
          </div>
          <div className="relative aspect-[16/9] px-[12%] pt-[7%]"
            style={{ background: `radial-gradient(120% 90% at 50% 120%, hsl(${hue} 35% 22% / 0.6), transparent 70%)` }}>
            <div className="flex items-center justify-between">
              <span className="h-1.5 w-8 rounded-full bg-white/20" />
              <span className="flex gap-1.5">{[0, 1, 2].map((i) => <span key={i} className="h-1 w-4 rounded-full bg-white/10" />)}</span>
            </div>
            <div className="mx-auto mt-[9%] h-2.5 w-3/5 rounded-full bg-white/25" />
            <div className="mx-auto mt-2 h-1.5 w-2/5 rounded-full bg-white/10" />
            <div className="mx-auto mt-3 h-3.5 w-14 rounded bg-white/20 transition group-hover:bg-white/30" />
          </div>
        </div>
        <div className="mt-2.5 flex items-center gap-1.5 px-0.5">
          <p className="min-w-0 flex-1 truncate text-[13px] font-medium text-fg">{app.name}</p>
          {app.webSearch && <Globe size={12} className="shrink-0 text-faint" />}
          <span className="shrink-0 text-xs text-faint">{timeAgo(app.updatedAt)}</span>
        </div>
      </Link>
      {(onRename || onDelete) && (
        <div className="absolute right-2 top-8 flex gap-1 opacity-0 transition group-hover:opacity-100">
          {onRename && (
            <button onClick={onRename} title="Rename" className="rounded-md border border-line bg-base/90 p-1.5 text-muted backdrop-blur hover:text-fg">
              <Pencil size={13} />
            </button>
          )}
          {onDelete && (
            <button onClick={onDelete} title="Delete" className="rounded-md border border-line bg-base/90 p-1.5 text-muted backdrop-blur hover:text-red-400">
              <Trash2 size={13} />
            </button>
          )}
        </div>
      )}
    </div>
  );
}

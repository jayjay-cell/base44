"use client";
// "All apps": search, rename and delete.
import { Plus, Search } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { AppCard } from "@/components/AppCard";
import { Sidebar } from "@/components/Sidebar";
import type { AppSummary } from "@/lib/client";

export default function AllAppsPage() {
  const [apps, setApps] = useState<AppSummary[]>([]);
  const [query, setQuery] = useState("");
  const searchRef = useRef<HTMLInputElement>(null);

  const load = () => fetch("/api/projects").then((r) => r.json()).then(setApps);
  useEffect(() => {
    load();
    // Sidebar "Search" links here with ?search=1: focus the search box.
    if (new URLSearchParams(window.location.search).has("search")) searchRef.current?.focus();
  }, []);

  async function rename(app: AppSummary) {
    const name = window.prompt("Rename app", app.name);
    if (!name?.trim()) return;
    await fetch(`/api/projects/${app.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name }) });
    load();
  }

  async function remove(app: AppSummary) {
    if (!window.confirm(`Delete "${app.name}"? Its files are removed from disk.`)) return;
    const res = await fetch(`/api/projects/${app.id}`, { method: "DELETE" });
    if (!res.ok) alert((await res.json()).error);
    load();
  }

  const shown = apps.filter((a) => a.name.toLowerCase().includes(query.toLowerCase()));

  return (
    <div className="flex h-screen bg-base">
      <Sidebar apps={apps} />
      <main className="flex-1 overflow-y-auto">
        <div className="mx-auto max-w-6xl px-8 py-12">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-2xl font-semibold tracking-[-0.025em] text-fg">All apps</h1>
            <span className="text-[13px] tabular-nums text-faint">{apps.length}</span>
            <div className="relative ml-auto">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-faint" />
              <input ref={searchRef} value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search apps…"
                className="h-8 w-60 rounded-md border border-line bg-surface pl-8 pr-3 text-[13px] text-fg outline-none transition placeholder:text-faint focus:border-line-strong" />
            </div>
            <Link href="/" className="btn-primary flex h-8 items-center gap-1.5 rounded-md px-3 text-[13px] font-medium">
              <Plus size={14} strokeWidth={2.25} /> New app
            </Link>
          </div>

          <div className="mt-8 grid gap-x-5 gap-y-7 sm:grid-cols-2 lg:grid-cols-4">
            {shown.map((a) => <AppCard key={a.id} app={a} onRename={() => rename(a)} onDelete={() => remove(a)} />)}
          </div>
          {shown.length === 0 && (
            <p className="py-16 text-center text-[13px] text-faint">{apps.length ? "No apps match your search." : "No apps yet."}</p>
          )}
        </div>
      </main>
    </div>
  );
}

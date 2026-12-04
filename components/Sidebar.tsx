"use client";
// Left navigation on the home and "All apps" pages. Collapsible; remembers its state.
import { LayoutGrid, PanelLeftClose, PanelLeftOpen, Plus, Search } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { cn, hueFor, type AppSummary } from "@/lib/client";

// The mark: a monochrome geometric glyph, drawn in SVG so it's crisp at any size.
export function Logo({ withName = true }: { withName?: boolean }) {
  return (
    <Link href="/" className="flex items-center gap-2">
      <svg viewBox="0 0 24 24" className="h-6 w-6 shrink-0" aria-hidden>
        <rect width="24" height="24" rx="6" fill="#ededed" />
        <path d="M7 6.5h10v2.6h-7.2v2.2h6v2.6h-6v3.6H7z" fill="#0a0a0a" />
      </svg>
      {withName && <span className="text-[15px] font-semibold tracking-tight text-fg">Forge</span>}
    </Link>
  );
}

export function Sidebar({ apps }: { apps: AppSummary[] }) {
  const pathname = usePathname();
  const [collapsed, setCollapsed] = useState(false);

  // localStorage can throw (private mode), so it's only a convenience.
  useEffect(() => {
    try {
      setCollapsed(localStorage.getItem("sidebar-collapsed") === "1");
    } catch {}
  }, []);
  function toggle() {
    setCollapsed(!collapsed);
    try {
      localStorage.setItem("sidebar-collapsed", collapsed ? "0" : "1");
    } catch {}
  }

  const items = [
    { href: "/", icon: Plus, label: "New app", active: pathname === "/" },
    { href: "/apps?search=1", icon: Search, label: "Search", active: false },
    { href: "/apps", icon: LayoutGrid, label: "All apps", active: pathname === "/apps", count: apps.length },
  ];

  return (
    <aside className={cn("flex shrink-0 flex-col border-r border-line bg-base transition-[width] duration-200", collapsed ? "w-[60px]" : "w-60")}>
      <div className={cn("flex h-14 items-center", collapsed ? "justify-center" : "justify-between pl-4 pr-2.5")}>
        {!collapsed && <Logo />}
        <button onClick={toggle} title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          className="rounded-md p-1.5 text-faint transition hover:bg-raised hover:text-fg">
          {collapsed ? <PanelLeftOpen size={16} /> : <PanelLeftClose size={16} />}
        </button>
      </div>

      <nav className="space-y-px px-2 pt-1">
        {items.map(({ href, icon: Icon, label, active, count }) => (
          <Link key={label} href={href} title={label}
            className={cn(
              "flex h-8 items-center gap-2.5 rounded-md px-2.5 text-[13px] transition",
              active ? "bg-raised text-fg" : "text-muted hover:bg-raised/60 hover:text-fg",
              collapsed && "justify-center",
            )}>
            <Icon size={15} strokeWidth={1.75} className="shrink-0" />
            {!collapsed && <span className="flex-1">{label}</span>}
            {!collapsed && count !== undefined && <span className="text-xs tabular-nums text-faint">{count}</span>}
          </Link>
        ))}
      </nav>

      {!collapsed && apps.length > 0 && (
        <div className="mt-6 min-h-0 flex-1 overflow-y-auto px-2">
          <p className="px-2.5 pb-1.5 text-xs font-medium text-faint">Recent</p>
          {apps.slice(0, 12).map((a) => (
            <Link key={a.id} href={`/apps/${a.id}`}
              className="flex h-8 items-center gap-2.5 rounded-md px-2.5 text-[13px] text-muted transition hover:bg-raised/60 hover:text-fg">
              <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: `hsl(${hueFor(a.id)} 45% 60%)` }} />
              <span className="truncate">{a.name}</span>
            </Link>
          ))}
        </div>
      )}
    </aside>
  );
}

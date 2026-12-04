"use client";
// The editor's "Preview" tab: a toolbar (reload, address bar with a page picker,
// device sizes) over an iframe showing the app's own Vite dev server. Vite hot-reloads
// the iframe whenever the agent saves a file, so changes appear without a refresh.
import { Loader2, Monitor, RotateCw, Smartphone, Tablet } from "lucide-react";
import { useState } from "react";
import { cn } from "@/lib/client";

const DEVICES = {
  desktop: { icon: Monitor, width: "100%" },
  tablet: { icon: Tablet, width: "768px" },
  mobile: { icon: Smartphone, width: "390px" },
};
type Device = keyof typeof DEVICES;

// src/pages/Home.tsx → "/", src/pages/PricingPlans.tsx → "/pricing-plans" (matches the system prompt).
function pagesFrom(files: string[]) {
  const pages = files
    .map((f) => f.match(/^src\/pages\/([A-Za-z0-9]+)\.tsx$/)?.[1])
    .filter((n): n is string => !!n)
    .map((n) => ({
      name: n.replace(/([a-z0-9])([A-Z])/g, "$1 $2"),
      route: n === "Home" ? "/" : "/" + n.replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase(),
    }))
    .sort((a, b) => (a.route === "/" ? -1 : b.route === "/" ? 1 : a.name.localeCompare(b.name)));
  return pages.length ? pages : [{ name: "Home", route: "/" }];
}

export function previewUrl(port: number | null, route = "/") {
  return port ? `http://localhost:${port}/#${route}` : "";
}

type Props = {
  port: number | null; // null until the dev server is up
  files: string[];
  building: boolean; // the first build is running and nothing has been written yet
  route: string; // the page shown, e.g. "/about"
  onRouteChange: (route: string) => void;
};

export function Preview({ port, files, building, route, onRouteChange }: Props) {
  const [device, setDevice] = useState<Device>("desktop");
  const [reloadKey, setReloadKey] = useState(0); // bump to reload the iframe
  const iconBtn = "rounded-md p-1.5 text-faint transition hover:bg-raised hover:text-fg";

  return (
    <>
      <div className="flex h-11 shrink-0 items-center gap-2 border-b border-line px-2.5">
        <button onClick={() => setReloadKey((k) => k + 1)} title="Reload preview" className={iconBtn}>
          <RotateCw size={14} />
        </button>
        {/* Address bar with page picker */}
        <div className="flex h-7 min-w-0 flex-1 items-center gap-2 rounded-md bg-surface px-2.5 text-[12.5px] ring-1 ring-line">
          <span className="truncate text-faint">localhost:{port}<span className="text-muted">/#{route}</span></span>
          <select value={route} onChange={(e) => onRouteChange(e.target.value)}
            className="ml-auto cursor-pointer bg-transparent text-[12.5px] text-fg outline-none">
            {pagesFrom(files).map((p) => <option key={p.route} value={p.route}>{p.name}</option>)}
          </select>
        </div>
        <div className="flex gap-0.5 rounded-md bg-surface p-0.5 ring-1 ring-line">
          {(Object.keys(DEVICES) as Device[]).map((d) => {
            const Icon = DEVICES[d].icon;
            return (
              <button key={d} onClick={() => setDevice(d)} title={d}
                className={cn("grid h-6 w-7 place-items-center rounded transition", device === d ? "bg-raised text-fg" : "text-faint hover:text-fg")}>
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
          {port && <iframe key={reloadKey} src={previewUrl(port, route)} title="Preview" className="h-full w-full" />}
          {/* Cover the blank page until the dev server is up and the agent has written something. */}
          {(building || !port) && (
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
  );
}

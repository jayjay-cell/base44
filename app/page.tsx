"use client";
// Home: a big prompt box. Submitting creates an app, stashes the message, and opens
// the editor, which sends it. Below: recent apps and starter templates.
import { ArrowRight, BarChart3, CalendarDays, Coffee, Dumbbell, Globe, ListChecks, Palette, Rocket, UtensilsCrossed } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { AppCard } from "@/components/AppCard";
import { Composer } from "@/components/Composer";
import { Sidebar } from "@/components/Sidebar";
import type { Attachment, Mode } from "@/lib/chat";
import { cn, nameFromPrompt, type AppSummary, type PendingMessage } from "@/lib/client";

const TEMPLATES = [
  { icon: Coffee, title: "Coffee shop", desc: "Landing page with menu, story and hours", prompt: "Build a landing page for a specialty coffee shop: hero, menu with prices, our story, opening hours and location." },
  { icon: Rocket, title: "SaaS landing", desc: "Hero, features, pricing and FAQ", prompt: "Build a landing page for a SaaS product that helps teams track OKRs: hero, features grid, pricing with 3 tiers, testimonials and FAQ." },
  { icon: Palette, title: "Portfolio", desc: "Personal site for a designer", prompt: "Build a portfolio site for a product designer: intro, selected work grid with case study cards, about page and contact." },
  { icon: UtensilsCrossed, title: "Restaurant", desc: "Menu, reservations and gallery", prompt: "Build a website for an Italian trattoria with a home page, a menu page with categories, and a reservation form." },
  { icon: CalendarDays, title: "Event page", desc: "Conference with speakers and schedule", prompt: "Build a page for a one-day design conference: hero with date and venue, speakers grid, schedule timeline and ticket tiers." },
  { icon: ListChecks, title: "Task tracker", desc: "A working to-do app", prompt: "Build a task tracker app with projects, tasks you can add, complete and delete, filters, and data saved in localStorage." },
  { icon: Dumbbell, title: "Fitness studio", desc: "Classes, coaches and memberships", prompt: "Build a website for a boutique fitness studio: class schedule, coaches, membership plans and a free-trial signup." },
  { icon: BarChart3, title: "Dashboard", desc: "Analytics with charts and tables", prompt: "Build an analytics dashboard for an online store with KPI cards, a revenue chart drawn with SVG, a recent orders table and a sidebar." },
];

export default function HomePage() {
  const router = useRouter();
  const [apps, setApps] = useState<AppSummary[]>([]);
  const [input, setInput] = useState("");
  const [mode, setMode] = useState<Mode>("build");
  const [images, setImages] = useState<Attachment[]>([]);
  const [webSearch, setWebSearch] = useState(false);
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState<"recent" | "templates">("recent");
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    fetch("/api/projects").then((r) => r.json()).then((list: AppSummary[]) => {
      setApps(list);
      if (list.length === 0) setTab("templates");
    });
  }, []);

  async function submit() {
    if (!input.trim() || busy) return;
    setBusy(true);
    const res = await fetch("/api/projects", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: nameFromPrompt(input.trim()), webSearch }),
    });
    const app = await res.json();
    if (!res.ok) {
      setBusy(false);
      return alert(app.error);
    }
    // The editor picks this up and sends it as the first message.
    const pending: PendingMessage = { message: input.trim(), mode, images };
    sessionStorage.setItem(`pending:${app.id}`, JSON.stringify(pending));
    router.push(`/apps/${app.id}`);
  }

  function applyTemplate(prompt: string) {
    setInput(prompt);
    textareaRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    textareaRef.current?.focus();
  }

  return (
    <div className="flex h-screen bg-base">
      <Sidebar apps={apps} />
      <main className="relative flex-1 overflow-y-auto overflow-x-hidden">
        {/* One faint light from the top; that's the only decoration */}
        <div className="pointer-events-none absolute inset-x-0 top-0 h-[420px] bg-[radial-gradient(50%_100%_at_50%_0%,rgba(255,255,255,0.06),transparent)]" />

        <section className="relative mx-auto max-w-2xl px-6 pt-[16vh]">
          <h1 className="text-center text-[44px] font-semibold leading-[1.1] tracking-[-0.035em] text-fg">What will you build?</h1>
          <p className="mt-3 text-center text-[15px] text-muted">Describe an app or website. Forge writes the code and runs it as you chat.</p>

          <div className="mt-9">
            <Composer
              large autoFocus textareaRef={textareaRef}
              value={input} onChange={setInput} onSubmit={submit} busy={busy}
              mode={mode} onModeChange={setMode} images={images} onImagesChange={setImages}
              placeholder="A landing page for a specialty coffee shop…"
            >
              <button type="button" onClick={() => setWebSearch(!webSearch)}
                title="Let the agent look up real facts online. Fixed for the app once created."
                className={cn("flex h-8 items-center gap-1.5 rounded-md px-2.5 text-[13px] transition",
                  webSearch ? "bg-raised text-fg ring-1 ring-line-strong" : "text-faint hover:bg-raised hover:text-fg")}>
                <Globe size={14} strokeWidth={1.75} /> Web search
              </button>
            </Composer>
            <p className={cn("mt-3 text-center text-[13px] text-faint transition-opacity", busy ? "opacity-100" : "opacity-0")}>Creating your app…</p>
          </div>

          <div className="mt-2 flex flex-wrap justify-center gap-2">
            {TEMPLATES.slice(0, 4).map((t) => (
              <button key={t.title} onClick={() => applyTemplate(t.prompt)}
                className="btn-secondary flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[13px]">
                <t.icon size={13} strokeWidth={1.75} /> {t.title}
              </button>
            ))}
          </div>
        </section>

        <section className="relative mx-auto mt-28 max-w-6xl px-8 pb-20">
          <div className="mb-6 flex items-center gap-5 border-b border-line">
            {(["recent", "templates"] as const).map((t) => (
              <button key={t} onClick={() => setTab(t)}
                className={cn("-mb-px border-b pb-3 text-[13px] transition", tab === t ? "border-fg text-fg" : "border-transparent text-faint hover:text-muted")}>
                {t === "recent" ? "Recent apps" : "Templates"}
              </button>
            ))}
            {tab === "recent" && apps.length > 0 && (
              <Link href="/apps" className="mb-3 ml-auto flex items-center gap-1 text-[13px] text-faint transition hover:text-fg">
                View all <ArrowRight size={13} />
              </Link>
            )}
          </div>

          {tab === "recent" ? (
            apps.length ? (
              <div className="grid gap-x-5 gap-y-7 sm:grid-cols-2 lg:grid-cols-4">
                {apps.slice(0, 8).map((a) => <AppCard key={a.id} app={a} />)}
              </div>
            ) : (
              <p className="py-10 text-center text-[13px] text-faint">No apps yet. Describe one above or start from a template.</p>
            )
          ) : (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {TEMPLATES.map((t) => (
                <button key={t.title} onClick={() => applyTemplate(t.prompt)}
                  className="group rounded-lg border border-line bg-surface p-4 text-left transition hover:border-line-strong hover:bg-raised">
                  <span className="grid h-8 w-8 place-items-center rounded-md border border-line text-muted transition group-hover:text-fg">
                    <t.icon size={15} strokeWidth={1.75} />
                  </span>
                  <p className="mt-4 text-[13.5px] font-medium text-fg">{t.title}</p>
                  <p className="mt-1 text-[12.5px] leading-snug text-faint">{t.desc}</p>
                </button>
              ))}
            </div>
          )}
        </section>
      </main>
    </div>
  );
}

"use client";
// The prompt box, used on the home page (large) and in the editor chat (compact):
// text, image attachments (button, paste or drag & drop), Build/Discuss mode, send/stop.
import { ArrowUp, Check, ChevronDown, Hammer, MessagesSquare, Paperclip, Square, X } from "lucide-react";
import { useRef, useState } from "react";
import type { Attachment, Mode } from "@/lib/chat";
import { cn, readImage } from "@/lib/client";

const IMAGE_TYPES = ["image/png", "image/jpeg", "image/gif", "image/webp"];
const MAX_IMAGES = 4;
const MODES = {
  build: { icon: Hammer, label: "Build", hint: "Makes changes to your app" },
  discuss: { icon: MessagesSquare, label: "Discuss", hint: "Talk it through. No file changes" },
} as const;

type Props = {
  value: string;
  onChange: (v: string) => void;
  onSubmit: () => void;
  onStop?: () => void;
  busy: boolean;
  mode: Mode;
  onModeChange: (m: Mode) => void;
  images: Attachment[];
  onImagesChange: (i: Attachment[]) => void;
  placeholder: string;
  large?: boolean;
  autoFocus?: boolean;
  textareaRef?: React.RefObject<HTMLTextAreaElement | null>;
  children?: React.ReactNode; // extra chips next to the attach button
};

export function Composer(p: Props) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const ModeIcon = MODES[p.mode].icon;
  const canSend = !!p.value.trim() && !p.busy;

  async function addFiles(files: FileList | File[]) {
    const picked = [...files].filter((f) => IMAGE_TYPES.includes(f.type));
    if (picked.some((f) => f.size > 5_000_000)) return alert("Images must be under 5 MB.");
    const room = MAX_IMAGES - p.images.length;
    if (picked.length > room) alert(`Up to ${MAX_IMAGES} images per message.`);
    p.onImagesChange([...p.images, ...(await Promise.all(picked.slice(0, room).map(readImage)))]);
  }

  return (
    <div
      className={cn(
        "rounded-xl border border-line bg-surface transition-colors focus-within:border-line-strong",
        p.large ? "p-3.5 shadow-[0_24px_64px_-24px_rgba(0,0,0,0.9)]" : "p-2.5",
      )}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        addFiles(e.dataTransfer.files);
      }}
    >
      {p.images.length > 0 && (
        <div className="mb-2.5 flex flex-wrap gap-2">
          {p.images.map((img, i) => (
            <div key={i} className="group relative">
              <img src={`data:${img.mediaType};base64,${img.data}`} alt="" className="h-14 w-14 rounded-md border border-line object-cover" />
              <button
                type="button"
                onClick={() => p.onImagesChange(p.images.filter((_, j) => j !== i))}
                className="absolute -right-1.5 -top-1.5 rounded-full border border-line-strong bg-base p-0.5 text-fg opacity-0 transition group-hover:opacity-100"
                aria-label="Remove image"
              >
                <X size={11} />
              </button>
            </div>
          ))}
        </div>
      )}

      <textarea
        ref={p.textareaRef}
        autoFocus={p.autoFocus}
        rows={p.large ? 3 : 2}
        value={p.value}
        placeholder={p.placeholder}
        onChange={(e) => p.onChange(e.target.value)}
        // Enter sends, Shift+Enter makes a new line.
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            if (canSend) p.onSubmit();
          }
        }}
        // Paste a screenshot straight into the box.
        onPaste={(e) => {
          if (e.clipboardData.files.length) {
            e.preventDefault();
            addFiles(e.clipboardData.files);
          }
        }}
        className={cn("w-full resize-none bg-transparent px-1 leading-relaxed text-fg outline-none placeholder:text-faint", p.large ? "text-[15px]" : "text-sm")}
      />

      <div className="mt-1.5 flex items-center gap-1.5">
        <button type="button" onClick={() => fileRef.current?.click()} title="Attach images"
          className="grid h-8 w-8 place-items-center rounded-md text-faint transition hover:bg-raised hover:text-fg">
          <Paperclip size={15} strokeWidth={1.75} />
        </button>
        <input ref={fileRef} type="file" accept={IMAGE_TYPES.join(",")} multiple hidden
          onChange={(e) => {
            if (e.target.files) addFiles(e.target.files);
            e.target.value = ""; // allow picking the same file again
          }}
        />
        {p.children}

        {/* Build / Discuss menu */}
        <div className="relative ml-auto">
          <button type="button" onClick={() => setMenuOpen((o) => !o)}
            className="flex h-8 items-center gap-1.5 rounded-md px-2.5 text-[13px] text-muted transition hover:bg-raised hover:text-fg">
            <ModeIcon size={14} strokeWidth={1.75} /> {MODES[p.mode].label} <ChevronDown size={13} className="text-faint" />
          </button>
          {menuOpen && (
            <>
              <div className="fixed inset-0 z-10" onClick={() => setMenuOpen(false)} />
              <div className={cn("absolute right-0 z-20 w-60 rounded-lg border border-line-strong bg-surface p-1 shadow-2xl shadow-black/70",
                p.large ? "top-full mt-1.5" : "bottom-full mb-1.5")}>
                {(Object.keys(MODES) as Mode[]).map((m) => {
                  const { icon: Icon, label, hint } = MODES[m];
                  return (
                    <button key={m} type="button" onClick={() => { p.onModeChange(m); setMenuOpen(false); }}
                      className="flex w-full items-start gap-2.5 rounded-md px-2.5 py-2 text-left transition hover:bg-raised">
                      <Icon size={15} strokeWidth={1.75} className="mt-0.5 text-muted" />
                      <span className="flex-1">
                        <span className="block text-[13px] text-fg">{label}</span>
                        <span className="block text-xs text-faint">{hint}</span>
                      </span>
                      {p.mode === m && <Check size={14} className="mt-0.5 text-fg" />}
                    </button>
                  );
                })}
              </div>
            </>
          )}
        </div>

        {p.busy && p.onStop ? (
          <button type="button" onClick={p.onStop} title="Stop"
            className="btn-primary grid h-8 w-8 place-items-center rounded-full">
            <Square size={10} fill="currentColor" />
          </button>
        ) : (
          <button type="button" onClick={p.onSubmit} disabled={!canSend} title="Send"
            className="btn-primary grid h-8 w-8 place-items-center rounded-full">
            <ArrowUp size={16} strokeWidth={2.25} />
          </button>
        )}
      </div>
    </div>
  );
}

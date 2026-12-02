"use client";

import { useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import {
  Camera,
  Check,
  ChevronDown,
  Loader2,
  LogOut,
  Monitor,
  Moon,
  Plus,
  Sun,
  Trash2,
  Upload,
  X,
  Zap,
} from "lucide-react";
import type { AccountSummary, CollectionOption } from "@/types";
import { formatBytes, getPhotoLimit, getStorageLimit } from "@/lib/constants";
import {
  DISPLAY_NAME_MAX,
  FONTS,
  GEAR_NAME_MAX,
  MAX_CAMERAS,
  MAX_LENSES,
  type FontChoice,
  type Theme,
  type UserSettings,
} from "@/lib/settings-shared";
import { applyFont, applyTheme } from "@/lib/use-theme";
import { openPricingWindow } from "@/lib/ui-events";
import { cn } from "@/lib/utils";

type Status = { kind: "idle" } | { kind: "saving" } | { kind: "saved" } | { kind: "error"; message: string };

const THEME_OPTIONS: { id: Theme; label: string; icon: typeof Sun }[] = [
  { id: "light", label: "Light", icon: Sun },
  { id: "dark", label: "Dark", icon: Moon },
  { id: "system", label: "System", icon: Monitor },
];

/** A tiny page in the theme's colours (System: half light, half dark). */
function ThemeSwatch({ theme }: { theme: Theme }) {
  const page = (dark: boolean) => (
    <span className="flex-1 h-full flex flex-col gap-1 p-1.5" style={{ background: dark ? "#121314" : "#f8f9fa" }}>
      <span className="h-1.5 w-2/3 rounded-sm" style={{ background: dark ? "#ececec" : "#1a1a1a" }} />
      <span className="flex-1 rounded-sm border" style={{ background: dark ? "#1b1c1e" : "#ffffff", borderColor: dark ? "#303236" : "#dee2e6" }} />
    </span>
  );
  return (
    <span className="flex h-10 sm:h-14 rounded-md border border-border/60 overflow-hidden" aria-hidden>
      {theme === "system" ? (
        <>
          {page(false)}
          {page(true)}
        </>
      ) : (
        page(theme === "dark")
      )}
    </span>
  );
}

const LABEL = "block text-[10px] font-bold uppercase tracking-widest text-muted-foreground mb-1.5";
const FIELD =
  "w-full h-10 px-3 text-sm text-foreground border border-border/70 rounded-md bg-background/60 outline-none placeholder:text-muted-foreground/60 focus:border-foreground/50 focus:ring-2 focus:ring-foreground/10 transition-colors";
const BUTTON =
  "inline-flex items-center justify-center gap-1.5 h-9 px-3.5 rounded-full border border-border bg-card text-xs font-semibold text-foreground hover:border-foreground/50 transition-colors disabled:opacity-50 disabled:pointer-events-none";

function Section({ id, title, description, children }: { id: string; title: string; description: string; children: ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className="scroll-mt-[calc(var(--header-h)+1rem)] bg-card border border-border rounded-xl shadow-sm">
      <div className="px-5 sm:px-6 pt-5 pb-4 border-b border-border/60">
        <h2 id={`${id}-title`} className="text-sm font-bold uppercase tracking-widest text-foreground">{title}</h2>
        <p className="text-xs text-muted-foreground mt-1">{description}</p>
      </div>
      <div className="px-5 sm:px-6 py-5 space-y-6">{children}</div>
    </section>
  );
}

/** Cameras or lenses: removable chips plus an "add" field. */
function GearList({
  label,
  items,
  max,
  placeholder,
  onChange,
}: {
  label: string;
  items: string[];
  max: number;
  placeholder: string;
  onChange: (items: string[]) => void;
}) {
  const [input, setInput] = useState("");
  const [error, setError] = useState<string | null>(null);
  const inputId = `add-${label.toLowerCase()}`;

  const add = () => {
    const name = input.replace(/\s+/g, " ").trim();
    if (!name) return;
    if (items.some((x) => x.toLowerCase() === name.toLowerCase())) {
      setError(`"${name}" is already in the list.`);
      return;
    }
    if (items.length >= max) {
      setError(`The list is full (${max}).`);
      return;
    }
    onChange([...items, name]);
    setInput("");
    setError(null);
  };

  return (
    <div className="min-w-0">
      <label htmlFor={inputId} className={LABEL}>
        {label} <span className="font-medium normal-case tracking-normal text-muted-foreground/70">({items.length})</span>
      </label>
      {items.length > 0 ? (
        <ul className="flex flex-wrap gap-1.5 mb-3" aria-label={label}>
          {items.map((item) => (
            <li
              key={item}
              className="inline-flex items-center gap-1 max-w-full pl-3 pr-1 py-1 rounded-full border border-border bg-background/60 text-xs text-foreground"
            >
              <span className="truncate">{item}</span>
              <button
                type="button"
                onClick={() => onChange(items.filter((x) => x !== item))}
                aria-label={`Remove ${item}`}
                className="shrink-0 p-0.5 rounded-full text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
              >
                <X size={12} />
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-xs text-muted-foreground/80 mb-3">None yet.</p>
      )}
      <div className="flex gap-2">
        <input
          id={inputId}
          type="text"
          value={input}
          maxLength={GEAR_NAME_MAX}
          placeholder={placeholder}
          onChange={(e) => {
            setInput(e.target.value);
            setError(null);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              add();
            }
          }}
          className={cn(FIELD, "flex-1 min-w-0 h-9")}
        />
        <button type="button" onClick={add} disabled={!input.trim()} className={BUTTON} aria-label={`Add ${label.toLowerCase().replace(/s$/, "")}`}>
          <Plus size={13} /> Add
        </button>
      </div>
      {error && <p className="text-[11px] text-destructive mt-1.5">{error}</p>}
    </div>
  );
}

/** Square-crops and shrinks a picture to 512 px JPEG in the browser. */
async function toAvatarJpeg(file: File): Promise<Blob> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error("That picture couldn't be opened. Try a JPG or PNG.");
  }
  const side = Math.min(bitmap.width, bitmap.height);
  const size = Math.min(512, side);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Your browser couldn't prepare the picture.");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, size, size);
  ctx.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, size, size);
  bitmap.close();
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.9));
  if (!blob) throw new Error("Your browser couldn't prepare the picture.");
  return blob;
}

export function SettingsClient({
  account,
  settings: initial,
  collections,
  ready,
}: {
  account: AccountSummary;
  settings: UserSettings;
  collections: CollectionOption[];
  /** False until the settings database update has been run. */
  ready: boolean;
}) {
  const router = useRouter();
  const [settings, setSettings] = useState(initial);
  const [status, setStatus] = useState<Status>({ kind: "idle" });
  const [nameInput, setNameInput] = useState(initial.displayName ?? "");
  const [avatarBusy, setAvatarBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const savedTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showSaved = () => {
    setStatus({ kind: "saved" });
    if (savedTimer.current) clearTimeout(savedTimer.current);
    savedTimer.current = setTimeout(() => setStatus({ kind: "idle" }), 2000);
  };

  /** Saves some settings; on failure, puts the previous values back. */
  const save = async (changes: Partial<Omit<UserSettings, "avatarUrl">>, previous: UserSettings) => {
    setStatus({ kind: "saving" });
    try {
      const res = await fetch("/api/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(changes),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Settings couldn't be saved.");
      setSettings(data.settings);
      showSaved();
      router.refresh(); // header, theme and upload window pick up the change
      return true;
    } catch (err) {
      setSettings(previous);
      setStatus({ kind: "error", message: err instanceof Error ? err.message : "Settings couldn't be saved." });
      return false;
    }
  };

  const update = (changes: Partial<Omit<UserSettings, "avatarUrl">>) => {
    const previous = settings;
    setSettings({ ...settings, ...changes });
    return save(changes, previous);
  };

  const chooseTheme = async (theme: Theme) => {
    if (theme === settings.theme) return;
    const before = settings.theme;
    applyTheme(theme);
    if (!(await update({ theme }))) applyTheme(before);
  };

  const chooseFont = async (font: FontChoice) => {
    if (font === settings.font) return;
    const before = settings.font;
    applyFont(font);
    if (!(await update({ font }))) applyFont(before);
  };

  const saveName = () => {
    const name = nameInput.replace(/\s+/g, " ").trim();
    if (name === (settings.displayName ?? "")) return;
    void update({ displayName: name || null });
  };

  const uploadAvatar = async (file: File) => {
    setAvatarBusy(true);
    setStatus({ kind: "saving" });
    try {
      const body = await toAvatarJpeg(file);
      const res = await fetch("/api/settings/avatar", { method: "POST", headers: { "Content-Type": "image/jpeg" }, body });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "The profile photo couldn't be saved.");
      setSettings(data.settings);
      showSaved();
      router.refresh();
    } catch (err) {
      setStatus({ kind: "error", message: err instanceof Error ? err.message : "The profile photo couldn't be saved." });
    } finally {
      setAvatarBusy(false);
    }
  };

  const removeAvatar = async () => {
    setAvatarBusy(true);
    setStatus({ kind: "saving" });
    try {
      const res = await fetch("/api/settings/avatar", { method: "DELETE" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "The profile photo couldn't be removed.");
      setSettings(data.settings);
      showSaved();
      router.refresh();
    } catch (err) {
      setStatus({ kind: "error", message: err instanceof Error ? err.message : "The profile photo couldn't be removed." });
    } finally {
      setAvatarBusy(false);
    }
  };

  const signOut = async () => {
    const { createClient } = await import("@/lib/supabase/client");
    await createClient().auth.signOut();
    router.replace("/");
    router.refresh();
  };

  // The custom photo if there is one, otherwise the Google picture the header uses.
  const avatar = settings.avatarUrl ?? (initial.avatarUrl ? null : account.image);
  const storageLimit = getStorageLimit(account.plan);
  const photoLimit = getPhotoLimit(account.plan);

  return (
    <div className="max-w-3xl mx-auto px-4 md:px-8">
      {!ready && (
        <div role="alert" className="mb-6 p-4 rounded-xl border border-destructive/30 bg-destructive/10 text-sm text-destructive">
          Settings can&apos;t be saved yet: the database update{" "}
          <code className="text-xs">20261204000000_user_settings.sql</code> hasn&apos;t been run in Supabase.
        </div>
      )}

      <nav aria-label="Settings sections" className="flex gap-1.5 overflow-x-auto pb-1 mb-6 -mx-1 px-1">
        {[
          ["profile", "Profile"],
          ["appearance", "Appearance"],
          ["camera-bag", "Camera bag"],
          ["uploads", "Uploads"],
          ["account", "Plan & account"],
        ].map(([id, label]) => (
          <a
            key={id}
            href={`#${id}`}
            className="shrink-0 px-3 py-1.5 rounded-full border border-border/70 bg-card/60 text-[11px] font-semibold text-muted-foreground hover:text-foreground hover:border-foreground/40 transition-colors"
          >
            {label}
          </a>
        ))}
      </nav>

      <div className="space-y-6">
        <Section id="profile" title="Profile" description="How you appear on OddFramed.">
          <div className="flex items-center gap-4 sm:gap-5">
            {avatar ? (
              // eslint-disable-next-line @next/next/no-img-element -- small profile picture (Google or R2)
              <img
                src={avatar}
                alt="Your profile photo"
                width={72}
                height={72}
                referrerPolicy="no-referrer"
                className="h-16 w-16 sm:h-18 sm:w-18 shrink-0 rounded-full object-cover border-2 border-border shadow-sm bg-muted"
              />
            ) : (
              <div className="h-16 w-16 sm:h-18 sm:w-18 shrink-0 rounded-full bg-accent text-foreground flex items-center justify-center font-bold text-2xl border-2 border-border shadow-sm">
                {account.name[0]?.toUpperCase() || "U"}
              </div>
            )}
            <div className="flex flex-wrap gap-2">
              <button type="button" className={BUTTON} disabled={avatarBusy} onClick={() => fileRef.current?.click()}>
                {avatarBusy ? <Loader2 size={13} className="animate-spin" /> : <Upload size={13} />} Change photo
              </button>
              {settings.avatarUrl && (
                <button type="button" className={BUTTON} disabled={avatarBusy} onClick={removeAvatar}>
                  <Trash2 size={13} /> Use Google photo
                </button>
              )}
              <input
                ref={fileRef}
                type="file"
                accept="image/jpeg,image/png,image/webp,image/avif,image/heic"
                className="hidden"
                aria-label="Profile photo file"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  if (file) void uploadAvatar(file);
                }}
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="display-name" className={LABEL}>Display name</label>
              <input
                id="display-name"
                type="text"
                value={nameInput}
                maxLength={DISPLAY_NAME_MAX}
                placeholder={account.name}
                onChange={(e) => setNameInput(e.target.value)}
                onBlur={saveName}
                onKeyDown={(e) => {
                  if (e.key === "Enter") (e.target as HTMLInputElement).blur();
                }}
                className={FIELD}
              />
              <p className="text-[11px] text-muted-foreground mt-1.5">Leave empty to use your Google name.</p>
            </div>
            <div>
              <span className={LABEL}>Email</span>
              <p className="h-10 flex items-center text-sm text-muted-foreground truncate" title={account.email}>{account.email}</p>
              <p className="text-[11px] text-muted-foreground">From your Google account.</p>
            </div>
          </div>
        </Section>

        <Section id="appearance" title="Appearance" description="Light or dark, and the lettering used across the site.">
          <div>
            <span className={LABEL} id="theme-label">Theme</span>
            <div role="radiogroup" aria-labelledby="theme-label" className="grid grid-cols-3 gap-2 sm:gap-3">
              {THEME_OPTIONS.map(({ id, label, icon: Icon }) => {
                const active = settings.theme === id;
                return (
                  <button
                    key={id}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => chooseTheme(id)}
                    className={cn(
                      "group rounded-lg border p-2 sm:p-2.5 text-left transition-colors",
                      active ? "border-foreground ring-1 ring-foreground" : "border-border hover:border-foreground/40",
                    )}
                  >
                    <ThemeSwatch theme={id} />
                    <span className="mt-2 flex items-center gap-1.5 text-xs font-semibold">
                      <Icon size={13} aria-hidden /> {label}
                      {active && <Check size={13} className="ml-auto" aria-hidden />}
                    </span>
                  </button>
                );
              })}
            </div>
            <p className="text-[11px] text-muted-foreground mt-2">System follows your device&apos;s light or dark setting.</p>
          </div>

          <div>
            <span className={LABEL} id="font-label">Site font</span>
            <div role="radiogroup" aria-labelledby="font-label" className="grid grid-cols-1 min-[420px]:grid-cols-2 gap-2 sm:gap-3">
              {FONTS.map((font) => {
                const active = settings.font === font.id;
                return (
                  <button
                    key={font.id}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => chooseFont(font.id)}
                    className={cn(
                      "flex items-center gap-3 rounded-lg border p-3 text-left transition-colors",
                      active ? "border-foreground ring-1 ring-foreground" : "border-border hover:border-foreground/40",
                    )}
                  >
                    <span className="text-3xl leading-none w-12 shrink-0 text-center" style={{ fontFamily: `var(${font.cssVar}), sans-serif` }} aria-hidden>
                      Aa
                    </span>
                    <span className="min-w-0">
                      <span className="flex items-center gap-1.5 text-sm font-semibold" style={{ fontFamily: `var(${font.cssVar}), sans-serif` }}>
                        {font.label}
                        {active && <Check size={13} aria-hidden />}
                      </span>
                      <span className="block text-[11px] text-muted-foreground leading-snug">{font.description}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </Section>

        <Section
          id="camera-bag"
          title="Camera bag"
          description="Offered when you edit a photo. New cameras and lenses from your uploads are added automatically."
        >
          <div className="grid gap-6 md:grid-cols-2">
            <GearList
              label="Cameras"
              items={settings.cameras}
              max={MAX_CAMERAS}
              placeholder="e.g. Fujifilm X-T5"
              onChange={(cameras) => void update({ cameras })}
            />
            <GearList
              label="Lenses"
              items={settings.lenses}
              max={MAX_LENSES}
              placeholder="e.g. XF 35mm F1.4 R"
              onChange={(lenses) => void update({ lenses })}
            />
          </div>
        </Section>

        <Section id="uploads" title="Uploads" description="What happens to new photos.">
          <div>
            <label htmlFor="default-collection" className={LABEL}>Default collection</label>
            <div className="relative sm:max-w-sm">
              <select
                id="default-collection"
                value={settings.defaultCollection ?? ""}
                onChange={(e) => void update({ defaultCollection: e.target.value || null })}
                className={cn(FIELD, "appearance-none pr-9 cursor-pointer")}
              >
                <option value="">New Collection</option>
                {collections.map((c) => (
                  <option key={c.slug} value={c.slug}>
                    {c.title}
                  </option>
                ))}
              </select>
              <ChevronDown size={14} aria-hidden className="absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none text-muted-foreground" />
            </div>
            <p className="text-[11px] text-muted-foreground mt-1.5">Uploading from inside a collection always puts the photos there.</p>
          </div>

          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0">
              <p id="strip-location-label" className="text-sm font-semibold">Remove location from photo files</p>
              <p className="text-xs text-muted-foreground mt-1 leading-relaxed">
                Your map still shows where each photo was taken, but anyone with a photo&apos;s link can&apos;t read the location
                from the file. Camera details and date stay.
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={settings.stripLocation}
              aria-labelledby="strip-location-label"
              onClick={() => void update({ stripLocation: !settings.stripLocation })}
              className={cn(
                "relative shrink-0 mt-0.5 h-6 w-11 rounded-full border transition-colors",
                settings.stripLocation ? "bg-foreground border-foreground" : "bg-muted border-border",
              )}
            >
              <span
                className={cn(
                  "absolute top-0.5 left-0.5 h-4.5 w-4.5 rounded-full shadow-sm transition-transform",
                  settings.stripLocation ? "translate-x-5 bg-background" : "translate-x-0 bg-card border border-border",
                )}
              />
            </button>
          </div>
        </Section>

        <Section id="account" title="Plan & account" description="Your plan, what you've used, and signing out.">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <span className="text-[10px] font-extrabold uppercase tracking-wider px-2 py-0.5 rounded bg-muted text-muted-foreground border border-border">
                {account.plan} plan
              </span>
              <span className="text-xs text-muted-foreground">
                {formatBytes(account.storageUsed)} of {formatBytes(storageLimit)} · {account.photoCount} of {photoLimit.toLocaleString()} photos
              </span>
            </div>
            {account.plan !== "ultra" && (
              <button type="button" className={BUTTON} onClick={openPricingWindow}>
                <Zap size={13} /> See plans
              </button>
            )}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3 pt-5 border-t border-border/60">
            <p className="text-xs text-muted-foreground flex items-center gap-1.5">
              <Camera size={13} aria-hidden /> Signed in with Google as {account.email}
            </p>
            <button type="button" className={cn(BUTTON, "text-destructive hover:border-destructive/50")} onClick={signOut}>
              <LogOut size={13} /> Sign out
            </button>
          </div>
        </Section>
      </div>

      {/* Save status, above the footer */}
      <div
        aria-live="polite"
        className={cn(
          "fixed left-1/2 -translate-x-1/2 bottom-[calc(var(--footer-h)+0.75rem)] z-40 transition-all duration-200",
          status.kind === "idle" ? "opacity-0 translate-y-2 pointer-events-none" : "opacity-100 translate-y-0",
        )}
      >
        <div
          className={cn(
            "flex items-center gap-2 px-4 py-2 rounded-full border shadow-lg text-xs font-semibold max-w-[calc(100vw-2rem)]",
            status.kind === "error" ? "bg-destructive text-destructive-foreground border-destructive" : "bg-card text-foreground border-border",
          )}
        >
          {status.kind === "saving" && <><Loader2 size={13} className="animate-spin" /> Saving…</>}
          {status.kind === "saved" && <><Check size={13} /> Saved</>}
          {status.kind === "error" && (
            <>
              <span className="truncate">{status.message}</span>
              <button type="button" aria-label="Dismiss" onClick={() => setStatus({ kind: "idle" })} className="shrink-0 opacity-80 hover:opacity-100">
                <X size={13} />
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

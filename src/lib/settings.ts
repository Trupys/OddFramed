import "server-only";
import { cache } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { publicUrlFor } from "@/lib/r2";
import { lensName } from "@/lib/lens-name";
import {
  DEFAULT_SETTINGS,
  FONT_IDS,
  MAP_PIN_SIZE_IDS,
  MAX_CAMERAS,
  MAX_LENSES,
  THEMES,
  cleanCardFields,
  cleanGearName,
  uniqueGear,
  type FontChoice,
  type Theme,
  type UserSettings,
} from "@/lib/settings-shared";

/** Row of public.user_settings (supabase/migrations/20261204000000_user_settings.sql; map_card and map_pin_size from later migrations). */
export interface SettingsRow {
  user_id: string;
  display_name: string | null;
  avatar_key: string | null;
  theme: string;
  font: string;
  cameras: string[] | null;
  lenses: string[] | null;
  default_collection: string | null;
  strip_location: boolean | null;
  /** Missing until the map_card migration has been run. */
  map_card?: string[] | null;
  /** Missing until the map_pin_size migration has been run. */
  map_pin_size?: string | null;
  /** When the row last changed: saves that must not overwrite each other check it. */
  updated_at: string;
}

/** True when the settings table doesn't exist yet (migration not run). */
export function isMissingSettingsTable(error: { code?: string; message?: string } | null): boolean {
  return !!error && (error.code === "PGRST205" || error.code === "42P01" || /user_settings/.test(error.message ?? "") && /does not exist|schema cache/.test(error.message ?? ""));
}

let warnedMissingTable = false;

function avatarUrl(key: string | null): string | null {
  if (!key) return null;
  try {
    return publicUrlFor(key);
  } catch {
    return null; // storage not configured
  }
}

export function toSettings(row: SettingsRow | null): UserSettings {
  if (!row) return { ...DEFAULT_SETTINGS };
  return {
    displayName: row.display_name?.trim() || null,
    avatarUrl: avatarUrl(row.avatar_key),
    theme: (THEMES as readonly string[]).includes(row.theme) ? (row.theme as Theme) : DEFAULT_SETTINGS.theme,
    font: (FONT_IDS as string[]).includes(row.font) ? (row.font as FontChoice) : DEFAULT_SETTINGS.font,
    cameras: uniqueGear(row.cameras ?? [], MAX_CAMERAS),
    lenses: uniqueGear((row.lenses ?? []).map((lens) => (typeof lens === "string" ? lensName(lens) : lens)), MAX_LENSES),
    defaultCollection: row.default_collection || null,
    stripLocation: row.strip_location ?? DEFAULT_SETTINGS.stripLocation,
    mapCard: cleanCardFields(row.map_card) ?? DEFAULT_SETTINGS.mapCard,
    mapPinSize: MAP_PIN_SIZE_IDS.find((size) => size === row.map_pin_size) ?? DEFAULT_SETTINGS.mapPinSize,
  };
}

/** The raw settings row (null if the user never saved settings). */
export async function getSettingsRow(supabase: SupabaseClient, userId: string): Promise<SettingsRow | null> {
  const { data, error } = await supabase.from("user_settings").select("*").eq("user_id", userId).maybeSingle();
  if (error) {
    if (isMissingSettingsTable(error)) {
      if (!warnedMissingTable) {
        console.error("Settings table is missing: run supabase/migrations/20261204000000_user_settings.sql. Using defaults.");
        warnedMissingTable = true;
      }
      return null;
    }
    throw new Error(`Could not load settings: ${error.message}`);
  }
  return (data as SettingsRow | null) ?? null;
}

/** The signed-in user's settings, once per request. */
export const getUserSettings = cache(async (userId: string): Promise<UserSettings> => {
  const supabase = await createClient();
  return toSettings(await getSettingsRow(supabase, userId));
});

/** Creates or updates the user's settings row with the given columns. */
export async function saveSettings(supabase: SupabaseClient, userId: string, changes: Partial<Omit<SettingsRow, "user_id">>) {
  const { data, error } = await supabase
    .from("user_settings")
    .upsert({ user_id: userId, ...changes, updated_at: new Date().toISOString() }, { onConflict: "user_id" })
    .select()
    .single();
  if (error) {
    if (isMissingSettingsTable(error)) throw new Error("Settings can't be saved yet: the database update for settings hasn't been run.");
    // A column the database doesn't have yet (a newer migration not run).
    if (error.code === "PGRST204") throw new Error("This setting can't be saved yet: its database update hasn't been run.");
    throw new Error(`Could not save settings: ${error.message}`);
  }
  return data as SettingsRow;
}

/**
 * Adds a camera and/or lens to the user's camera bag if they're new.
 * Called after uploads and photo edits; never fails the upload itself.
 */
export async function addGear(supabase: SupabaseClient, userId: string, gear: { camera?: unknown; lens?: unknown }) {
  const camera = cleanGearName(gear.camera);
  const lens = cleanGearName(typeof gear.lens === "string" ? lensName(gear.lens) : gear.lens);
  if (!camera && !lens) return;
  const has = (list: string[], name: string) => list.some((x) => x.toLowerCase() === name.toLowerCase());
  try {
    // Photos are uploaded a few at a time, so several of these can run at
    // once. Each save only goes through if the bag hasn't changed since it was
    // read (same updated_at); otherwise it reads again. A plain read-then-save
    // let one upload's camera overwrite another's.
    for (let attempt = 0; attempt < 5; attempt++) {
      const row = await getSettingsRow(supabase, userId);
      const cameras = row?.cameras ?? [];
      const lenses = row?.lenses ?? [];
      const newCamera = camera && !has(cameras, camera) && cameras.length < MAX_CAMERAS;
      const newLens = lens && !has(lenses, lens) && lenses.length < MAX_LENSES;
      if (!newCamera && !newLens) return;
      const changes = {
        ...(newCamera ? { cameras: [...cameras, camera] } : {}),
        ...(newLens ? { lenses: [...lenses, lens] } : {}),
        updated_at: new Date().toISOString(),
      };
      if (!row) {
        // No settings row yet: create it, unless another upload just did.
        const { error } = await supabase.from("user_settings").insert({ user_id: userId, ...changes });
        if (!error) return;
        if (error.code === "23505") continue;
        throw new Error(error.message);
      }
      const { data, error } = await supabase
        .from("user_settings")
        .update(changes)
        .eq("user_id", userId)
        .eq("updated_at", row.updated_at)
        .select("user_id");
      if (error) throw new Error(error.message);
      if (data && data.length > 0) return;
    }
    console.error("Could not update the camera bag: it kept changing.");
  } catch (error) {
    console.error("Could not update the camera bag:", error);
  }
}

/** False until the settings migration has been run (Settings shows a notice). */
export const settingsTableReady = cache(async (): Promise<boolean> => {
  const supabase = await createClient();
  const { error } = await supabase.from("user_settings").select("user_id", { count: "exact", head: true }).limit(1);
  if (error && isMissingSettingsTable(error)) return false;
  if (error) throw new Error(`Could not check settings: ${error.message}`);
  return true;
});

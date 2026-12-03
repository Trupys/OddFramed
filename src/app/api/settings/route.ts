import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { errorMessage, getRequestUser, jsonError, readJson } from '@/lib/api';
import { saveSettings, toSettings, type SettingsRow } from '@/lib/settings';
import { DISPLAY_NAME_MAX, FONT_IDS, MAP_CARD_IDS, MAP_PIN_SIZE_IDS, MAX_CAMERAS, MAX_LENSES, THEMES, cleanCardFields, uniqueGear } from '@/lib/settings-shared';
import { slugify } from '@/lib/slug';

const schema = z
  .object({
    displayName: z.string().max(200).nullable(),
    theme: z.enum(THEMES),
    font: z.enum(FONT_IDS as [string, ...string[]]),
    cameras: z.array(z.string()).max(MAX_CAMERAS * 2),
    lenses: z.array(z.string()).max(MAX_LENSES * 2),
    defaultCollection: z.string().max(120).nullable(),
    stripLocation: z.boolean(),
    mapCard: z.array(z.enum(MAP_CARD_IDS as [string, ...string[]])).max(MAP_CARD_IDS.length),
    mapPinSize: z.enum(MAP_PIN_SIZE_IDS as [string, ...string[]]),
  })
  .partial()
  .strict();

/** Saves the fields sent (any subset of the Settings page). */
export async function PATCH(req: NextRequest) {
  try {
    const { supabase, user } = await getRequestUser();
    if (!user) return jsonError(401, 'Unauthorized');

    const parsed = schema.safeParse(await readJson(req));
    if (!parsed.success) return jsonError(400, 'Invalid settings');
    const input = parsed.data;

    const changes: Partial<Omit<SettingsRow, 'user_id'>> = {};
    if (input.displayName !== undefined) {
      const name = (input.displayName ?? '').replace(/\s+/g, ' ').trim();
      if (name.length > DISPLAY_NAME_MAX) return jsonError(400, `Names can be at most ${DISPLAY_NAME_MAX} characters`);
      changes.display_name = name || null;
    }
    if (input.theme !== undefined) changes.theme = input.theme;
    if (input.font !== undefined) changes.font = input.font;
    if (input.cameras !== undefined) changes.cameras = uniqueGear(input.cameras, MAX_CAMERAS);
    if (input.lenses !== undefined) changes.lenses = uniqueGear(input.lenses, MAX_LENSES);
    if (input.defaultCollection !== undefined) {
      changes.default_collection = input.defaultCollection ? slugify(input.defaultCollection) : null;
    }
    if (input.stripLocation !== undefined) changes.strip_location = input.stripLocation;
    if (input.mapCard !== undefined) changes.map_card = cleanCardFields(input.mapCard);
    if (input.mapPinSize !== undefined) changes.map_pin_size = input.mapPinSize;
    if (Object.keys(changes).length === 0) return jsonError(400, 'Nothing to save');

    const row = await saveSettings(supabase, user.id, changes);
    return NextResponse.json({ success: true, settings: toSettings(row) });
  } catch (err) {
    console.error('Settings route error:', err);
    return jsonError(500, errorMessage(err, 'Could not save settings'));
  }
}

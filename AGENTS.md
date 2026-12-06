<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# OddFramed project rules

## Design changes need the owner's approval

The look (fonts, colours, the grey card style, animations) is deliberate. The owner approved a responsive
redesign on 2026-12-02 (square collection cards, sort controls moved out of the header into the pages,
viewer that stacks image above details on narrow screens, header/footer heights from `--header-h` /
`--footer-h` in `globals.css`). Also approved: the sign-in screen with a site preview, the Settings page,
the dark theme and the font choice, the header Upload button, the profile menu layout, the upload window's
drop area, and the photo editor layout. Anything beyond that still needs the owner's OK first.

- Do not change Tailwind classes, `src/app/globals.css`, fonts, colours, spacing, layout or animations without the owner's approval.
- Every screen must work from 320px phones up to wide desktops, including the 800x480 e-paper size and landscape phones (the `wide:` variant in `globals.css`).
- New screens need the owner's approval of the design before they are built.
- Before and after any change, run `npm run test:visual` (desktop, mobile, tablet and e-paper screenshots). Every screenshot must still match. Only update screenshots (`--update-snapshots`) for a change the owner approved, and say which ones changed and why.

## Commands

| Command | What it does |
|---|---|
| `npm run dev` | Dev server on http://localhost:3000 (needs `.env.local`, see `.env.example`) |
| `npm run lint` / `npm run typecheck` | Must both pass with zero errors and warnings |
| `npm run test:visual` | Builds against fixture data; runs the screenshot tests (design) and the end-to-end tests (login, upload, limits, rename, sort, privacy, API safety) |
| `npm run mock:supabase` | Fake Supabase API serving `tests/fixtures` on port 54329 |

## Data

- Supabase tables: `photos` and `collections`. The old `Nuotraukos` table no longer exists.
- Every user sees only their own photos and collections. Pages are rendered per request for the signed-in user (no static caching).
- Reads for pages go through `src/lib/gallery-provider.ts` and `src/lib/account.ts`; writes go through the API routes in `src/app/api/` (upload, photos, collections, stripe). All are server-only and must check the user with `getRequestUser()` / `getSessionUser()`.
- Errors must throw, never return empty data: an empty result looks like "you have no photos".
- Never wrap `cookies()` or `getSessionUser()` in try/catch in pages or layouts: it makes Next.js pre-render logged-in pages as signed out.
- Upload keys must stay inside the user's folder (`isOwnKey()` / `isOwnPendingKey()` in `src/lib/r2.ts`); never trust sizes, keys or URLs sent by the browser. Direct uploads land in `uploads/<user>/` and are moved to `photos/<user>/` only by `/api/upload/commit`.
- Billing: users with a subscription change plans in the Stripe billing portal, never through a second checkout. Webhooks only downgrade when the ending subscription is the user's current one.
- Free accounts per network: `src/lib/signup-guard.ts` (hashed addresses only). Blocked free accounts can browse but not upload.
- Plan limits live in `src/lib/constants.ts` AND in the database (`plan_storage_limit` / `plan_photo_limit`, photo limits last set in `supabase/migrations/20261209000000_free_plan_35_photos.sql`; `plan_collection_limit` from `20261211000000_server_only_photo_rows_and_collection_limits.sql`). Change both together, with a new migration.
- Users can't insert or delete `photos` rows (only update their details): add and remove them with `createAdminClient()` in the API routes, always filtered by the signed-in user's id, and delete the R2 files with them. `insertPhoto()` in `src/lib/photos.ts` does the insert. New collection names go through `checkCollectionRoom()` first; the database also creates a missing collection row when a photo is saved to a new name, within the plan's collection limit, and (`20261212000000_collections_keep_their_photos.sql`) moves a collection's photos along when it is renamed, or to Unsorted when it is deleted.
- Uploaded files are checked by content (`sniffPhoto()` must match the type), never only by name or the browser's type.
- `src/proxy.ts` refuses `/api/` changes from other websites (`Sec-Fetch-Site`, or `Origin` compared with the `Host` header: Next.js may call its own address `localhost`, so never compare with `nextUrl.origin`). Keep the Stripe webhook exempt.
- After-sign-in paths go through `safeNextPath()` (`src/lib/next-path.ts`), which resolves the path like a browser before checking it ("/.//evil.com" becomes "//evil.com").
- Photo files live in Cloudflare R2 (`photos.oddframed.com`). Resized variants come from `src/lib/images.ts`.
- The server only stores JPEG, PNG, WebP, AVIF and GIF. Every other format (HEIC, TIFF, RAW…) is converted to JPEG in the browser (`src/lib/photo-prepare.ts`); metadata is read before conversion (`src/lib/exif.ts`, `src/lib/photo-format.ts`). Test photos for these formats are made by `tests/fixtures/make-photo-formats.py`.
- Server settings are read through `env()` in `src/lib/env.ts` (trims spaces and quotes pasted into a dashboard; falls back to the build-time `NEXT_PUBLIC_…` values).
- The site is hosted on Cloudflare Workers via `@opennextjs/cloudflare` (`wrangler.jsonc`, `open-next.config.ts`; README → "Hosting on Cloudflare"). Server code must run there: no Node-only modules beyond what `nodejs_compat` offers (Stripe uses its fetch client and Web Crypto), no Next.js data cache (`next: { revalidate }`, `unstable_cache`, `'use cache'`: it is read-only there), and never build for Cloudflare in a folder with `.env` files (they get packed into the deployed code).
- User settings (display name, profile photo, theme, font, map card fields, map photo size, camera bag, default collection, location removal) live in `user_settings` (`supabase/migrations/20261204000000_user_settings.sql`; `map_card` from `20261207000000_map_card.sql`, `map_pin_size` from `20261208000000_map_pin_size.sql`), read via `src/lib/settings.ts`, saved via `/api/settings` and `/api/settings/avatar`. Profile photos live in R2 under `avatars/<user>/`. New cameras/lenses from uploads and edits are added with `addGear()`. Before that migration is run, settings show defaults and can't be saved.
- Sign-in methods come from Supabase's public auth settings (`src/lib/auth-methods.ts`): every switched-on provider gets a button, and the Email provider shows the email + password form. Every sign-in ends in `finishSignIn()` (`src/lib/sign-in.ts`, via `/auth/callback` or `/api/auth/finish`), so the free-accounts-per-network check applies to all.
- Theme and font are applied on `<html>` (`data-theme`, `data-font`, class `dark`) in `app/layout.tsx`; use colour tokens (`bg-card`, `text-foreground`, …), never fixed white/black, so both themes work.
- Keep bars fixed at the top or bottom of the screen (header, footer, the Settings bar on phones) opaque `bg-background`: Safari 26 colours its own toolbars from them, and a see-through one gave white bars in dark mode. `theme-color` (set per theme in `app/layout.tsx`) covers older browsers.
- Map styles and the satellite view come from `src/lib/map-style.ts` (`mapStyle()`, `applyMapLook()`). Satellite uses Mapbox's Static Tiles API: the account can't use the Raster Tiles API (`mapbox://mapbox.satellite` tiles fail with 429).
- Photos on the map group only where they would overlap: `GlobeMap.tsx` sets supercluster's radius to the photo size at the current zoom. Don't go back to a fixed radius (a fixed 75 px grouped whole countries). A group whose photos would still overlap at the deepest group zoom opens `PhotoCarousel` instead of zooming. Which collections the map shows is `CollectionFilter` (hidden slugs in localStorage).
- Collection downloads (`/api/collections/[slug]/download`) stream a zip on the server with `client-zip` (pure JavaScript, Zip64), reading each file with `getObject()` from `src/lib/r2.ts`. Never build the whole zip in memory: Workers have 128 MB. The browser can't read photos.oddframed.com itself (no CORS for GET), so zips are not made in the browser.
- Never pass `window.history.state` into `pushState`/`replaceState`: Next.js ignores entries carrying its own state, and its next refresh puts the old address back. Pass only your own state (or `null`).
- The logo is `LogoMark` (`src/components/brand`, drawn in currentColor so it follows the theme); the tab icon follows the chosen theme (`TAB_ICON` in `app/layout.tsx`, files in `public/icons`). `generateMetadata()` lists the icons, which replaces Next.js's `app/icon`/`app/apple-icon` file conventions: add any new icon there. The source files are in the owner's "OddFramed logo" folder.
- Public pages (sitemap, robots.txt, the links between them) come from `PUBLIC_PAGES` in `src/lib/site.ts`; give a new public page `pageMetadata()` and a `LegalPage` with its `title` and `path`. Plans shown in the plans window and on `/pricing` come from `src/lib/plans.ts`.
- Shared pieces: `ConfirmDialog` (a pop-up question; place it inside its window and make the rest `inert`), `Switch`, and `CollectionPicker` (pick a collection or type a new one) in `src/components/ui` and `src/components/upload`.
- `GlobeMap.tsx` keeps the map's view in React state: move it with `jumpTo`/`flyTo` (an instant `fitBounds`/`easeTo` doesn't stick), and read `getBounds()` only after React has re-rendered. Taps on map photos are handled on `pointerup`: Mapbox's double-tap zoom swallows a quick second tap's click.
- The photo grid is laid out in JavaScript columns (`Gallery.tsx`), not CSS multi-column: Safari mis-draws hover effects inside multi-column layouts.
- Schema changes go in `supabase/migrations/` as SQL files.
- Tests and CI never use the real database. They use `tests/mock-supabase.mjs` and `tests/fixtures/`.

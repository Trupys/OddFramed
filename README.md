# OddFramed

Photos placed on a world map (a globe on phones), grouped into collections.

Built with Next.js 16, React 19, Tailwind CSS 4 and Mapbox GL. Data is stored in Supabase and photo files in Cloudflare R2. Hosted on Cloudflare Workers.

## Getting started

1. Install dependencies (Node.js 22 or newer):

   ```bash
   npm install
   ```

2. Copy `.env.example` to `.env.local` and fill in the Supabase and Mapbox values.

3. Start the dev server and open http://localhost:3000:

   ```bash
   npm run dev
   ```

**Project on an iCloud-synced Desktop or Documents folder?** macOS offloads
files to iCloud when the disk gets full, and `node_modules` (tens of
thousands of files) then makes the dev server, builds and installs crawl or
fail. Tell iCloud to skip the generated folders (run once in the project):

```bash
xattr -w 'com.apple.fileprovider.ignore#P' 1 node_modules .next
```

Moving the project to a folder outside iCloud (e.g. `~/Projects`) avoids it entirely.

## How it works

| Page | What it shows |
|---|---|
| `/` | Map of every photo with coordinates. A menu on its top-left corner picks which collections show (remembered on the device). Photos that would cover each other are grouped; a group that zooming in can't separate (taken at one spot) opens as a carousel of cards. A button next to the satellite one takes the map back to where it started. With a mouse the map stays north-up (no turning); phones can still turn it with two fingers. |
| `/collections` | One card per collection that has photos. Pointing at a card shows rename, download and delete: download gives all its original photos as one .zip (`/api/collections/[slug]/download`, made on the server while it downloads, uncompressed, with `client-zip`; it doesn't count against any limit) |
| `/collections/[slug]` | Gallery with search, camera/lens filters and a full-screen viewer (details, download, and a small map of where the photo was taken when you hover its place name, or its coordinates when it has no name). `?photo=<id>` opens one photo |
| `/settings` | Profile, appearance, map card and photo size, camera bag, uploads, plan, data download and account deletion |
| `/about`, `/pricing` | Public pages for visitors and search engines: how it works, and the plans |
| `/privacy`, `/terms` | Public pages, linked from the footer and the sign-in screen |

- Sign-in uses every method switched on in Supabase Auth (Google and others, see below). Each user sees only their own photos, collections and limits. Protected pages send signed-out visitors to `/?next=<page>`, and `/auth/callback` returns them there after signing in.
- `src/lib/gallery-provider.ts` and `src/lib/account.ts` read data for pages; the API routes in `src/app/api/` handle uploads (to Cloudflare R2), edits, deletes, collection renames and Stripe checkout.
- Pages are rendered per request, so new uploads appear immediately.
- Plan limits (photos and storage) are checked by the app and enforced again by the database.
- `src/lib/images.ts` requests smaller versions of photos through Cloudflare Image Transformations, once `NEXT_PUBLIC_IMAGE_RESIZE_HOST` is set.
- Maps (`src/lib/map-style.ts`): every map can switch to satellite photos (the main map remembers the choice on the device). Satellite tiles come from Mapbox's Static Tiles API (`styles/v1/mapbox/satellite-v9/tiles`), because this Mapbox account can't use the Raster Tiles API behind `mapbox://mapbox.satellite`. The map shows country, sea and city names, famous places when zoomed in, and roads from city level (`applyMapLook()`); satellite gets the same names in white. Pointing at a photo on the map shows a card with the photo, its place and date, plus what Settings → Map adds: the title by default; the collection, description, exposure and camera are extras (on touch screens the first tap shows the card, the second opens the photo); Settings → Map also sets how big photos appear, with a preview of both on a piece of the map.
- Settings (`/settings`): profile photo and display name, light/dark/system theme (system by default), site font, what the map's photo card shows, camera bag (cameras and lenses offered in the photo editor, filled automatically from uploads), default collection for uploads, and removing the GPS location from uploaded files (on by default; the map location is still saved).
- Photo formats: JPEG, PNG, WebP, AVIF and GIF are uploaded as they are. HEIC/HEIF, TIFF, JPEG XL, BMP and camera RAW files (DNG, CR2, CR3, NEF, ARW, RAF, ORF, RW2, PEF and more) are converted to a high-quality JPEG in the browser first (`src/lib/photo-prepare.ts`): RAW files use the camera's own embedded preview. Location, date and camera data are read from EXIF (phone lenses like "iPhone 17 Pro back triple camera 6.765mm f/1.78" are named the way the phone does, "iPhone 17 Pro Main camera": `src/lib/lens-name.ts`), Canon CR3 blocks or XMP (`src/lib/exif.ts`, `src/lib/photo-format.ts`). The original RAW/HEIC file is not stored; camera details are written back into the converted JPEG. Some old RAW files (e.g. Canon CRW) only hold a small preview: the upload window says so.
- Every upload also stores an 800 px preview next to the photo (`<key>.thumb.jpg`, column `thumb_key`), used by grids, cards and map pins until Cloudflare resizing is switched on. Place names ("Glenfinnan, United Kingdom") are looked up from the location with Mapbox (`src/lib/geocode.ts`).
- Photos uploaded without a collection go to **Unsorted** (`unsorted`; older photos used `new-collection`).

## Database

Tables read by the site:

- **`photos`**: `id`, `title`, `description`, `public_url`, `latitude`, `longitude`, `collection_slug`, `camera`, `lens`, `aperture`, `shutter_speed`, `iso`, `taken_at`, `created_at`, plus `user_id`, `file_name`, `file_size`, `r2_key`, and optionally `width`, `height`, `focal_length`, `exposure_bias`, `place` and `thumb_key` (the site keeps working without the optional columns).
- **`collections`**: `id`, `slug`, `title`, `description`, `user_id`, `created_at`. Every collection has a row (Unsorted needs none): saving or moving a photo to a new collection name creates it. Each plan has a collection limit besides Unsorted (free 3, Pro 100, Ultra 500: `COLLECTION_LIMITS` in `src/lib/constants.ts` and `plan_collection_limit()` in the database); accounts already above it keep their collections but can't add more.
- Photo rows are added and removed only by the server (with the `service_role` key), together with their files, so a row can't be deleted while its file stays online. Users can still edit their photos' details.
- Uploads are judged by their content as well as their name and type: only real JPEG, PNG, WebP, AVIF and GIF files are kept (`sniffPhoto()`; for direct uploads the first bytes are read back from R2).
- API changes (POST, PATCH, DELETE under `/api/`) sent from another website are refused in `src/proxy.ts` (browsers' `Sec-Fetch-Site` and `Origin` headers), on top of the sign-in cookies not being sent cross-site. The Stripe webhook is exempt (it is signed).

Schema changes live in `supabase/migrations/`. To apply one, paste it into Supabase → SQL Editor, or use the Supabase CLI.

## Tests

```bash
npm run lint
npm run typecheck
npm run test:visual
```

`test:visual` builds the site against the fixture data in `tests/fixtures`, served by a mock Supabase (`tests/mock-supabase.mjs`), so it never touches the real database. It then compares every page with the approved screenshots in `tests/visual/__screenshots__`. This protects the design: any visual change fails the test.

The tests use your installed Google Chrome. To approve an intended visual change, run:

```bash
npm run test:visual -- --update-snapshots
```

CI (`.github/workflows/ci.yml`) runs lint, typecheck and the Cloudflare build on every push and pull request.

## Hosting on Cloudflare

The site runs on Cloudflare Workers as the Worker `oddframed`, built with the OpenNext adapter (`@opennextjs/cloudflare`; settings in `wrangler.jsonc` and `open-next.config.ts`). Pushing to `main` deploys it: Cloudflare Workers Builds builds it from GitHub.

- **Build** (Workers & Pages → oddframed → Settings → Build): build command `npx opennextjs-cloudflare build`, deploy command `npx opennextjs-cloudflare deploy -- --keep-vars`. Under *Build variables and secrets*, add the `NEXT_PUBLIC_…` variables from `.env.example`: they are written into the site when it is built. The server falls back to these same values (`src/lib/env.ts`), so they don't need to be entered twice.
- **Server settings** (Settings → Variables and Secrets): every other variable from `.env.example`, each as type **Secret** (secrets are never shown again and survive every deploy). Paste values without quotes; stray quotes and spaces are removed by the server anyway (`src/lib/env.ts`), because a quoted R2 secret makes every upload fail with "The request signature we calculated does not match".
- **Never build for Cloudflare in a folder with `.env.local`**: the adapter packs every `.env` file into the deployed code. `npm run deploy` / `preview` / `upload` refuse to run there (`scripts/no-local-secrets.mjs`).
- **Logs**: Workers & Pages → oddframed → Logs.
- **Caching**: pages are rendered per request; the few pre-built files (robots.txt, the sitemap, icons) are served from the site's own files. Next.js's data cache is read-only here, so don't use `fetch(…, { next: { revalidate } })`, `unstable_cache` or `'use cache'` without first adding an R2 cache (opennext.js.org/cloudflare/caching).
- **Sign-in refresh**: `src/proxy.ts` runs through the adapter's Node.js middleware support, which the adapter still calls experimental. The end-to-end test "an expired sign-in is renewed on the next page" checks it; run it after updating `@opennextjs/cloudflare` or Next.js.
- **Testing the Cloudflare build locally**: copy the project to a folder without `.env` files, build there with `npx opennextjs-cloudflare build && npx opennextjs-cloudflare populateCache local`, start it with `npx wrangler dev --port 3100` (server settings from a `.dev.vars` file, as in `playwright.config.ts`), and run `BASE_URL=http://127.0.0.1:3100 npm run test:visual`.

The build pre-renders the public pages, so it fails loudly if Supabase can't be reached, rather than publishing an empty site.

## Going live checklist

Things that live outside the code. Do them in this order.

**Supabase**
1. SQL Editor → run each file in `supabase/migrations/` that hasn't been run yet, oldest first. `20261202…_security_and_quotas.sql` closes serious security holes, so it is required. `20261204…_user_settings.sql` is needed for the Settings page (until then settings show defaults and can't be saved). `20261205…_photo_details.sql` adds focal length, exposure, place names and small previews, and renames "New Collection" to "Unsorted". `20261206…_plan_limits.sql` sets the plan limits (free 500 MB / 50 photos, Pro 25 GB / 2,500, Ultra 150 GB / 15,000); until it runs, the database still stops free accounts at 20 photos. `20261207…_map_card.sql` stores what the map's photo card shows; until it runs, the card shows title, exposure and camera (place and date always show), and that setting can't be saved. `20261208…_map_pin_size.sql` stores how big photos appear on the map; until it runs, they show at the medium size and that setting can't be saved. `20261209…_free_plan_35_photos.sql` lowers the free plan to 35 photos; until it runs, the database still lets free accounts keep 50 (the site itself stops them at 35). `20261210…_card_and_theme_defaults.sql` makes the theme follow the device by default, adds the card's collection and description options, and moves cards nobody changed to the new default (title, place and date); until it runs, those two options can't be saved. `20261211…_server_only_photo_rows_and_collection_limits.sql` stops users adding or deleting photo rows straight through Supabase (only the site's server can, together with the files), adds the collection limits (free 3, Pro 100, Ultra 500) and length limits on text; run it after the site version that saves photos through its server is live. Until it runs, the site itself still enforces the collection limits. `20261212…_collections_keep_their_photos.sql` makes a renamed collection take its photos along and moves photos left in a deleted collection to Unsorted (so the collection limit can't be dodged through Supabase's API), only accepts real coordinates, and clears sign-up records older than 90 days every night with pg_cron (it switches pg_cron on; without it they are cleared at sign-in only). `20261213…_storage_based_plans.sql` sets the storage-based plans (Free 1 GB / 100 photos, Pro 50 GB / 10,000 photos, Ultra 250 GB with no photo limit); until it runs, the database still holds accounts to the old, lower limits (Free 500 MB / 35 photos, Pro 25 GB / 2,500, Ultra 150 GB / 15,000) even though the site shows the new ones.
2. Authentication → URL Configuration → add `https://www.oddframed.com/auth/callback` (and `http://localhost:3000/auth/callback` for development) to the redirect URLs.
3. Project Settings → API → copy the `service_role` key into `SUPABASE_SERVICE_ROLE_KEY` on Cloudflare (a Secret). It is secret: never put it in `NEXT_PUBLIC_…` variables. Uploads, deleting photos and collections, and account deletion (Settings → Delete account) need it; without it they say the server isn't set up.
4. Google's consent screen shows your Supabase address (`…supabase.co`) unless you brand it: Google Cloud Console → Google Auth Platform → Branding → app name "OddFramed", logo, home page `https://www.oddframed.com`, privacy policy `https://www.oddframed.com/privacy`, terms `https://www.oddframed.com/terms`, and add `oddframed.com` under authorised domains; then submit for verification. To show `oddframed.com` instead of the Supabase address everywhere, Supabase → Project Settings → Custom Domains (paid add-on) can serve auth from e.g. `auth.oddframed.com`.

**Cloudflare**
1. R2 → `photo-storage` → Settings → Object lifecycle rules → add a rule: prefix `uploads/`, delete objects after 1 day. This removes uploads that were started but never finished, so they can't be used as free storage.
2. Security → WAF → Custom rules → block requests where the hostname is `photos.oddframed.com` and the URI path starts with `/uploads/`. Unfinished uploads are then never publicly reachable.
3. R2 → `photo-storage` → Settings → CORS policy → allow `PUT` from `https://www.oddframed.com` (and `http://localhost:3000`) with header `content-type`. Without this, browsers can't upload directly, and the slower server fallback (max 4 MB per photo) is used.
4. Workers & Pages → oddframed → Settings → Domains & Routes → custom domain `www.oddframed.com`, and Rules → Redirect Rules → send `oddframed.com` to `https://www.oddframed.com` (keeping the path). The free-account limit per network reads the visitor's address from Cloudflare (`CF-Connecting-IP`).
5. Optional, faster pages: Images → Transformations → enable for `oddframed.com`, then set `NEXT_PUBLIC_IMAGE_RESIZE_HOST=photos.oddframed.com`.

**Stripe**
1. Create two recurring Prices (Pro and Ultra) and put their IDs in `STRIPE_PRICE_PRO` / `STRIPE_PRICE_ULTRA`. The amounts must match what the pricing window shows ($3.99 and $9.99 a month).
2. Recommended for a seller in the EU: Settings → Managed Payments → accept the terms, give both products a digital tax code (e.g. `txcd_10103000`, SaaS – personal use), then set `STRIPE_MANAGED_PAYMENTS=true`. Stripe becomes the seller of record and handles VAT, receipts and payment methods. Without it, you are responsible for EU VAT (OSS registration) yourself.
3. Settings → Billing → Customer portal → enable switching between the Pro and Ultra prices and cancelling. Subscribers change or cancel their plan there.
4. Developers → Webhooks → add `https://www.oddframed.com/api/stripe/webhook` with the events `checkout.session.completed`, `customer.subscription.updated` and `customer.subscription.deleted`, and copy its signing secret into `STRIPE_WEBHOOK_SECRET`.
5. Test everything in Stripe test mode first: upgrade, switch Pro ↔ Ultra, cancel, then check the plan in the profile menu.

**More ways to sign in** (the sign-in screen shows each one by itself once it's on):
1. Supabase → Authentication → Sign In / Providers → switch on Apple, GitHub, Microsoft (Azure), Facebook, Discord, X or LinkedIn and paste the keys from that company's developer site. Their callback URL is shown on the same Supabase page.
2. Email and password (shown whenever the Email provider is on). New accounts confirm their address by email, and "Forgot password?" sends a reset link, so:
   - Authentication → Emails → SMTP settings: connect a mail service (e.g. Resend, free for small volumes). Supabase's own mailer only delivers to your project's team, so other people never get their confirmation email until this is done.
   - Authentication → URL Configuration: Site URL `https://www.oddframed.com`, and add `https://www.oddframed.com/auth/callback` to the Redirect URLs.
   - Recommended, so links also work when the email is opened on another device: in Authentication → Emails, change the "Confirm signup" link to `{{ .SiteURL }}/auth/callback?token_hash={{ .TokenHash }}&type=email` and the "Reset password" link to `{{ .SiteURL }}/auth/callback?token_hash={{ .TokenHash }}&type=recovery`.
   - Authentication → Providers → Email: set the minimum password length to 8 and switch on leaked-password protection if your plan has it.

**Free accounts per network**: set `SIGNUP_IP_SECRET` to a long random string. Only a keyed hash of each sign-up address is stored, and it is deleted after 90 days (the privacy page says so).

**Search engines**: the public pages, sitemap and robots.txt come from `PUBLIC_PAGES` in `src/lib/site.ts`; each page sets its title, description and address with `pageMetadata()`, and the home page describes the site, its logo and the free plan as structured data (`homeData()`). To appear well in Google: verify `oddframed.com` in [Google Search Console](https://search.google.com/search-console) (a DNS record in Cloudflare), submit `https://www.oddframed.com/sitemap.xml`, and use URL Inspection → Request indexing on the home page so Google replaces its old description. Google alone decides whether to show sitelinks under the result; clear public pages linked from the home page are what it looks for, and they take a few weeks to appear.

**Privacy and terms**: `/privacy` and `/terms` are plain-language starting points written from what the code really does. They are not legal advice: add your legal name or business details and a contact address, and have them checked before taking payments.

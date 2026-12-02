# OddFramed

Photos placed on a world map (a globe on phones), grouped into collections.

Built with Next.js 16, React 19, Tailwind CSS 4 and Mapbox GL. Data is stored in Supabase and photo files in Cloudflare R2. Hosted on Vercel.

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
| `/` | Map of every photo with coordinates. Nearby photos are clustered. |
| `/collections` | One card per collection that has photos |
| `/collections/[slug]` | Masonry gallery with a full-screen viewer and camera details |

- Sign-in is Google via Supabase Auth. Each user sees only their own photos, collections and limits.
- `src/lib/gallery-provider.ts` and `src/lib/account.ts` read data for pages; the API routes in `src/app/api/` handle uploads (to Cloudflare R2), edits, deletes, collection renames and Stripe checkout.
- Pages are rendered per request, so new uploads appear immediately.
- Plan limits (photos and storage) are checked by the app and enforced again by the database.
- `src/lib/images.ts` requests smaller versions of photos through Cloudflare Image Transformations, once `NEXT_PUBLIC_IMAGE_RESIZE_HOST` is set.
- Settings (`/settings`): profile photo and display name, light/dark/system theme, site font, camera bag (cameras and lenses offered in the photo editor, filled automatically from uploads), default collection for uploads, and removing the GPS location from uploaded files (on by default; the map location is still saved).
- Photo formats: JPEG, PNG, WebP, AVIF and GIF are uploaded as they are. HEIC/HEIF, TIFF, JPEG XL, BMP and camera RAW files (DNG, CR2, CR3, NEF, ARW, RAF, ORF, RW2, PEF and more) are converted to a high-quality JPEG in the browser first (`src/lib/photo-prepare.ts`): RAW files use the camera's own embedded preview. Location, date and camera data are read from EXIF, Canon CR3 blocks or XMP (`src/lib/exif.ts`, `src/lib/photo-format.ts`). The original RAW/HEIC file is not stored.

## Database

Tables read by the site:

- **`photos`**: `id`, `title`, `description`, `public_url`, `latitude`, `longitude`, `collection_slug`, `camera`, `lens`, `aperture`, `shutter_speed`, `iso`, `taken_at`, `created_at`, plus `user_id`, `file_name`, `file_size`, `r2_key`, and optionally `width` and `height`.
- **`collections`**: `id`, `slug`, `title`, `description`, `user_id`, `created_at`.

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

CI (`.github/workflows/ci.yml`) runs lint, typecheck and a build on every push and pull request.

## Deployment

Vercel builds from `main`. Set the variables from `.env.example` in the Vercel project settings. Paste values without quotes; stray quotes and spaces are removed by the server anyway (`src/lib/env.ts`), because a quoted R2 secret makes every upload fail with "The request signature we calculated does not match". The build pre-renders every page, so it fails loudly if Supabase can't be reached, rather than publishing an empty site.

## Going live checklist

Things that live outside the code. Do them in this order.

**Supabase**
1. SQL Editor → run each file in `supabase/migrations/` that hasn't been run yet, oldest first. `20261202…_security_and_quotas.sql` closes serious security holes, so it is required. `20261204…_user_settings.sql` is needed for the Settings page (until then settings show defaults and can't be saved).
2. Authentication → URL Configuration → add `https://www.oddframed.com/auth/callback` (and `http://localhost:3000/auth/callback` for development) to the redirect URLs.
3. Project Settings → API → copy the `service_role` key into `SUPABASE_SERVICE_ROLE_KEY` on Vercel. It is secret: never put it in `NEXT_PUBLIC_…` variables.

**Cloudflare**
1. R2 → `photo-storage` → Settings → Object lifecycle rules → add a rule: prefix `uploads/`, delete objects after 1 day. This removes uploads that were started but never finished, so they can't be used as free storage.
2. Security → WAF → Custom rules → block requests where the hostname is `photos.oddframed.com` and the URI path starts with `/uploads/`. Unfinished uploads are then never publicly reachable.
3. R2 → `photo-storage` → Settings → CORS policy → allow `PUT` from `https://www.oddframed.com` (and `http://localhost:3000`) with header `content-type`. Without this, browsers can't upload directly, and the slower server fallback (max ~4.5 MB per photo on Vercel) is used.
4. DNS → set the `oddframed.com` record to "DNS only" (grey cloud), as Vercel recommends. The free-account limit per network depends on this.
5. Optional, faster pages: Images → Transformations → enable for `oddframed.com`, then set `NEXT_PUBLIC_IMAGE_RESIZE_HOST=photos.oddframed.com`.

**Stripe**
1. Create two recurring Prices (Pro and Ultra) and put their IDs in `STRIPE_PRICE_PRO` / `STRIPE_PRICE_ULTRA`. The amounts must match what the pricing window shows ($4.99 and $14.99).
2. Recommended for a seller in the EU: Settings → Managed Payments → accept the terms, give both products a digital tax code (e.g. `txcd_10103000`, SaaS – personal use), then set `STRIPE_MANAGED_PAYMENTS=true`. Stripe becomes the seller of record and handles VAT, receipts and payment methods. Without it, you are responsible for EU VAT (OSS registration) yourself.
3. Settings → Billing → Customer portal → enable switching between the Pro and Ultra prices and cancelling. Subscribers change or cancel their plan there.
4. Developers → Webhooks → add `https://www.oddframed.com/api/stripe/webhook` with the events `checkout.session.completed`, `customer.subscription.updated` and `customer.subscription.deleted`, and copy its signing secret into `STRIPE_WEBHOOK_SECRET`.
5. Test everything in Stripe test mode first: upgrade, switch Pro ↔ Ultra, cancel, then check the plan in the profile menu.

**More ways to sign in** (the sign-in screen shows each one by itself once it's on):
1. Supabase → Authentication → Sign In / Providers → switch on Apple, GitHub, Microsoft (Azure), Facebook, Discord, X or LinkedIn and paste the keys from that company's developer site. Their callback URL is shown on the same Supabase page.
2. "Email me a link": Supabase → Authentication → Emails → SMTP settings → connect a mail service (e.g. Resend, free for small volumes), then set `EMAIL_SIGN_IN=true` on Vercel. Supabase's own mailer only delivers to your project's team, so don't turn it on before that.

**Free accounts per network**: set `SIGNUP_IP_SECRET` to a long random string. Only a keyed hash of each sign-up address is stored, and it is deleted after 90 days. Mention this in your privacy policy.

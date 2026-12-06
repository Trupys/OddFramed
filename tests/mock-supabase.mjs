// Stand-in for Supabase (REST + Auth) and Cloudflare R2 (S3 API), used by the
// tests and CI so they never touch the real database or bucket. It is stateful:
// uploads, renames and deletes change it until POST /__reset.
//
//   node tests/mock-supabase.mjs
//     Supabase on http://127.0.0.1:54329   (REST, Auth, fixture images)
//     R2 / S3  on http://127.0.0.1:54331   (path style: /<bucket>/<key>)
//
// Logged-in users are simulated with fixed access tokens (see TOKENS below);
// tests put them in the Supabase session cookie.
import { createServer } from "node:http";
import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
import path from "node:path";

const here = path.dirname(fileURLToPath(import.meta.url));
const port = Number(process.env.MOCK_SUPABASE_PORT ?? 54329);
const s3Port = Number(process.env.MOCK_R2_PORT ?? 54331);
const origin = `http://127.0.0.1:${port}`;
const fixtures = JSON.parse(readFileSync(path.join(here, "fixtures/data.json"), "utf8"));

const OWNER_ID = fixtures.users[0].id;
export const TOKENS = {
  "test-access-token-u1": fixtures.users[0].id,
  "test-access-token-u2": fixtures.users[1].id,
};

// ---------------------------------------------------------------- state
let db;
let objects; // R2: "bucket/key" -> { body, contentType }
let logins;
let emails;
/** Refresh tokens used to renew a session, oldest first. */
let refreshes;

function reset() {
  refreshes = [];
  const photos = fixtures.photos.map(({ image, ...row }) => ({
    ...row,
    user_id: OWNER_ID,
    file_name: image,
    r2_key: `photos/${OWNER_ID}/${row.id}_${image}`,
    public_url: `${origin}/images/${image}`,
  }));
  const users = fixtures.users.map((u) => ({
    ...u,
    storage_used: photos.filter((p) => p.user_id === u.id).reduce((sum, p) => sum + (p.file_size || 0), 0),
  }));
  db = {
    users: users.map((u) => ({ free_uploads_blocked: false, ...u })),
    collections: fixtures.collections.map((c) => ({ user_id: OWNER_ID, ...c })),
    photos,
    signup_ips: [],
    // Like the settings migration: existing users start with the cameras and
    // lenses of their photos.
    user_settings: users.map((u) => {
      const mine = photos.filter((p) => p.user_id === u.id);
      const distinct = (field) => [...new Set(mine.map((p) => p[field]).filter(Boolean))].sort();
      return {
        user_id: u.id, display_name: null, avatar_key: null, theme: "light", font: "signature",
        cameras: distinct("camera"), lenses: distinct("lens"), default_collection: null, strip_location: true,
        map_card: ["title", "place", "exposure", "camera"], map_pin_size: "medium",
        updated_at: u.created_at,
      };
    }),
  };
  objects = new Map();
  // Email-and-password logins (email -> { id, password, confirmed }) and the
  // auth emails "sent", so tests can check them. Not tables, so not in REST.
  logins = new Map();
  emails = [];
}
reset();

const isServiceRole = (req) => req.headers.authorization === "Bearer test-service-role-key";

// Collections per plan besides Unsorted (plan_collection_limit in the migrations).
const COLLECTION_LIMITS = { free: 3, pro: 100, ultra: 500 };
const UNSORTED = ["unsorted", "new-collection"];

/** The collection-limit trigger: null when there's room, else the error PostgREST would send. */
function collectionLimit(userId, slug) {
  if (UNSORTED.includes(slug)) return null;
  // Already there: not a new collection (the unique index answers instead).
  if (db.collections.some((c) => c.user_id === userId && c.slug === slug)) return null;
  const plan = db.users.find((u) => u.id === userId)?.plan ?? "free";
  const count = db.collections.filter((c) => c.user_id === userId && !UNSORTED.includes(c.slug)).length;
  if (count < (COLLECTION_LIMITS[plan] ?? COLLECTION_LIMITS.free)) return null;
  return { code: "P0001", message: `Collection limit reached for the ${plan} plan. Upgrade to make more.`, details: null, hint: null };
}

/** The photo trigger: a collection name without a row gets one (through the limit). */
function ensurePhotoCollection(photo) {
  const slug = photo.collection_slug;
  if (!slug || UNSORTED.includes(slug)) return null;
  if (db.collections.some((c) => c.user_id === photo.user_id && c.slug === slug)) return null;
  const refused = collectionLimit(photo.user_id, slug);
  if (refused) return refused;
  const title = slug.split("-").filter(Boolean).map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");
  db.collections.push({ id: randomUUID(), user_id: photo.user_id, title, slug, description: `Collection: ${title}`, created_at: new Date().toISOString() });
  return null;
}

const UNIQUE = { collections: [["user_id", "slug"]], photos: [["r2_key"]], users: [["id"]], signup_ips: [["user_id"]], user_settings: [["user_id"]] };

// ---------------------------------------------------------------- helpers
// Like the live project's password rule: at least 8 characters, with lower
// and upper case letters, a number and a symbol. Answers like Supabase does.
function weakPassword(password) {
  const reasons = [];
  if (password.length < 8) reasons.push("length");
  if (![/[a-z]/, /[A-Z]/, /[0-9]/, /[!@#$%^&*()_+\-=[\]{};'\\:"|<>?,./`~]/].every((rule) => rule.test(password))) reasons.push("characters");
  if (!reasons.length) return null;
  return { code: 422, error_code: "weak_password", msg: "Password should contain at least one character of each: abcdefghijklmnopqrstuvwxyz, ABCDEFGHIJKLMNOPQRSTUVWXYZ, 0123456789, !@#$%^&*()_+-=[]{};'\\:\"|<>?,./`~.", weak_password: { reasons } };
}

function cors(req, res) {
  res.setHeader("access-control-allow-origin", req.headers.origin ?? "*");
  res.setHeader("access-control-allow-credentials", "true");
  res.setHeader("access-control-allow-methods", "GET,POST,PATCH,PUT,DELETE,HEAD,OPTIONS");
  res.setHeader("access-control-allow-headers", req.headers["access-control-request-headers"] ?? "*");
  res.setHeader("access-control-expose-headers", "content-range, etag, content-length, content-type");
}

function send(res, status, body, headers = {}) {
  const isBuffer = Buffer.isBuffer(body);
  if (body !== undefined && !isBuffer && typeof body !== "string") {
    headers["content-type"] ??= "application/json; charset=utf-8";
    body = JSON.stringify(body);
  }
  res.writeHead(status, headers);
  res.end(body);
}

async function readBody(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  return Buffer.concat(chunks);
}

function userFromRequest(req) {
  const auth = req.headers.authorization ?? "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7) : "";
  let id = TOKENS[token];
  if (!id && token.split(".").length === 3) {
    // Unsigned test JWT made by tests/helpers.ts: trust its "sub" claim.
    try {
      id = JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString()).sub;
    } catch {
      id = undefined;
    }
  }
  return id ? db.users.find((u) => u.id === id) ?? null : null;
}

/** A new login, with its profile row (like the on_auth_user_created trigger). */
function newUser(id, email, fullName) {
  const now = new Date().toISOString();
  const user = { id, email, full_name: fullName, avatar_url: null, plan: "free", storage_used: 0, stripe_customer_id: null, stripe_subscription_id: null, free_uploads_blocked: false, created_at: now, updated_at: now };
  db.users.push(user);
  return user;
}

/** A signed-in session for a user, with an unsigned test JWT as its token. */
function session(user) {
  const b64 = (v) => Buffer.from(JSON.stringify(v)).toString("base64url");
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const claims = { sub: user.id, role: "authenticated", aud: "authenticated", exp, email: user.email, user_metadata: { full_name: user.full_name, avatar_url: user.avatar_url } };
  return {
    access_token: `${b64({ alg: "HS256", typ: "JWT" })}.${b64(claims)}.test`,
    token_type: "bearer",
    expires_in: 3600,
    expires_at: exp,
    refresh_token: `refresh-${user.id}`,
    user: authUser(user),
  };
}

function authUser(u) {
  return {
    id: u.id,
    aud: "authenticated",
    role: "authenticated",
    email: u.email,
    app_metadata: { provider: "google", providers: ["google"] },
    user_metadata: { full_name: u.full_name, avatar_url: u.avatar_url },
    created_at: u.created_at,
    updated_at: u.updated_at,
  };
}

// PostgREST filters: col=eq.x, neq, gt, gte, lt, lte, is.null, in.(a,b)
const RESERVED = new Set(["select", "order", "offset", "limit", "columns", "on_conflict"]);
function matches(row, params) {
  for (const [col, expr] of params) {
    if (RESERVED.has(col)) continue;
    const dot = expr.indexOf(".");
    let op = expr.slice(0, dot);
    let value = expr.slice(dot + 1);
    let negate = false;
    if (op === "not") {
      negate = true;
      const d2 = value.indexOf(".");
      op = value.slice(0, d2);
      value = value.slice(d2 + 1);
    }
    const cell = row[col];
    let ok;
    switch (op) {
      case "eq": ok = cell != null && String(cell) === value; break;
      case "neq": ok = cell == null || String(cell) !== value; break;
      case "gt": ok = cell != null && cell > coerce(value); break;
      case "gte": ok = cell != null && cell >= coerce(value); break;
      case "lt": ok = cell != null && cell < coerce(value); break;
      case "lte": ok = cell != null && cell <= coerce(value); break;
      case "is": ok = value === "null" ? cell == null : String(cell) === value; break;
      case "in": ok = value.replace(/^\(|\)$/g, "").split(",").map((v) => v.replace(/^"|"$/g, "")).includes(String(cell)); break;
      default: throw new Error(`mock: unsupported filter operator "${op}"`);
    }
    if (negate ? ok : !ok) return false;
  }
  return true;
}
const coerce = (v) => (v !== "" && !isNaN(Number(v)) ? Number(v) : v);

function applyOrder(rows, order) {
  if (!order) return rows;
  const keys = order.split(",").map((part) => {
    const [col, dir = "asc"] = part.split(".");
    return { col, desc: dir === "desc" };
  });
  return [...rows].sort((a, b) => {
    for (const { col, desc } of keys) {
      const x = a[col], y = b[col];
      if (x === y) continue;
      if (x == null) return 1;
      if (y == null) return -1;
      const cmp = x < y ? -1 : 1;
      return desc ? -cmp : cmp;
    }
    return 0;
  });
}

function violatesUnique(table, candidate, ignore) {
  for (const cols of UNIQUE[table] ?? []) {
    const clash = db[table].find(
      (row) => row !== ignore && cols.every((c) => row[c] != null && row[c] === candidate[c]),
    );
    if (clash) return cols.join(", ");
  }
  return null;
}

function respondRows(req, res, rows, { status = 200, total } = {}) {
  const wantsObject = (req.headers.accept ?? "").includes("application/vnd.pgrst.object+json");
  const headers = {};
  if (total !== undefined) headers["content-range"] = `${rows.length ? 0 : "*"}-${Math.max(rows.length - 1, 0)}/${total}`;
  if (wantsObject) {
    if (rows.length !== 1) {
      return send(res, 406, { code: "PGRST116", message: "JSON object requested, multiple (or no) rows returned", details: `The result contains ${rows.length} rows`, hint: null }, headers);
    }
    return send(res, status, rows[0], headers);
  }
  return send(res, status, rows, headers);
}

// Mirrors the storage_used triggers in supabase/migrations.
function adjustStorage(userId, delta) {
  const user = db.users.find((u) => u.id === userId);
  if (user) user.storage_used = Math.max(0, (user.storage_used || 0) + delta);
}

// ---------------------------------------------------------------- Supabase
async function handleSupabase(req, res) {
  const url = new URL(req.url ?? "/", origin);
  const p = url.pathname;

  if (p === "/health") return send(res, 200, { ok: true });
  if (p === "/__reset" && req.method === "POST") { reset(); return send(res, 200, { ok: true }); }
  if (p === "/__state") return send(res, 200, { ...db, objects: [...objects.keys()], emails, refreshes });
  if (p === "/__seed" && req.method === "POST") {
    const { table, rows } = JSON.parse((await readBody(req)).toString() || "{}");
    db[table].push(...rows);
    return send(res, 200, { ok: true });
  }

  if (p.startsWith("/images/")) {
    const file = path.join(here, "fixtures/images", path.basename(p));
    if (!existsSync(file)) return send(res, 404, { error: "not found" });
    return send(res, 200, readFileSync(file), { "content-type": "image/jpeg", "cache-control": "public, max-age=31536000" });
  }

  // ---- Auth (GoTrue)
  if (p === "/auth/v1/user") {
    const user = userFromRequest(req);
    if (!user) return send(res, 401, { code: 401, error_code: "bad_jwt", msg: "invalid JWT: token is missing or invalid" });
    if (req.method === "PUT") {
      const { password } = JSON.parse((await readBody(req)).toString() || "{}");
      if (typeof password === "string") {
        const weak = weakPassword(password);
        if (weak) return send(res, 422, weak);
        const login = logins.get(user.email) ?? { id: user.id, confirmed: true };
        logins.set(user.email, { ...login, password });
      }
    }
    return send(res, 200, authUser(user));
  }
  if (p === "/auth/v1/logout") return send(res, 204);

  // Admin: delete a login. Like the database cascade, removes the profile,
  // photos, collections, settings and sign-up record with it.
  const adminUser = p.match(/^\/auth\/v1\/admin\/users\/([0-9a-f-]{36})$/);
  if (adminUser && (req.method === "GET" || req.method === "DELETE")) {
    if (req.headers.authorization !== "Bearer test-service-role-key") return send(res, 403, { code: 403, msg: "not admin" });
    const id = adminUser[1];
    const found = db.users.find((u) => u.id === id);
    if (!found) return send(res, 404, { code: 404, error_code: "user_not_found", msg: "User not found" });
    if (req.method === "GET") return send(res, 200, authUser(found));
    db.users = db.users.filter((u) => u.id !== id);
    for (const table of ["photos", "collections", "user_settings", "signup_ips"]) db[table] = db[table].filter((row) => row.user_id !== id);
    return send(res, 200, {});
  }

  // Sign-in methods switched on (the sign-in screen shows a button for each).
  if (p === "/auth/v1/settings") {
    return send(res, 200, { external: { google: true, apple: true, github: true, email: true, phone: false }, disable_signup: false, mailer_autoconfirm: false });
  }
  // Email and password, with email confirmation on (like the live project).
  if (p === "/auth/v1/signup" && req.method === "POST") {
    const { email, password } = JSON.parse((await readBody(req)).toString() || "{}");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email ?? "")) return send(res, 400, { code: 400, error_code: "validation_failed", msg: "Unable to validate email address: invalid format" });
    const weak = weakPassword(password ?? "");
    if (weak) return send(res, 422, weak);
    if (email.endsWith("@not-on-the-team.example")) {
      return send(res, 400, { code: 400, error_code: "email_address_not_authorized", msg: `Email address "${email}" cannot be used as it is not authorized` });
    }
    if (logins.has(email) || db.users.some((u) => u.email === email)) {
      // Supabase answers the same as for a new address, so nobody can probe for accounts.
      return send(res, 200, { id: randomUUID(), aud: "authenticated", role: "", email, identities: [], user_metadata: {}, app_metadata: {}, created_at: new Date().toISOString() });
    }
    const user = newUser(randomUUID(), email, null);
    logins.set(email, { id: user.id, password, confirmed: false });
    emails.push({ type: "signup", email, redirect_to: url.searchParams.get("redirect_to"), token_hash: randomUUID() });
    return send(res, 200, { ...authUser(user), identities: [{ provider: "email" }] });
  }
  if (p === "/auth/v1/token" && url.searchParams.get("grant_type") === "password") {
    const { email, password } = JSON.parse((await readBody(req)).toString() || "{}");
    const login = logins.get(email);
    if (!login || login.password !== password) return send(res, 400, { code: 400, error_code: "invalid_credentials", msg: "Invalid login credentials" });
    if (!login.confirmed) return send(res, 400, { code: 400, error_code: "email_not_confirmed", msg: "Email not confirmed" });
    return send(res, 200, session(db.users.find((u) => u.id === login.id)));
  }
  if ((p === "/auth/v1/recover" || p === "/auth/v1/resend") && req.method === "POST") {
    const body = JSON.parse((await readBody(req)).toString() || "{}");
    emails.push({ type: p.endsWith("recover") ? "recovery" : body.type, email: body.email, redirect_to: url.searchParams.get("redirect_to"), token_hash: randomUUID() });
    return send(res, 200, {});
  }
  // The link in one of those emails (as a token_hash link to /auth/callback).
  if (p === "/auth/v1/verify" && req.method === "POST") {
    const { token_hash, type } = JSON.parse((await readBody(req)).toString() || "{}");
    const sent = emails.find((e) => e.token_hash === token_hash && (e.type === type || (e.type === "signup" && type === "email")));
    const user = sent && db.users.find((u) => u.email === sent.email);
    if (!user) return send(res, 403, { code: 403, error_code: "otp_expired", msg: "Email link is invalid or has expired" });
    const login = logins.get(user.email);
    if (login) login.confirmed = true;
    return send(res, 200, session(user));
  }

  // An expired session renewed with its refresh token ("refresh-<user id>").
  if (p === "/auth/v1/token" && url.searchParams.get("grant_type") === "refresh_token") {
    const { refresh_token } = JSON.parse((await readBody(req)).toString() || "{}");
    const user = db.users.find((u) => refresh_token === `refresh-${u.id}`);
    if (!user) return send(res, 400, { code: 400, error_code: "refresh_token_not_found", msg: "Invalid Refresh Token: Refresh Token Not Found" });
    refreshes.push(refresh_token);
    return send(res, 200, session(user));
  }

  // Google sign-in finishing: "newuser-<n>" codes create a brand-new account
  // (like the on_auth_user_created trigger), any other code is rejected.
  if (p === "/auth/v1/token" && url.searchParams.get("grant_type") === "pkce") {
    const { auth_code, code_verifier } = JSON.parse((await readBody(req)).toString() || "{}");
    const match = /^newuser-(\d{1,6})$/.exec(auth_code ?? "");
    if (!code_verifier || !match) return send(res, 400, { code: 400, error_code: "bad_code_verifier", msg: "invalid flow state" });
    const id = `33333333-3333-4333-8333-${match[1].padStart(12, "0")}`;
    const user = db.users.find((u) => u.id === id) ?? newUser(id, `newuser${match[1]}@example.com`, `New User ${match[1]}`);
    return send(res, 200, session(user));
  }
  if (p.startsWith("/auth/v1/")) return send(res, 400, { code: 400, error_code: "not_supported_in_mock", msg: "not supported by the mock" });

  // ---- RPC used by the pre-fix code (storage counter)
  if (p === "/rest/v1/rpc/increment_user_storage") {
    const { p_user_id, p_bytes } = JSON.parse((await readBody(req)).toString() || "{}");
    adjustStorage(p_user_id, Number(p_bytes) || 0);
    return send(res, 204);
  }

  const match = p.match(/^\/rest\/v1\/([A-Za-z_]+)$/);
  if (!match) return send(res, 404, { error: "not found" });
  const table = match[1];
  if (!db[table]) {
    return send(res, 404, { code: "PGRST205", message: `Could not find the table 'public.${table}' in the schema cache` });
  }

  const params = [...url.searchParams.entries()];
  const prefer = req.headers.prefer ?? "";
  const returnRows = prefer.includes("return=representation");
  const filtered = () => db[table].filter((row) => matches(row, params));

  if (req.method === "GET" || req.method === "HEAD") {
    let rows = applyOrder(filtered(), url.searchParams.get("order"));
    const total = prefer.includes("count=") ? rows.length : undefined;
    const offset = Number(url.searchParams.get("offset") ?? 0);
    const limit = url.searchParams.has("limit") ? Number(url.searchParams.get("limit")) : rows.length;
    rows = rows.slice(offset, offset + limit);
    if (req.method === "HEAD") {
      const headers = {};
      if (total !== undefined) headers["content-range"] = `*/${total}`;
      return send(res, 200, undefined, headers);
    }
    return respondRows(req, res, rows, { total });
  }

  // Like supabase/migrations/20261211…: only the server (service role) adds
  // or removes photo rows.
  if (table === "photos" && (req.method === "POST" || req.method === "DELETE") && !isServiceRole(req)) {
    return send(res, 403, { code: "42501", message: "permission denied for table photos", details: null, hint: null });
  }

  if (req.method === "POST") {
    const body = JSON.parse((await readBody(req)).toString() || "null");
    const inserted = [];
    for (const input of Array.isArray(body) ? body : [body]) {
      const row = { id: randomUUID(), created_at: new Date().toISOString(), ...input };
      // Like the database triggers: collection limits, and a row for every collection a photo names.
      const refused = table === "collections" ? collectionLimit(row.user_id, row.slug) : table === "photos" ? ensurePhotoCollection(row) : null;
      if (refused) return send(res, 400, refused);
      const clash = violatesUnique(table, row);
      if (clash && prefer.includes("resolution=ignore-duplicates")) continue;
      if (clash && prefer.includes("resolution=merge-duplicates")) {
        // Upsert: update the existing row with the columns sent.
        const cols = UNIQUE[table].find((c) => c.join(", ") === clash);
        const existing = db[table].find((r) => cols.every((c) => r[c] === row[c]));
        Object.assign(existing, input);
        inserted.push(existing);
        continue;
      }
      if (clash) return send(res, 409, { code: "23505", message: `duplicate key value violates unique constraint (${clash})`, details: null, hint: null });
      db[table].push(row);
      if (table === "photos") adjustStorage(row.user_id, Number(row.file_size) || 0);
      inserted.push(row);
    }
    return returnRows ? respondRows(req, res, inserted, { status: 201 }) : send(res, 201);
  }

  if (req.method === "PATCH") {
    const changes = JSON.parse((await readBody(req)).toString() || "{}");
    const rows = filtered();
    for (const row of rows) {
      const clash = violatesUnique(table, { ...row, ...changes }, row);
      if (clash) return send(res, 409, { code: "23505", message: `duplicate key value violates unique constraint (${clash})`, details: null, hint: null });
    }
    if (table === "photos" && "collection_slug" in changes) {
      for (const row of rows) {
        if (row.collection_slug === changes.collection_slug) continue;
        const refused = ensurePhotoCollection({ ...row, ...changes });
        if (refused) return send(res, 400, refused);
      }
    }
    // Like supabase/migrations/20261212…: a renamed collection takes its photos along.
    const renamed = table === "collections" && "slug" in changes ? rows.filter((row) => row.slug !== changes.slug).map((row) => ({ user_id: row.user_id, slug: row.slug })) : [];
    rows.forEach((row) => Object.assign(row, changes));
    for (const old of renamed) {
      db.photos.filter((p) => p.user_id === old.user_id && p.collection_slug === old.slug).forEach((p) => (p.collection_slug = changes.slug));
    }
    return returnRows ? respondRows(req, res, rows) : send(res, 204);
  }

  if (req.method === "DELETE") {
    const rows = filtered();
    db[table] = db[table].filter((row) => !rows.includes(row));
    if (table === "photos") rows.forEach((row) => adjustStorage(row.user_id, -(Number(row.file_size) || 0)));
    // Like supabase/migrations/20261212…: photos left in a deleted collection go to Unsorted.
    if (table === "collections") {
      for (const old of rows.filter((row) => !UNSORTED.includes(row.slug))) {
        db.photos.filter((p) => p.user_id === old.user_id && p.collection_slug === old.slug).forEach((p) => (p.collection_slug = "unsorted"));
      }
    }
    return returnRows ? respondRows(req, res, rows) : send(res, 204);
  }

  return send(res, 405, { error: "method not allowed" });
}

// ---------------------------------------------------------------- R2 (S3)
async function handleS3(req, res) {
  const url = new URL(req.url ?? "/", `http://127.0.0.1:${s3Port}`);
  const key = decodeURIComponent(url.pathname.slice(1)); // "bucket/photos/..."
  const xmlError = (status, code) =>
    send(res, status, `<?xml version="1.0" encoding="UTF-8"?><Error><Code>${code}</Code></Error>`, { "content-type": "application/xml" });

  // Bucket-level requests come as /<bucket> or /<bucket>/.
  const bucket = key.replace(/\/+$/, "");
  // ListObjectsV2: GET /<bucket>?list-type=2&prefix=...
  if (req.method === "GET" && url.searchParams.get("list-type") === "2") {
    const prefix = `${bucket}/${url.searchParams.get("prefix") ?? ""}`;
    const found = [...objects.entries()].filter(([k]) => k.startsWith(prefix));
    const contents = found
      .map(([k, o]) => `<Contents><Key>${escapeXml(k.slice(bucket.length + 1))}</Key><Size>${o.body.length}</Size></Contents>`)
      .join("");
    return send(
      res,
      200,
      `<?xml version="1.0" encoding="UTF-8"?><ListBucketResult xmlns="http://s3.amazonaws.com/doc/2006-03-01/"><Name>${escapeXml(bucket)}</Name><Prefix>${escapeXml(url.searchParams.get("prefix") ?? "")}</Prefix><KeyCount>${found.length}</KeyCount><MaxKeys>1000</MaxKeys><IsTruncated>false</IsTruncated>${contents}</ListBucketResult>`,
      { "content-type": "application/xml" },
    );
  }
  // DeleteObjects: POST /<bucket>?delete with <Delete><Object><Key>…</Key></Object>…</Delete>
  if (req.method === "POST" && url.searchParams.has("delete")) {
    const body = (await readBody(req)).toString();
    const keys = [...body.matchAll(/<Key>([\s\S]*?)<\/Key>/g)].map((m) => unescapeXml(m[1]));
    for (const k of keys) objects.delete(`${bucket}/${k}`);
    return send(res, 200, `<?xml version="1.0" encoding="UTF-8"?><DeleteResult xmlns="http://s3.amazonaws.com/doc/2006-03-01/"></DeleteResult>`, { "content-type": "application/xml" });
  }

  if (req.method === "PUT" && req.headers["x-amz-copy-source"]) {
    const source = decodeURIComponent(String(req.headers["x-amz-copy-source"]).replace(/^\//, ""));
    const original = objects.get(source);
    if (!original) return xmlError(404, "NoSuchKey");
    objects.set(key, { ...original });
    return send(res, 200, `<?xml version="1.0" encoding="UTF-8"?><CopyObjectResult><ETag>"${original.body.length}"</ETag></CopyObjectResult>`, { "content-type": "application/xml" });
  }
  if (req.method === "PUT") {
    const body = await readBody(req);
    objects.set(key, { body, contentType: req.headers["content-type"] ?? "application/octet-stream" });
    return send(res, 200, "", { etag: `"${body.length}"` });
  }
  const object = objects.get(key);
  if (req.method === "HEAD") {
    if (!object) return send(res, 404);
    return send(res, 200, undefined, { "content-length": String(object.body.length), "content-type": object.contentType, etag: `"${object.body.length}"` });
  }
  if (req.method === "GET") {
    if (!object) return xmlError(404, "NoSuchKey");
    const range = /^bytes=(\d+)-(\d+)$/.exec(String(req.headers.range ?? ""));
    if (range) {
      const start = Number(range[1]);
      const end = Math.min(Number(range[2]), object.body.length - 1);
      return send(res, 206, object.body.subarray(start, end + 1), {
        "content-type": object.contentType,
        "content-range": `bytes ${start}-${end}/${object.body.length}`,
      });
    }
    return send(res, 200, object.body, { "content-type": object.contentType });
  }
  if (req.method === "DELETE") {
    objects.delete(key);
    return send(res, 204);
  }
  return xmlError(405, "MethodNotAllowed");
}

function escapeXml(text) {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}
function unescapeXml(text) {
  return text.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");
}

function serve(handler) {
  return async (req, res) => {
    cors(req, res);
    if (req.method === "OPTIONS") return send(res, 204);
    try {
      await handler(req, res);
    } catch (err) {
      console.error(err);
      send(res, 500, { message: String(err) });
    }
  };
}

createServer(serve(handleSupabase)).listen(port, "127.0.0.1", () => console.log(`mock supabase on ${origin}`));
createServer(serve(handleS3)).listen(s3Port, "127.0.0.1", () => console.log(`mock r2 on http://127.0.0.1:${s3Port}`));

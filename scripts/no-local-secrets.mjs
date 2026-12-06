// Stops a Cloudflare build that would pack this computer's secrets into the site.
//
// The Cloudflare build bundles every .env file it finds (.env, .env.local,
// .env.production…) into the deployed code. Deploys run on Cloudflare Workers
// Builds, from GitHub, where none of them exist; settings live in the
// Cloudflare dashboard. See README → "Hosting on Cloudflare".
import { readdirSync } from "node:fs";

const found = readdirSync(".").filter((name) => /^\.env($|\.)/.test(name) && name !== ".env.example");
if (found.length) {
  console.error(
    `Not building for Cloudflare here: ${found.join(", ")} would be packed into the site.\n` +
      "Deploy by pushing to main (Cloudflare builds it), or build from a copy without these files.",
  );
  process.exit(1);
}

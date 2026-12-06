import "server-only";
import Stripe from "stripe";
import { env } from "@/lib/env";

export type PaidPlan = "pro" | "ultra";

/** Stripe Price IDs per plan, from the Stripe dashboard. */
export function priceIdFor(plan: PaidPlan): string | undefined {
  return plan === "pro" ? env("STRIPE_PRICE_PRO") : env("STRIPE_PRICE_ULTRA");
}

export function planForPriceId(priceId: string | undefined): PaidPlan | null {
  if (!priceId) return null;
  if (priceId === env("STRIPE_PRICE_PRO")) return "pro";
  if (priceId === env("STRIPE_PRICE_ULTRA")) return "ultra";
  return null;
}

export function isPaidPlan(value: unknown): value is PaidPlan {
  return value === "pro" || value === "ultra";
}

/** True when payments are fully configured. */
export function isStripeConfigured(): boolean {
  return Boolean(env("STRIPE_SECRET_KEY") && env("STRIPE_PRICE_PRO") && env("STRIPE_PRICE_ULTRA"));
}

/**
 * True when people can actually pay: Stripe keys and prices, the webhook
 * secret (so a payment changes the plan) and the service-role key (so the
 * server may write the plan). Until then the pricing window says "Coming soon".
 */
export function paymentsAvailable(): boolean {
  return (
    isStripeConfigured() &&
    Boolean(env("STRIPE_WEBHOOK_SECRET")) &&
    Boolean(env("NEXT_PUBLIC_SUPABASE_URL") && env("SUPABASE_SERVICE_ROLE_KEY"))
  );
}

/**
 * Stripe Managed Payments: Stripe becomes the merchant of record and handles
 * VAT/sales tax, receipts and payment methods. Turn on with
 * STRIPE_MANAGED_PAYMENTS=true after accepting its terms in the Stripe
 * dashboard (Settings → Managed Payments) and giving both products a digital
 * tax code (e.g. txcd_10103000, SaaS - personal use).
 */
export function managedPaymentsEnabled(): boolean {
  return env("STRIPE_MANAGED_PAYMENTS") === "true";
}

let stripe: Stripe | null = null;

// Stripe talks over fetch and checks signatures with Web Crypto: the site runs
// on Cloudflare Workers, which have neither Node's https module nor its
// synchronous crypto (both also work on Node).
const httpClient = Stripe.createFetchHttpClient();
const cryptoProvider = Stripe.createSubtleCryptoProvider();

export function getStripe(): Stripe {
  const key = env("STRIPE_SECRET_KEY");
  if (!key) throw new Error("Payments are not configured (STRIPE_SECRET_KEY).");
  stripe ??= new Stripe(key, { typescript: true, httpClient });
  return stripe;
}

/**
 * Verifies a webhook's signature and parses it. Needs only the webhook
 * secret (no API call is made), so it works even before the API key is set.
 */
export async function verifyWebhook(body: string, signature: string, secret: string): Promise<Stripe.Event> {
  const verifier = new Stripe(env("STRIPE_SECRET_KEY") || "sk_webhook_verification_only", { typescript: true, httpClient });
  return verifier.webhooks.constructEventAsync(body, signature, secret, undefined, cryptoProvider);
}

import Link from "next/link";
import { LegalPage, type LegalSection } from "@/components/legal/LegalPage";
import { pageMetadata } from "@/lib/site";
import { FREE_PLAN_NOTE, PLANS } from "@/lib/plans";
import { paymentsAvailable } from "@/lib/stripe";
import { getSessionUser } from "@/lib/supabase/server";

export const metadata = pageMetadata({
  title: "Plans",
  description: `OddFramed plans. ${FREE_PLAN_NOTE} Pro and Ultra give you more storage, photos and collections.`,
  path: "/pricing",
});

export default async function PricingPage() {
  const user = await getSessionUser();
  const paymentsEnabled = paymentsAvailable();

  const plans: LegalSection[] = PLANS.map((plan) => ({
    title: `${plan.name} · ${plan.price}${plan.period === "forever" ? "" : ` ${plan.period}`}`,
    body: (
      <>
        <p>
          {plan.description}: <strong>{plan.storage}</strong> and <strong>{plan.photos.toLowerCase()}</strong>.
          {plan.id !== "free" && !paymentsEnabled && <> Coming soon.</>}
        </p>
        <ul>
          {plan.features.map((feature) => (
            <li key={feature}>{feature}</li>
          ))}
        </ul>
      </>
    ),
  }));

  return (
    <LegalPage
      title="OddFramed plans"
      path="/pricing"
      label="Plans"
      intro={
        <p>
          Start free, no card needed. When you need more room for your photos, Pro and Ultra give you more storage, more
          photos and more collections.{" "}
          {user ? (
            <>
              You can change your plan in <Link href="/settings#account" className="underline underline-offset-2">Settings</Link>.
            </>
          ) : (
            <Link href="/" className="underline underline-offset-2">Create your free account</Link>
          )}
        </p>
      }
      sections={[
        ...plans,
        {
          title: "Good to know",
          body: (
            <ul>
              <li>Every plan has the same features: only the storage and the number of photos and collections differ.</li>
              <li>Paid plans are monthly and can be cancelled at any time.</li>
              <li>
                At your plan&apos;s limit, everything stays on your map; new uploads wait until you make room or change
                plan.
              </li>
              <li>
                Questions about your data? See the <Link href="/privacy">Privacy Policy</Link>.
              </li>
            </ul>
          ),
        },
      ]}
    />
  );
}

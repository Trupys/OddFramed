import Link from "next/link";
import { INSTAGRAM_URL, LegalPage } from "@/components/legal/LegalPage";
import { pageMetadata } from "@/lib/site";

export const metadata = pageMetadata({
  title: "Terms",
  description: "The rules for using OddFramed, in plain words.",
  path: "/terms",
});

export default function TermsPage() {
  return (
    <LegalPage
      title="Terms"
      path="/terms"
      updated="6 December 2026"
      intro={
        <p>
          These are the rules for using OddFramed, in plain words. By creating an account or signing in, you agree to
          them and to the <Link href="/privacy" className="underline underline-offset-2">Privacy Policy</Link>.
        </p>
      }
      sections={[
        {
          title: "Your photos stay yours",
          body: (
            <p>
              You keep every right to what you upload. You only allow OddFramed to store your photos, make smaller
              previews of them and show them to you, for as long as they are in your account.
            </p>
          ),
        },
        {
          title: "What you can upload",
          body: (
            <>
              <p>Only photos you have the right to upload. Please don&apos;t upload anything that:</p>
              <ul>
                <li>is illegal, or breaks someone else&apos;s copyright or privacy;</li>
                <li>sexualises minors, or shows abuse or violence against real people;</li>
                <li>contains malware, or is meant to harm the service or other people.</li>
              </ul>
              <p>Accounts that break these rules may be suspended or deleted.</p>
            </>
          ),
        },
        {
          title: "Your account",
          body: (
            <ul>
              <li>You must be at least 14 years old to create an account.</li>
              <li>Keep your sign-in safe; you are responsible for what happens in your account.</li>
              <li>
                One free account per person. Each plan has limits on storage, photos and collections, listed on the{" "}
                <Link href="/pricing">Plans</Link> page.
              </li>
              <li>You can delete your account at any time in Settings → Plan &amp; account.</li>
            </ul>
          ),
        },
        {
          title: "Plans",
          body: (
            <p>
              The free plan costs nothing. Paid plans are not on sale yet; when they open, their prices and what they
              include will be shown before you pay, and you will be able to cancel at any time.
            </p>
          ),
        },
        {
          title: "Keep your own copies",
          body: (
            <p>
              OddFramed is looked after carefully, but it is a small service provided as it is, without guarantees.
              Please keep your original files somewhere else too.
            </p>
          ),
        },
        {
          title: "Changes and contact",
          body: (
            <p>
              When these terms change, the date at the top changes too. Questions: message <a href={INSTAGRAM_URL} target="_blank" rel="noopener noreferrer">@oddframed on Instagram</a>.
            </p>
          ),
        },
      ]}
    />
  );
}

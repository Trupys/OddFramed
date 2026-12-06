import Link from "next/link";
import { INSTAGRAM_URL, LegalPage } from "@/components/legal/LegalPage";
import { pageMetadata } from "@/lib/site";

export const metadata = pageMetadata({
  title: "Privacy",
  description: "What OddFramed stores, why, who helps run it, and how to download or delete your data.",
  path: "/privacy",
});

export default function PrivacyPage() {
  return (
    <LegalPage
      title="Privacy"
      path="/privacy"
      updated="6 December 2026"
      intro={
        <p>
          OddFramed is a small independent project. It keeps only what it needs to show your photos on your map, never
          sells your data and shows no ads. This page says exactly what is stored and how to take it with you or delete it.
        </p>
      }
      sections={[
        {
          title: "What we store",
          body: (
            <ul>
              <li>
                <strong>Your account:</strong> your email address, and the name and profile picture that your sign-in
                provider (for example Google) shares when you sign in. If you use a password, Supabase stores only a
                one-way hash of it; nobody can read it.
              </li>
              <li>
                <strong>Your photos</strong> and a small preview of each, plus the details you see in the viewer: title,
                description, collection, camera, lens, settings, date taken, location and the place name looked up from it.
              </li>
              <li>
                <strong>Your settings:</strong> display name, profile photo, theme, font, camera bag, default collection
                and whether locations are removed from new uploads.
              </li>
              <li>
                <strong>A one-way code of your network address</strong>, made when an account is created, to limit free
                accounts per network. OddFramed doesn&apos;t keep the address itself, and the code is deleted after 90 days.
              </li>
            </ul>
          ),
        },
        {
          title: "Why we keep it",
          body: (
            <p>
              Your account, photos and settings are used only to run OddFramed for you, which is what you sign up for.
              The network code is used only to keep free accounts fair and the service safe from abuse.
            </p>
          ),
        },
        {
          title: "Who can see your photos",
          body: (
            <>
              <p>
                Only you. OddFramed shows each account its own photos and nothing else; there are no public profiles or
                feeds. Each photo file has a long, hard-to-guess web address so it can load quickly; anyone you give
                that address to (for example by sharing a downloaded link) could open that one file.
              </p>
              <p>
                Photo files keep the camera details and date stored in them. The location is removed from each file as it
                is uploaded (your map still shows where the photo was taken), unless you switch off{" "}
                <strong>Remove location from photo files</strong> in Settings → Uploads.
              </p>
            </>
          ),
        },
        {
          title: "Services that help run OddFramed",
          body: (
            <>
              <ul>
                <li>
                  <strong>Supabase</strong> stores accounts, photo details and settings, handles signing in, and sends the
                  emails that confirm your address or reset your password.
                </li>
                <li>
                  <strong>Cloudflare</strong> runs the website (with short-lived technical logs), and stores the photo files
                  and profile photos and delivers them.
                </li>
                <li>
                  <strong>Mapbox</strong> draws the map, and turns a photo&apos;s coordinates into a place name when you upload
                  or edit it.
                </li>
                <li><strong>Stripe</strong> will handle payments once paid plans open. We never see card numbers.</li>
                <li>Your sign-in provider (for example Google) confirms who you are.</li>
              </ul>
              <p>
                They handle your data only to run OddFramed for you. Supabase and Cloudflare also keep technical logs,
                including network addresses and sign-ins, for a limited time to run the service and protect it from
                abuse. Some of these companies are based in the United States, so your data may also be handled there.
              </p>
            </>
          ),
        },
        {
          title: "Cookies",
          body: (
            <p>
              Only the ones the site needs: the sign-in cookies that keep you signed in, one that remembers this browser has
              signed in before (so the sign-in screen opens on &ldquo;Sign in&rdquo;), and a short-lived one that remembers
              which page to open after signing in. No advertising or tracking cookies.
            </p>
          ),
        },
        {
          title: "Stored in your browser",
          body: (
            <p>
              The map remembers, in this browser only, whether you last used the map or satellite view and which
              collections you hid from it. This stays on your device and is never sent to OddFramed.
            </p>
          ),
        },
        {
          title: "Your data, your choice",
          body: (
            <>
              <p>
                In <Link href="/settings#account">Settings → Plan &amp; account</Link> you can{" "}
                <strong>download your data</strong> (all photo details, collections and settings, with links to every
                photo file) and <strong>delete your account</strong>. Deleting removes your photos, previews, profile
                photo, details and account straight away; it can&apos;t be undone.
              </p>
              <p>
                You can also delete single photos or whole collections at any time, and correct any detail in the
                photo editor. Your data is kept while your account exists; backup copies, where they exist, are
                overwritten within 30 days.
              </p>
              <p>
                You also have the right to ask what data OddFramed holds about you, to have it corrected or deleted, to
                limit or object to how it is used, and to get a copy of it. If you think your data is mishandled, you can
                complain to the State Data Protection Inspectorate of Lithuania (
                <a href="https://vdai.lrv.lt" target="_blank" rel="noopener noreferrer">vdai.lrv.lt</a>) or to the data
                protection authority where you live.
              </p>
            </>
          ),
        },
        {
          title: "Contact",
          body: (
            <p>
              Questions or requests about your data: message{" "}
              <a href={INSTAGRAM_URL} target="_blank" rel="noopener noreferrer">@oddframed on Instagram</a>. When this
              page changes, the date at the top changes too.
            </p>
          ),
        },
      ]}
    />
  );
}

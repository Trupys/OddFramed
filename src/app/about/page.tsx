import Link from "next/link";
import { INSTAGRAM_URL, LegalPage } from "@/components/legal/LegalPage";
import { pageMetadata } from "@/lib/site";
import { FREE_PLAN_NOTE } from "@/lib/plans";

export const metadata = pageMetadata({
  title: "About",
  description:
    "How OddFramed works: upload your photos and each one appears on a map where it was taken, with its date, camera and place read from the file.",
  path: "/about",
});

export default function AboutPage() {
  return (
    <LegalPage
      title="About OddFramed"
      path="/about"
      label="About OddFramed"
      intro={
        <p>
          OddFramed puts your photos on a map. Upload them and each one appears where it was taken, so your trips, walks
          and years of photography are laid out across the world, ready to explore.
        </p>
      }
      sections={[
        {
          title: "How it works",
          body: (
            <ul>
              <li>
                <strong>Upload from your phone or camera.</strong> JPG, HEIC, PNG, WebP, AVIF, TIFF and RAW files (DNG,
                CR3, NEF, ARW, RAF and more) all work.
              </li>
              <li>
                <strong>Everything is read from the photo:</strong> where and when it was taken, the camera, lens and
                settings, and the name of the place.
              </li>
              <li>
                <strong>No location in a photo?</strong> Place it on the map yourself, one photo after another.
              </li>
              <li>
                <strong>Explore the map.</strong> Spin the globe, switch to satellite, and zoom in: photos taken close
                together group until there is room to show each one.
              </li>
            </ul>
          ),
        },
        {
          title: "Collections",
          body: (
            <p>
              Sort your photos into collections for trips, places or projects, and choose which ones the map shows. You
              can rename collections, sort photos by date and move photos between them at any time.
            </p>
          ),
        },
        {
          title: "Private by default",
          body: (
            <>
              <p>
                Only you see your photos on OddFramed: there are no public profiles or feeds. The location is kept for
                your map but, unless you switch this off in Settings, removed from the photo files themselves, so a
                shared file doesn&apos;t reveal where it was taken. You can download all your data or delete your
                account from Settings.
              </p>
              <p>
                No ads, and your data is never sold. The <Link href="/privacy">Privacy Policy</Link> lists exactly what
                is stored.
              </p>
            </>
          ),
        },
        {
          title: "Plans",
          body: (
            <p>
              {FREE_PLAN_NOTE} Pro and Ultra give you more room. <Link href="/pricing">Compare the plans</Link>.
            </p>
          ),
        },
        {
          title: "Who makes it",
          body: (
            <p>
              OddFramed is a small independent project. Questions and ideas are welcome on{" "}
              <a href={INSTAGRAM_URL} target="_blank" rel="noopener noreferrer">Instagram</a>.
            </p>
          ),
        },
      ]}
    />
  );
}

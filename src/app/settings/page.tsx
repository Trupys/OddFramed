import { redirect } from "next/navigation";
import { getSessionUser } from "@/lib/supabase/server";
import { getAccountSummary } from "@/lib/account";
import { getGalleryData, toCollectionOptions } from "@/lib/gallery-provider";
import { getUserSettings, settingsTableReady } from "@/lib/settings";
import { SettingsClient } from "@/components/settings/SettingsClient";

export const metadata = {
  title: "Settings | OddFramed",
  description: "Your profile, appearance, camera bag and upload settings.",
};

export default async function SettingsPage() {
  const user = await getSessionUser();
  if (!user) redirect("/");

  const [account, settings, gallery, ready] = await Promise.all([
    getAccountSummary(user),
    getUserSettings(user.id),
    getGalleryData(user.id),
    settingsTableReady(),
  ]);

  return (
    <div className="pt-8 sm:pt-12 pb-16">
      <SettingsClient
        account={account}
        settings={settings}
        collections={toCollectionOptions(gallery.collections)}
        ready={ready}
      />
    </div>
  );
}

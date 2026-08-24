import type { Metadata } from "next";

import { SettingsPanel } from "@/components/settings-panel";
import { currentSession } from "@/lib/auth/service";
import { getCareerProfile, listCareerProfileSnapshots } from "@/lib/db/resumes";

export const metadata: Metadata = { title: "Settings and privacy" };

export default async function SettingsPage() {
  const user = await currentSession();
  if (!user) return null;
  return <SettingsPanel user={user} initialCareerProfile={getCareerProfile(user)} initialCareerSnapshots={listCareerProfileSnapshots(user)} />;
}

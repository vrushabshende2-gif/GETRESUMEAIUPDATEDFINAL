import type { Metadata } from "next";

import { SettingsPanel } from "@/components/settings-panel";
import { currentSession } from "@/lib/auth/service";
import { getCareerProfile, listCareerProfileSnapshots } from "@/lib/db/resumes";

export const metadata: Metadata = { title: "Settings and privacy" };

export default async function SettingsPage() {
  const user = await currentSession();
  if (!user) return null;
  const [initialCareerProfile, initialCareerSnapshots] = await Promise.all([getCareerProfile(user), listCareerProfileSnapshots(user)]);
  return <SettingsPanel user={user} initialCareerProfile={initialCareerProfile} initialCareerSnapshots={initialCareerSnapshots} />;
}

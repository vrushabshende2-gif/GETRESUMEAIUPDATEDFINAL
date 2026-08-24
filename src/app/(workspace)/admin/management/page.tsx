import type { Metadata } from "next";

import { AdminManagement } from "@/components/admin-management";
import { RoleGuard } from "@/components/role-guard";
import { currentSession } from "@/lib/auth/service";
import { getPlatformSettings, listAdminOrganizations, listAdminUsers } from "@/lib/admin/management";

export const metadata: Metadata = { title: "Platform controls" };

export default async function AdminManagementPage() {
  const user = await currentSession();
  if (user?.role !== "admin") return <RoleGuard area="platform controls" requiredRole="admin" />;
  return <AdminManagement initialUsers={listAdminUsers(user)} initialOrganizations={listAdminOrganizations(user)} initialSettings={getPlatformSettings(user)} />;
}

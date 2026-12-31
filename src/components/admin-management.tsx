"use client";

import { useState } from "react";

import type { AdminOrganizationDirectoryEntry, AdminUserDirectoryEntry, ManagedRole, PlatformSettings } from "@/lib/admin/management";

export function AdminManagement({ initialUsers, initialOrganizations, initialSettings }: { initialUsers: AdminUserDirectoryEntry[]; initialOrganizations: AdminOrganizationDirectoryEntry[]; initialSettings: PlatformSettings }) {
  const [users, setUsers] = useState(initialUsers);
  const [organizations, setOrganizations] = useState(initialOrganizations);
  const [marketplaceDiscoveryEnabled, setMarketplaceDiscoveryEnabled] = useState(initialSettings.marketplaceDiscoveryEnabled);
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState("");

  async function changeRole(userId: string, role: ManagedRole) {
    setBusy("user:" + userId);
    setMessage("");
    try {
      const response = await fetch("/api/admin/users/" + encodeURIComponent(userId), { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ role }) });
      const payload = await response.json() as { error?: string; user?: { role: ManagedRole } };
      if (!response.ok || !payload.user) throw new Error(payload.error || "We could not update that account.");
      setUsers((current) => current.map((user) => user.id === userId ? { ...user, role: payload.user!.role, organizationCount: payload.user!.role === "candidate" ? 0 : user.organizationCount } : user));
      setMessage("Account role updated.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "We could not update that account.");
    } finally {
      setBusy("");
    }
  }

  async function renameOrganization(organizationId: string, name: string) {
    setBusy("organization:" + organizationId);
    setMessage("");
    try {
      const response = await fetch("/api/admin/organizations/" + encodeURIComponent(organizationId), { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name }) });
      const payload = await response.json() as { error?: string; organization?: { name: string } };
      if (!response.ok || !payload.organization) throw new Error(payload.error || "We could not update that organization.");
      setOrganizations((current) => current.map((organization) => organization.id === organizationId ? { ...organization, name: payload.organization!.name } : organization));
      setMessage("Organization name updated.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "We could not update that organization.");
    } finally {
      setBusy("");
    }
  }

  async function verifyOrganization(id: string, verified: boolean) {
    if (verified && !window.confirm("Confirm only after you’ve checked this organization's identity and the recruiter's authority to represent it.")) return;
    setBusy("organization:" + id);
    try {
      const response = await fetch("/api/admin/organizations/" + encodeURIComponent(id), { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ verified }) });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error || "Verification could not be updated.");
      setOrganizations((items) => items.map((item) => item.id === id ? { ...item, verified } : item));
      setMessage(verified ? "Organization marked verified." : "Organization verification removed.");
    } catch (error) { setMessage(error instanceof Error ? error.message : "Verification could not be updated."); }
    finally { setBusy(""); }
  }

  async function toggleMarketplaceDiscovery() {
    const next = !marketplaceDiscoveryEnabled;
    setBusy("settings");
    setMessage("");
    try {
      const response = await fetch("/api/admin/settings", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ marketplaceDiscoveryEnabled: next }) });
      const payload = await response.json() as { error?: string; settings?: PlatformSettings };
      if (!response.ok || !payload.settings) throw new Error(payload.error || "We could not update platform settings.");
      setMarketplaceDiscoveryEnabled(payload.settings.marketplaceDiscoveryEnabled);
      setMessage(next ? "Marketplace discovery is enabled." : "Marketplace discovery is paused. Recruiter rankings no longer surface candidate profiles.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "We could not update platform settings.");
    } finally {
      setBusy("");
    }
  }

  return <section className="hub-page admin-management-page">
    <header className="hub-header"><div><p className="hub-eyebrow">Platform controls</p><h1>Govern with<br /><em>intent.</em></h1><p>Changes are audited. Candidate access, organization memberships, and marketplace discovery remain explicitly controlled.</p></div></header>
    <section className="admin-management-card"><div><p className="hub-eyebrow">Marketplace</p><h2>Candidate discovery</h2><p>When paused, recruiter rankings no longer surface discoverable candidates. Candidate accounts and job applications stay intact.</p></div><button className={marketplaceDiscoveryEnabled ? "toggle toggle--on" : "toggle"} disabled={busy === "settings"} onClick={() => { void toggleMarketplaceDiscovery(); }} aria-pressed={marketplaceDiscoveryEnabled}><span /></button></section>
    <section className="admin-management-card admin-management-card--wide"><div className="admin-management-heading"><div><p className="hub-eyebrow">Accounts</p><h2>Roles and organization access</h2></div><span>{users.length} accounts</span></div><div className="admin-directory">{users.map((user) => <article key={user.id}><div><b>{user.fullName}</b><small>{user.email}</small><time>{user.organizationCount} organization{user.organizationCount === 1 ? "" : "s"} · {user.lastLoginAt ? "last sign-in " + new Date(user.lastLoginAt).toLocaleDateString() : "not signed in yet"}</time></div><select value={user.role} disabled={busy === "user:" + user.id} onChange={(event) => { void changeRole(user.id, event.target.value as ManagedRole); }} aria-label={"Role for " + user.fullName}><option value="candidate">Candidate</option><option value="recruiter">Recruiter</option><option value="admin">Platform admin</option></select></article>)}</div></section>
    <section className="admin-management-card admin-management-card--wide"><div className="admin-management-heading"><div><p className="hub-eyebrow">Organizations</p><h2>Tenant directory</h2></div><span>{organizations.length} organizations</span></div><div className="admin-directory">{organizations.map((organization) => <form key={organization.id} onSubmit={(event) => { event.preventDefault(); void renameOrganization(organization.id, String(new FormData(event.currentTarget).get("name") || "")); }}><div><b>{organization.name}</b><small>{organization.slug}</small><time>{organization.memberCount} member{organization.memberCount === 1 ? "" : "s"} · {organization.jobCount} job{organization.jobCount === 1 ? "" : "s"}</time></div><input name="name" defaultValue={organization.name} minLength={2} maxLength={120} aria-label={"Name for " + organization.name} /><button disabled={busy === "organization:" + organization.id}>Save</button><button type="button" disabled={busy === "organization:" + organization.id} onClick={() => void verifyOrganization(organization.id, !organization.verified)}>{organization.verified ? "Remove verification" : "Mark verified"}</button></form>)}</div></section>
    {message ? <p className="admin-management-message">{message}</p> : null}
  </section>;
}

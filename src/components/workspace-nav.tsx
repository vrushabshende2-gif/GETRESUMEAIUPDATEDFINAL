"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";

import { BrandMark } from "@/components/brand-mark";
import { Icon } from "@/components/icons";
import type { SessionUser } from "@/lib/auth/service";
import { clearStudioRecovery } from "@/lib/studio-recovery";

const candidateLinks = [
  { href: "/dashboard", label: "Dashboard", icon: "home" as const },
  { href: "/studio", label: "Resume studio", icon: "document" as const },
  { href: "/jobs", label: "Jobs for you", icon: "briefcase" as const },
  { href: "/applications", label: "My applications", icon: "document" as const },
  { href: "/assessments", label: "Skill signals", icon: "chart" as const },
];

const recruiterLinks = [
  { href: "/recruiter", label: "Recruiter space", icon: "users" as const },
  { href: "/jobs", label: "Browse jobs", icon: "briefcase" as const },
];

function initials(name: string) {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join("").toUpperCase() || "GR";
}

export function WorkspaceNav({ user }: { user: SessionUser }) {
  const pathname = usePathname();
  const [signOutError, setSignOutError] = useState("");
  const [signingOut, setSigningOut] = useState(false);
  const links = user.role === "candidate" ? candidateLinks : user.role === "admin" ? [...recruiterLinks, { href: "/admin", label: "Administration", icon: "settings" as const }, { href: "/admin/management", label: "Platform controls", icon: "shield" as const }] : recruiterLinks;
  async function signOut() {
    setSignOutError("");
    try {
      let localEdits = false;
      try { localEdits = Object.keys(window.localStorage).some((key) => key.startsWith("getresume:recovery:v3:")); } catch {}
      if (localEdits && !window.confirm("Signing out clears drafts stored only in this browser. Save them to your account first if you want to keep them.")) return;
      setSigningOut(true);
      const response = await fetch("/api/auth/logout", { method: "POST" });
      if (!response.ok) throw new Error();
      try { clearStudioRecovery(); } catch {}
      window.location.assign("/sign-in");
    } catch { setSignOutError("Couldn't sign out. Try again."); }
    finally { setSigningOut(false); }
  }
  return (
    <aside className="workspace-sidebar">
      <Link href="/" className="workspace-brand" aria-label="GetResume AI home"><BrandMark size={25} /><span>GetResume<span>AI</span></span></Link>
      <nav aria-label="Workspace navigation" className="workspace-nav">
        <p className="workspace-nav__label">Workspace</p>
        {links.map((link) => {
          const active = pathname === link.href || (link.href === "/studio" && pathname.startsWith("/studio"));
          return <Link key={link.href} href={link.href} aria-current={active ? "page" : undefined} className={active ? "workspace-nav__link workspace-nav__link--active" : "workspace-nav__link"}><Icon name={link.icon} size={18} /><span>{link.label}</span></Link>;
        })}
      </nav>
      <div className="workspace-nav workspace-nav--bottom">
        <Link href="/settings" aria-current={pathname === "/settings" ? "page" : undefined} className={pathname === "/settings" ? "workspace-nav__link workspace-nav__link--active" : "workspace-nav__link"}><Icon name="settings" size={18} /><span>Settings</span></Link>
        <Link href="/" className="workspace-nav__link"><Icon name="arrow-left" size={18} /><span>Back to site</span></Link>
        <button type="button" className="workspace-nav__link workspace-sign-out" disabled={signingOut} onClick={() => void signOut()}>{signingOut ? "Signing out…" : "Sign out"}</button>
        {signOutError ? <p role="alert">{signOutError}</p> : null}
      </div>
      <div className="profile-chip"><span className="profile-chip__avatar">{initials(user.fullName)}</span><span><b>{user.fullName}</b><small>{user.role === "candidate" ? "Candidate account" : user.role === "admin" ? "Administrator" : "Recruiter workspace"}</small></span></div>
    </aside>
  );
}

"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { BrandMark } from "@/components/brand-mark";
import { Icon } from "@/components/icons";
import type { SessionUser } from "@/lib/auth/service";

const candidateLinks = [
  { href: "/dashboard", label: "Dashboard", icon: "home" as const },
  { href: "/studio", label: "Resume studio", icon: "document" as const },
  { href: "/jobs", label: "Jobs for you", icon: "briefcase" as const },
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
  const links = user.role === "candidate" ? candidateLinks : user.role === "admin" ? [...recruiterLinks, { href: "/admin", label: "Administration", icon: "settings" as const }, { href: "/admin/management", label: "Platform controls", icon: "shield" as const }] : recruiterLinks;
  return (
    <aside className="workspace-sidebar">
      <Link href="/" className="workspace-brand" aria-label="GetResume AI home"><BrandMark size={25} /><span>GetResume<span>AI</span></span></Link>
      <nav aria-label="Workspace navigation" className="workspace-nav">
        <p className="workspace-nav__label">Workspace</p>
        {links.map((link) => {
          const active = pathname === link.href || (link.href === "/studio" && pathname.startsWith("/studio"));
          return <Link key={link.href} href={link.href} className={active ? "workspace-nav__link workspace-nav__link--active" : "workspace-nav__link"}><Icon name={link.icon} size={18} /><span>{link.label}</span></Link>;
        })}
      </nav>
      <div className="workspace-nav workspace-nav--bottom">
        <Link href="/settings" className={pathname === "/settings" ? "workspace-nav__link workspace-nav__link--active" : "workspace-nav__link"}><Icon name="settings" size={18} /><span>Settings</span></Link>
        <Link href="/" className="workspace-nav__link"><Icon name="arrow-left" size={18} /><span>Back to site</span></Link>
      </div>
      <div className="profile-chip"><span className="profile-chip__avatar">{initials(user.fullName)}</span><span><b>{user.fullName}</b><small>{user.role === "candidate" ? "Candidate plan" : user.role === "admin" ? "Administrator" : "Recruiter workspace"}</small></span><Icon name="more" size={19} /></div>
    </aside>
  );
}

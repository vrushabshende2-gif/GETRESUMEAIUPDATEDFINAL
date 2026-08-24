import Link from "next/link";

import { Icon } from "@/components/icons";

export function RoleGuard({ area, requiredRole }: { area: string; requiredRole: "recruiter" | "admin" }) {
  return (
    <section className="access-guard">
      <span className="access-guard__orb"><Icon name={requiredRole === "admin" ? "shield" : "users"} size={31} /></span>
      <p className="hub-eyebrow">Protected {area}</p>
      <h1>This space is for<br /><em>{requiredRole === "admin" ? "platform stewards." : "hiring teams."}</em></h1>
      <p>{requiredRole === "admin" ? "Platform administration is limited to designated administrators to protect user and organization data." : "Recruiter analytics and candidate recommendations remain separate from a candidate account until you join or create an organization."}</p>
      <div><Link href="/studio" className="button"><Icon name="arrow-left" size={17} /> Back to my workspace</Link><Link href="/settings" className="button button--subtle">Explore settings</Link></div>
    </section>
  );
}

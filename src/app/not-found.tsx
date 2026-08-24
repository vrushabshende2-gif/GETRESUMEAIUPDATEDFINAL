import Link from "next/link";

import { BrandMark } from "@/components/brand-mark";
import { Icon } from "@/components/icons";

export default function NotFound() {
  return <main className="system-page"><Link href="/" className="brand-link"><BrandMark /><span>GetResume<span className="brand-accent">AI</span></span></Link><p className="eyebrow"><span className="pulse-dot" /> A small detour</p><h1>That page has<br /><em>moved on.</em></h1><p>Let’s get you back to something useful.</p><Link href="/" className="button">Back home <Icon name="arrow-right" size={17} /></Link></main>;
}

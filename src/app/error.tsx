"use client";

import Link from "next/link";

import { Icon } from "@/components/icons";

export default function ErrorPage({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return <main className="system-page"><p className="eyebrow"><span className="pulse-dot" /> A recoverable error</p><h1>We lost the<br /><em>thread.</em></h1><p>Your saved data is safe. Try the page again, or return to the home screen.</p><div className="system-page__actions"><button className="button" onClick={reset}>Try again <Icon name="arrow-right" size={17} /></button><Link href="/" className="button button--subtle">Home</Link></div></main>;
}

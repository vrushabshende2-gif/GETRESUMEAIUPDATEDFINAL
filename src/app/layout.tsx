import type { Metadata, Viewport } from "next";

import { ThemeToggle } from "@/components/theme-toggle";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "GetResume AI — Evidence-led career moves", template: "%s | GetResume AI" },
  description: "Create job-specific, ATS-conscious resumes from your real work.",
};

export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#fff8ef" };

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en" suppressHydrationWarning><body>{children}<ThemeToggle /></body></html>;
}

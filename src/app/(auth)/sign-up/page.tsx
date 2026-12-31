import type { Metadata } from "next";

import { AuthForm } from "@/components/auth-form";

export const metadata: Metadata = { title: "Create account" };

export default async function SignUpPage({ searchParams }: { searchParams: Promise<{ start?: string; role?: string }> }) {
  const { start, role } = await searchParams;
  return <AuthForm initialMode="sign-up" startResume={start === "resume"} initialRole={role === "recruiter" ? "recruiter" : "candidate"} />;
}

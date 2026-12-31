import type { Metadata } from "next";

import { AuthForm } from "@/components/auth-form";

export const metadata: Metadata = { title: "Sign in" };

export default async function SignInPage({ searchParams }: { searchParams: Promise<{ start?: string }> }) {
  return <AuthForm initialMode="sign-in" startResume={(await searchParams).start === "resume"} />;
}

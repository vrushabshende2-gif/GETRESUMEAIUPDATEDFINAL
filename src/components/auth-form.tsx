"use client";

import Link from "next/link";
import { useState } from "react";

import { BrandMark } from "@/components/brand-mark";
import { Icon } from "@/components/icons";

type AuthMode = "sign-in" | "sign-up" | "verify";
type ApiReply = { error?: string; email?: string; delivered?: boolean; developmentCode?: string; user?: { role?: "candidate" | "recruiter" | "admin" } };

function destinationFor(role: "candidate" | "recruiter" | "admin" | undefined) {
  return role === "admin" ? "/admin" : role === "recruiter" ? "/recruiter" : "/dashboard";
}

export function AuthForm({ initialMode }: { initialMode: "sign-in" | "sign-up" }) {
  const [mode, setMode] = useState<AuthMode>(initialMode);
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [confirmEmail, setConfirmEmail] = useState("");
  const [password, setPassword] = useState("");
  const [accountRole, setAccountRole] = useState<"candidate" | "recruiter">("candidate");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [developmentCode, setDevelopmentCode] = useState("");

  async function request(endpoint: string, body: Record<string, string>) {
    const response = await fetch(endpoint, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const data = await response.json() as ApiReply;
    if (!response.ok) throw new Error(data.error || "Something went wrong.");
    return data;
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setMessage("");
    try {
      if (mode === "sign-up") {
        const result = await request("/api/auth/register", { fullName, email, confirmEmail, password, role: accountRole });
        setEmail(result.email || email);
        setDevelopmentCode(result.developmentCode || "");
        setMessage(result.delivered ? "We sent a six-digit code to your inbox." : "Email delivery is not configured, so this local build is showing the test code below.");
        setMode("verify");
      } else if (mode === "verify") {
        const result = await request("/api/auth/verify-email", { email, code });
        window.location.assign(destinationFor(result.user?.role));
      } else {
        const result = await request("/api/auth/login", { email, password });
        window.location.assign(destinationFor(result.user?.role));
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Something went wrong.");
    } finally {
      setBusy(false);
    }
  }

  const heading = mode === "sign-in" ? "Welcome back." : mode === "sign-up" ? "Make the work count." : "Check your inbox.";
  const description = mode === "sign-in" ? "Your resume workspace is waiting." : mode === "sign-up" ? "Start with your actual experience. Build from there." : "We sent a short-lived verification code to " + email + ".";

  return (
    <main className="auth-page">
      <div className="auth-panel">
        <Link href="/" className="auth-brand"><BrandMark size={29} /><span>GetResume<span>AI</span></span></Link>
        <p className="auth-eyebrow">{mode === "verify" ? "One last step" : "Evidence-led career moves"}</p>
        <h1>{heading}</h1>
        <p className="auth-copy">{description}</p>
        <form onSubmit={submit} className="auth-form">
          {mode === "sign-up" ? <><label>Full name<input autoComplete="name" value={fullName} onChange={(event) => setFullName(event.target.value)} placeholder="Maya Kapur" required /></label><label>I am here to<select value={accountRole} onChange={(event) => setAccountRole(event.target.value as "candidate" | "recruiter")}><option value="candidate">Build resumes and explore jobs</option><option value="recruiter">Hire for an organization</option></select></label></> : null}
          {mode !== "verify" ? <><label>Email address<input autoComplete="email" type="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="maya@email.com" required /></label>{mode === "sign-up" ? <label>Confirm email address<input autoComplete="email" type="email" value={confirmEmail} onChange={(event) => setConfirmEmail(event.target.value)} placeholder="Enter the same email again" required /></label> : null}<label>Password<input autoComplete={mode === "sign-in" ? "current-password" : "new-password"} type="password" value={password} onChange={(event) => setPassword(event.target.value)} placeholder={mode === "sign-up" ? "12 characters minimum" : "Your password"} minLength={12} required /></label></> : null}
          {mode === "verify" ? <label>Verification code<input inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))} placeholder="123456" maxLength={6} required /></label> : null}
          <button className="auth-submit" disabled={busy}>{busy ? "Working…" : mode === "sign-in" ? "Sign in" : mode === "sign-up" ? "Create account" : "Verify email"} <Icon name="arrow-right" size={17} /></button>
        </form>
        {message ? <p className={message.includes("not") || message.includes("wrong") || message.includes("minimum") ? "auth-message auth-message--error" : "auth-message"}>{message}</p> : null}
        {developmentCode ? <p className="development-code">Development code: <b>{developmentCode}</b></p> : null}
        {mode === "sign-in" ? <><p className="auth-switch">New here? <Link href="/sign-up">Create your account</Link></p><p className="auth-switch auth-switch--compact"><Link href="/forgot-password">Forgot your password?</Link></p></> : mode === "sign-up" ? <p className="auth-switch">Already have an account? <Link href="/sign-in">Sign in</Link></p> : <button className="auth-switch auth-switch--button" type="button" onClick={() => setMode("sign-up")}>Use a different email</button>}
      </div>
      <aside className="auth-art" aria-hidden="true"><div className="auth-art__sun" /><div className="auth-art__card"><span>YOUR NEXT MOVE</span><b>Built<br />on proof.</b><i /></div><div className="auth-art__note"><Icon name="check" size={17} /> Every change stays yours to approve.</div><div className="auth-art__star">✦</div></aside>
    </main>
  );
}

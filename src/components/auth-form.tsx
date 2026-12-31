"use client";

import Link from "next/link";
import { useState } from "react";

import { BrandMark } from "@/components/brand-mark";
import { Icon } from "@/components/icons";

type AuthMode = "sign-in" | "sign-up" | "verify";
type ApiReply = { code?: string; error?: string; email?: string; delivered?: boolean; developmentCode?: string; user?: { role?: "candidate" | "recruiter" | "admin" } };

function destinationFor(role: "candidate" | "recruiter" | "admin" | undefined, startResume: boolean) {
  if (role === "admin") return "/admin";
  if (role === "recruiter") return "/recruiter";
  return startResume ? "/studio" : "/dashboard";
}

export function AuthForm({ initialMode, startResume = false, initialRole = "candidate" }: { initialMode: "sign-in" | "sign-up"; startResume?: boolean; initialRole?: "candidate" | "recruiter" }) {
  const [mode, setMode] = useState<AuthMode>(initialMode);
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [confirmEmail, setConfirmEmail] = useState("");
  const [password, setPassword] = useState("");
  const accountRole = initialRole;
  const [nameConfirmed, setNameConfirmed] = useState(false);
  const [resendAvailableAt, setResendAvailableAt] = useState(0);
  const [messageError, setMessageError] = useState(false);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [developmentCode, setDevelopmentCode] = useState("");

  async function request(endpoint: string, body: Record<string, string>) {
    const response = await fetch(endpoint, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const data = await response.json() as ApiReply;
    if (!response.ok && data.code !== "verification_required") throw new Error(data.error || "Something went wrong.");
    return data;
  }

  async function resendCode() {
    if (Date.now() < resendAvailableAt) {
      setMessageError(true);
      setMessage("Please wait one minute between requests.");
      return;
    }
    setBusy(true);
    setMessageError(false);
    setResendAvailableAt(Date.now() + 60_000);
    try {
      const result = await request("/api/auth/verify-email/resend", { email, password });
      setDevelopmentCode(result.developmentCode || "");
      setMessage("A new code was requested. Check your inbox and spam folder.");
    } catch (error) {
      setMessageError(true);
      setMessage(error instanceof Error ? error.message : "We couldn't send a new code.");
    } finally { setBusy(false); }
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setMessage("");
    setMessageError(false);
    try {
      if (mode === "sign-up") {
        const result = await request("/api/auth/register", { fullName, email, confirmEmail, password, role: accountRole });
        setEmail(result.email || email);
        setDevelopmentCode(result.developmentCode || "");
        setMessage(result.delivered ? "We sent a six-digit code to your inbox." : "Email delivery is not configured, so this local build is showing the test code below.");
        setResendAvailableAt(Date.now() + 60_000);
        setMode("verify");
      } else if (mode === "verify") {
        const result = await request("/api/auth/verify-email", { email, code });
        window.location.assign(destinationFor(result.user?.role, startResume || initialMode === "sign-up"));
      } else {
        const result = await request("/api/auth/login", { email, password });
        if (result.code === "verification_required") {
          setMode("verify");
          setMessage("Enter your existing code or request a new one.");
          return;
        }
        window.location.assign(destinationFor(result.user?.role, startResume));
      }
    } catch (error) {
      setMessageError(true);
      setMessage(error instanceof Error ? error.message : "Something went wrong.");
    } finally {
      setBusy(false);
    }
  }

  const heading = mode === "sign-in" ? "Welcome back." : mode === "sign-up" ? accountRole === "recruiter" ? "Create a recruiter account." : "Create your account." : "Check your inbox.";
  const description = mode === "sign-in" ? "Your resume workspace is waiting." : mode === "sign-up" ? "Start with your actual experience. Build from there." : "Enter the verification code for " + email + ".";

  return (
    <main className="auth-page">
      <div className="auth-panel">
        <Link href="/" className="auth-brand"><BrandMark size={29} /><span>GetResume<span>AI</span></span></Link>
        <p className="auth-eyebrow">{mode === "verify" ? "One last step" : "Evidence-led career moves"}</p>
        <h1>{heading}</h1>
        <p className="auth-copy">{description}</p>
        <form onSubmit={submit} className="auth-form">
          {mode === "sign-up" ? <><label>Full name as it should appear on your resume<input autoComplete="name" value={fullName} minLength={2} maxLength={100} onChange={(event) => { setFullName(event.target.value); setNameConfirmed(false); }} placeholder="Maya Kapur" required /></label></> : null}
          {mode !== "verify" ? <><label>Email address<input autoComplete="email" type="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="maya@email.com" required /></label>{mode === "sign-up" ? <label>Confirm email address<input autoComplete="email" type="email" value={confirmEmail} onChange={(event) => setConfirmEmail(event.target.value)} placeholder="Enter the same email again" required /></label> : null}<label>Password<input autoComplete={mode === "sign-in" ? "current-password" : "new-password"} type="password" value={password} onChange={(event) => setPassword(event.target.value)} placeholder={mode === "sign-up" ? "12 characters minimum" : "Your password"} minLength={mode === "sign-up" ? 12 : undefined} required /></label></> : null}
          {mode === "sign-up" && accountRole === "candidate" ? <label className="auth-confirm-name"><input type="checkbox" checked={nameConfirmed} onChange={(event) => setNameConfirmed(event.target.checked)} required /><span>This is the name I want on my resumes. I can request a correction in Settings.</span></label> : null}
          {mode === "verify" ? <label>Verification code<input inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))} placeholder="123456" minLength={6} maxLength={6} required /></label> : null}
          <button className="auth-submit" disabled={busy}>{busy ? "Working…" : mode === "sign-in" ? "Sign in" : mode === "sign-up" ? "Create account" : "Verify email"} <Icon name="arrow-right" size={17} /></button>
        </form>
        {message ? <p className={messageError ? "auth-message auth-message--error" : "auth-message"} role={messageError ? "alert" : "status"}>{message}</p> : null}
        {developmentCode ? <p className="development-code">Development code: <b>{developmentCode}</b></p> : null}
        {mode === "sign-in" ? <><p className="auth-switch">New here? <Link href={startResume ? "/sign-up?start=resume" : "/sign-up"}>Create your account</Link></p><p className="auth-switch auth-switch--compact"><Link href="/forgot-password">Forgot your password?</Link></p></> : mode === "sign-up" ? <p className="auth-switch">Already have an account? <Link href={startResume ? "/sign-in?start=resume" : "/sign-in"}>Sign in</Link> · {accountRole === "candidate" ? <Link href="/sign-up?role=recruiter">Recruiter sign-up</Link> : <Link href="/sign-up?start=resume">Candidate sign-up</Link>}</p> : <div className="auth-verification-actions"><button className="auth-switch auth-switch--button" type="button" disabled={busy} onClick={() => void resendCode()}>Resend code</button><button className="auth-switch auth-switch--button" type="button" disabled={busy} onClick={() => { setMode(initialMode); setCode(""); setMessage(""); setDevelopmentCode(""); }}>Use a different email</button></div>}
      </div>
      <aside className="auth-art" aria-hidden="true"><div className="auth-art__sun" /><div className="auth-art__card"><span>YOUR NEXT MOVE</span><b>Built<br />on proof.</b><i /></div><div className="auth-art__note"><Icon name="check" size={17} /> Every change stays yours to approve.</div><div className="auth-art__star">✦</div></aside>
    </main>
  );
}

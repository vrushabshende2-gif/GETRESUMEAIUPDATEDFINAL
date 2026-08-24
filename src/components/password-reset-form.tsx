"use client";

import Link from "next/link";
import { useState } from "react";

import { BrandMark } from "@/components/brand-mark";
import { Icon } from "@/components/icons";

type ResetStage = "request" | "complete" | "done";
type ApiReply = { error?: string; developmentCode?: string; message?: string };

async function post(endpoint: string, body: Record<string, string>) {
  const response = await fetch(endpoint, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = await response.json().catch(() => ({})) as ApiReply;
  if (!response.ok) throw new Error(data.error || "Something went wrong. Please try again.");
  return data;
}

export function PasswordResetForm() {
  const [stage, setStage] = useState<ResetStage>("request");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState(false);
  const [developmentCode, setDevelopmentCode] = useState("");

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setMessage("");
    setError(false);
    try {
      if (stage === "request") {
        const result = await post("/api/auth/password-reset/request", { email });
        setDevelopmentCode(result.developmentCode || "");
        setMessage(result.message || "If that verified account exists, a reset code has been sent.");
        setStage("complete");
        return;
      }
      if (password !== confirmPassword) throw new Error("The new passwords do not match.");
      await post("/api/auth/password-reset/complete", { email, code, password });
      setMessage("Your password has been reset. You can now sign in.");
      setStage("done");
    } catch (caught) {
      setError(true);
      setMessage(caught instanceof Error ? caught.message : "Something went wrong. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  const title = stage === "request" ? "Reset your password." : stage === "complete" ? "Choose a new password." : "You’re all set.";
  const description = stage === "request"
    ? "Enter the email address for your verified account. We’ll send a short-lived reset code if it exists."
    : stage === "complete"
      ? `Enter the six-digit code sent to ${email}, then choose a strong new password.`
      : "For your security, we signed out your other active sessions.";

  return (
    <main className="auth-page">
      <div className="auth-panel">
        <Link href="/" className="auth-brand"><BrandMark size={29} /><span>GetResume<span>AI</span></span></Link>
        <p className="auth-eyebrow">Secure account recovery</p>
        <h1>{title}</h1>
        <p className="auth-copy">{description}</p>
        {stage !== "done" ? <form onSubmit={submit} className="auth-form">
          {stage === "request" ? <label>Email address<input autoComplete="email" type="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="maya@email.com" required /></label> : <>
            <label>Reset code<input inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))} placeholder="123456" maxLength={6} required /></label>
            <label>New password<input autoComplete="new-password" type="password" value={password} onChange={(event) => setPassword(event.target.value)} placeholder="12 characters minimum" minLength={12} required /></label>
            <label>Confirm new password<input autoComplete="new-password" type="password" value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} placeholder="Repeat your new password" minLength={12} required /></label>
          </>}
          <button className="auth-submit" disabled={busy}>{busy ? "Working…" : stage === "request" ? "Send reset code" : "Reset password"} <Icon name="arrow-right" size={17} /></button>
        </form> : <Link className="auth-submit auth-submit--link" href="/sign-in">Sign in <Icon name="arrow-right" size={17} /></Link>}
        {message ? <p className={error ? "auth-message auth-message--error" : "auth-message"} role={error ? "alert" : "status"}>{message}</p> : null}
        {developmentCode ? <p className="development-code">Development code: <b>{developmentCode}</b></p> : null}
        {stage === "complete" ? <button className="auth-switch auth-switch--button" type="button" onClick={() => { setStage("request"); setCode(""); setPassword(""); setConfirmPassword(""); setDevelopmentCode(""); setMessage(""); setError(false); }}>Use a different email</button> : stage !== "done" ? <p className="auth-switch">Remembered it? <Link href="/sign-in">Sign in</Link></p> : null}
      </div>
      <aside className="auth-art" aria-hidden="true"><div className="auth-art__sun" /><div className="auth-art__card"><span>YOUR NEXT MOVE</span><b>Built<br />on proof.</b><i /></div><div className="auth-art__note"><Icon name="check" size={17} /> Your account stays protected.</div><div className="auth-art__star">✦</div></aside>
    </main>
  );
}

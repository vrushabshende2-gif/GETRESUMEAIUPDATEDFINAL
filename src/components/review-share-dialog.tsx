"use client";

import { useEffect, useRef, useState } from "react";

type Share = { id: string; created_at: string; expires_at: string | null; show_contact: number };

export function ReviewShareDialog({ resumeId, prepare, close }: { resumeId: string; prepare: () => Promise<string>; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [shares, setShares] = useState<Share[]>([]);
  const [link, setLink] = useState("");
  const [days, setDays] = useState(7);
  const [showContact, setShowContact] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");

  useEffect(() => {
    dialog.current?.showModal();
    const controller = new AbortController();
    void fetch("/api/resumes/share?resumeId=" + encodeURIComponent(resumeId), { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error("Existing links could not be loaded.");
        const data = await response.json() as { shares: Share[] };
        setShares(data.shares);
      })
      .catch(() => { if (!controller.signal.aborted) setStatus("Existing links could not be loaded. Reopen this dialog to retry."); });
    return () => controller.abort();
  }, [resumeId]);

  async function changeShare(method: "POST" | "DELETE", shareId?: string) {
    setBusy(true);
    setStatus("");
    try {
      const body = method === "POST" ? { resumeId, days, showContact, expectedUpdatedAt: await prepare() } : { resumeId, shareId };
      const response = await fetch("/api/resumes/share", { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const data = await response.json() as { url?: string; error?: string };
      if (!response.ok) throw new Error(data.error || "The review link could not be updated.");
      if (method === "POST" && data.url) setLink(new URL(data.url, window.location.origin).href);
      if (method === "DELETE") {
        setLink("");
        setShares((current) => current.filter((share) => share.id !== shareId));
      }
      setStatus(method === "POST" ? "Review link created." : "Review link revoked.");
      const list = await fetch("/api/resumes/share?resumeId=" + encodeURIComponent(resumeId), { cache: "no-store" });
      if (list.ok) setShares((await list.json() as { shares: Share[] }).shares);
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "The review link could not be updated.");
    } finally { setBusy(false); }
  }

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(link);
      setStatus("Link copied.");
    } catch { setStatus("Copy is unavailable. Select the link field and copy it manually."); }
  }

  return <dialog ref={dialog} className="review-share-dialog" aria-labelledby="share-heading" onCancel={close}>
    <h2 id="share-heading">Share a resume for review</h2>
    <p>Anyone with the link can view this saved version and leave comments until the link expires or you revoke it. Your name and resume content are included.</p>
    <div className="share-options">
      <label>Expires in <select value={days} onChange={(event) => setDays(Number(event.target.value))}><option value={1}>1 day</option><option value={7}>7 days</option><option value={30}>30 days</option></select></label>
      <label><input type="checkbox" checked={showContact} onChange={(event) => setShowContact(event.target.checked)} /> Include my contact details</label>
    </div>
    <div className="share-actions"><button type="button" className="button" disabled={busy} onClick={() => void changeShare("POST")}>Create review link</button><button type="button" className="button button--subtle" onClick={close}>Close</button></div>
    {link ? <div className="share-link"><label>Review URL<input readOnly value={link} onFocus={(event) => event.target.select()} /></label><button type="button" className="button button--subtle" onClick={() => void copyLink()}>Copy</button></div> : null}
    <p role="status">{status}</p>
    {shares.length ? <><h3>Active review links</h3><ul>{shares.map((share) => <li key={share.id}><span>Created {new Date(share.created_at).toLocaleString()} · {share.expires_at ? "Expires " + new Date(share.expires_at).toLocaleDateString() : "No expiry"} · {share.show_contact ? "Contact included" : "Contact hidden"}</span><button type="button" disabled={busy} onClick={() => void changeShare("DELETE", share.id)}>Revoke</button></li>)}</ul></> : null}
  </dialog>;
}

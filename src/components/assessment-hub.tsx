"use client";

import { useMemo, useState } from "react";

import { Icon } from "@/components/icons";
import { assessmentCatalog, type AssessmentDefinition } from "@/lib/assessments/catalog";
import type { AssessmentAttemptSummary } from "@/lib/assessments/service";

export function AssessmentHub({ initialAttempts }: { initialAttempts: AssessmentAttemptSummary[] }) {
  const [attempts, setAttempts] = useState(initialAttempts);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [answers, setAnswers] = useState<number[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const verifiedIds = useMemo(() => new Set(attempts.filter((attempt) => attempt.verified).map((attempt) => attempt.assessmentId)), [attempts]);
  const active = assessmentCatalog.find((assessment) => assessment.id === activeId) || null;
  const nextAssessment = assessmentCatalog.find((assessment) => !verifiedIds.has(assessment.id)) || assessmentCatalog[0];

  function begin(assessment: AssessmentDefinition) {
    setActiveId(assessment.id);
    setAnswers([]);
    setMessage("");
  }

  async function submit() {
    if (!active || active.questions.some((_, index) => answers[index] === undefined)) {
      setMessage("Choose an answer for each question before submitting.");
      return;
    }
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch("/api/assessments/complete", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ assessmentId: active.id, answers }) });
      const payload = await response.json() as { error?: string; attempt?: AssessmentAttemptSummary };
      if (!response.ok || !payload.attempt) throw new Error(payload.error || "We could not score this assessment.");
      setAttempts((current) => [payload.attempt as AssessmentAttemptSummary, ...current]);
      setMessage(payload.attempt.verified ? "Verified signal added: " + payload.attempt.score + "% correct." : "You scored " + payload.attempt.score + "%. Reach 67% to add a verified signal; you can retake it anytime.");
      setActiveId(null);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "We could not score this assessment.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="hub-page">
      <header className="hub-header"><div><p className="hub-eyebrow">Verified skill signals</p><h1>Let your skills carry <em>more weight.</em></h1><p>Short, role-aware checks make the strengths in your resume easier for recruiters to trust without replacing your actual experience.</p></div><div className="signal-summary"><span><Icon name="shield" size={18} /></span><div><b>{verifiedIds.size} verified signals</b><small>Scored from completed, focused assessments.</small></div></div></header>
      <div className="assessment-banner"><div><span className="assessment-banner__label">Your strongest next signal</span><h2>{nextAssessment.title}</h2><p>Three focused questions. Score 67% or higher to add a verified signal.</p></div><button className="button button--light" onClick={() => begin(nextAssessment)}>Take assessment <Icon name="arrow-right" size={17} /></button></div>
      {active ? <section className="assessment-runner" aria-live="polite"><div className="assessment-runner__head"><div><p className="hub-eyebrow">{active.competency} · {active.duration}</p><h2>{active.title}</h2><p>This is a short knowledge signal, not a proxy for your experience. Answer based on the scenario presented.</p></div><button onClick={() => setActiveId(null)} aria-label="Close assessment"><Icon name="more" size={19} /></button></div><div className="assessment-runner__questions">{active.questions.map((question, questionIndex) => <fieldset key={question.prompt}><legend><span>{String(questionIndex + 1).padStart(2, "0")}</span>{question.prompt}</legend><div>{question.choices.map((choice, choiceIndex) => <button type="button" className={answers[questionIndex] === choiceIndex ? "assessment-choice assessment-choice--selected" : "assessment-choice"} key={choice} onClick={() => setAnswers((current) => { const next = [...current]; next[questionIndex] = choiceIndex; return next; })} aria-pressed={answers[questionIndex] === choiceIndex}><i>{String.fromCharCode(65 + choiceIndex)}</i>{choice}</button>)}</div></fieldset>)}</div><div className="assessment-runner__actions"><span>Your score is calculated on the server when you submit.</span><button className="button" onClick={submit} disabled={busy}>{busy ? "Scoring…" : "Submit answers"} <Icon name="check" size={16} /></button></div></section> : null}
      {message ? <p className={message.includes("could not") || message.includes("Choose") ? "assessment-message assessment-message--error" : "assessment-message"}>{message}</p> : null}
      <div className="assessment-grid">{assessmentCatalog.map((assessment) => { const verified = verifiedIds.has(assessment.id); const latest = attempts.find((attempt) => attempt.assessmentId === assessment.id); return <article className="assessment-card" key={assessment.id}><span className={"assessment-card__orb assessment-card__orb--" + assessment.color}>{verified ? <Icon name="check" size={23} /> : <Icon name="chart" size={23} />}</span><div className="assessment-card__top"><span>{assessment.level}</span>{verified ? <b><Icon name="shield" size={13} /> Verified</b> : latest ? <b>Latest: {latest.score}%</b> : null}</div><h2>{assessment.title}</h2><p>{assessment.subtitle}</p><div className="assessment-card__footer"><span><Icon name="clock" size={14} /> {assessment.duration}</span><button onClick={() => begin(assessment)}>{verified ? "Retake" : "Start"}</button></div></article>; })}</div>
      <section className="signal-explainer"><span className="signal-explainer__mark">✦</span><div><h2>What a verified signal means</h2><p>It does not replace your experience. It shows that you completed a focused, role-relevant check and met its threshold. Recruiters should still evaluate context and evidence.</p></div><div className="signal-explainer__steps"><span><b>1</b> Complete</span><span><b>2</b> Score</span><span><b>3</b> Signal added</span></div></section>
    </section>
  );
}

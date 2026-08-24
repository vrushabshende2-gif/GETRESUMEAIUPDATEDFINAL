import type { CareerProfileSnapshot } from "@/lib/db/resumes";

export function CareerTimeline({ snapshots }: { snapshots: CareerProfileSnapshot[] }) {
  return <article className="settings-card settings-card--wide career-timeline">
    <p className="hub-eyebrow">Confirmed career record</p>
    <h2>Your profile evolves with you.</h2>
    <p>This private timeline is made from changes you confirm in your master resume and career preferences. It does not infer experience or make hiring predictions.</p>
    {snapshots.length ? <ol>
      {snapshots.slice(0, 6).map((snapshot) => <li key={snapshot.id}>
        <time>{new Date(snapshot.createdAt).toLocaleDateString()}</time>
        <div><b>{snapshot.headline || "Career preference update"}</b><span>{snapshot.source === "resume" ? "Confirmed master resume" : "Private preference update"}</span>{snapshot.roles.length ? <small>Roles: {snapshot.roles.join(" · ")}</small> : null}{snapshot.strengths.length ? <small>Strengths: {snapshot.strengths.join(" · ")}</small> : null}</div>
      </li>)}
    </ol> : <p className="career-timeline__empty">Save a change to your master resume or private preferences to begin this record.</p>}
  </article>;
}

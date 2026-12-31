import Link from "next/link";

import { Icon } from "@/components/icons";
import { CandidateDashboardData } from "@/lib/candidate-dashboard";

function readableDate(value: string) {
  return new Intl.DateTimeFormat("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(new Date(value));
}

export function CandidateDashboard({
  name,
  data,
}: {
  name: string;
  data: CandidateDashboardData;
}) {
  const firstName = name.trim().split(/\s+/)[0] || "there";
  const started = data.resumes.some((resume) => resume.started);
  const latest = data.resumes.filter((resume) => resume.started).sort((left, right) => right.updatedAt.localeCompare(left.updatedAt))[0];
  const maxWeeklyCount = Math.max(1, ...data.market.weeklyOpenings.map((item) => item.count));
  const maxSkillCount = Math.max(1, ...data.market.skills.map((item) => item.count));

  return (
    <main className="hub candidate-dashboard">
      <section className="hub-hero dashboard-hero">
        <div>
          <span className="eyebrow">Candidate dashboard</span>
          <h1>{started ? "Welcome back" : "Welcome"}, {firstName}.</h1>
          <p>{started ? "Pick up your latest resume or tailor a copy for a different job." : "Start with your details and experience. You can add a job description when you’re ready."}</p>
        </div>
        <Link className="button primary" href={latest ? `/studio?resume=${encodeURIComponent(latest.id)}` : "/studio"}>
          {started ? "Continue your resume" : "Start your resume"} <Icon name="arrow-right" size={17} />
        </Link>
      </section>

      {started ? <section className="dashboard-section" aria-labelledby="resumes-heading">
        <div className="dashboard-section-heading">
          <div>
            <span className="eyebrow">Your work</span>
            <h2 id="resumes-heading">Resume workspace</h2>
          </div>
          <Link href="/studio?step=job" className="text-link">Tailor for a job <Icon name="arrow-right" size={16} /></Link>
        </div>

        <div className="dashboard-resume-grid">
          {data.resumes.map((resume) => (
            <article className="dashboard-resume-card" key={resume.id}>
              <div className="dashboard-card-topline">
                <span className="icon-orb"><Icon name="document" size={18} /></span>
                <span className={resume.isMaster ? "dashboard-status master" : "dashboard-status"}>
                  {resume.isMaster ? "Master resume" : "Tailored resume"}
                </span>
              </div>
              <h3>{resume.name}</h3>
              <p>{resume.title}</p>
              <dl className="dashboard-resume-details">
                <div><dt>Latest ATS fit</dt><dd>{resume.latestAtsScore === null ? "Not scored" : `${resume.latestAtsScore}/100`}</dd></div>
                <div><dt>Focus</dt><dd>{resume.targetLabel}</dd></div>
                <div><dt>Updated</dt><dd>{readableDate(resume.updatedAt)}</dd></div>
              </dl>
              <Link href={`/studio?resume=${encodeURIComponent(resume.id)}`} className="button secondary small">
                Continue editing <Icon name="arrow-right" size={16} />
              </Link>
            </article>
          ))}
        </div>
      </section> : null}

      <section className="dashboard-section dashboard-actions" aria-label="Resume actions">
        {started ? <Link href="/studio?step=job" className="dashboard-action-card">
          <span className="icon-orb"><Icon name="target" size={19} /></span>
          <span><strong>Tailor for a role</strong><small>Add a job description and produce a targeted version.</small></span>
          <Icon name="arrow-right" size={18} />
        </Link> : null}
        <Link href="/jobs" className="dashboard-action-card">
          <span className="icon-orb"><Icon name="briefcase" size={19} /></span>
          <span><strong>Explore opportunities</strong><small>Find published roles and apply with your best resume.</small></span>
          <Icon name="arrow-right" size={18} />
        </Link>
        <Link href="/assessments" className="dashboard-action-card">
          <span className="icon-orb"><Icon name="chart" size={19} /></span>
          <span><strong>Build interview readiness</strong><small>Practice skills aligned to the roles you pursue.</small></span>
          <Icon name="arrow-right" size={18} />
        </Link>
      </section>

      {data.market.jobCount > 0 ? <section className="dashboard-section market-section" aria-labelledby="market-heading">
        <div className="dashboard-section-heading">
          <div>
            <span className="eyebrow">Marketplace signals</span>
            <h2 id="market-heading">Skills in demand here</h2>
          </div>
          <p className="market-source">Based on {data.market.jobCount} published opportunities in GetResume AI over the past six weeks.</p>
        </div>

        {data.market.jobCount === 0 ? (
          <div className="market-empty">
            <Icon name="chart" size={22} />
            <div><strong>Market signals will appear as employers publish roles.</strong><p>We do not invent external market statistics or use a paid data provider.</p></div>
          </div>
        ) : (
          <div className="market-grid">
            <article className="market-card">
              <h3>New openings by week</h3>
              <div className="market-bars" role="img" aria-label="Published jobs by week">
                {data.market.weeklyOpenings.map((week) => (
                  <div className="market-bar-group" key={week.label}>
                    <span className="market-bar-value">{week.count}</span>
                    <span className="market-bar" style={{ height: `${Math.max(7, (week.count / maxWeeklyCount) * 100)}%` }} />
                    <span className="market-bar-label">{week.label}</span>
                  </div>
                ))}
              </div>
            </article>
            <article className="market-card">
              <h3>Most requested skills</h3>
              {data.market.skills.length ? (
                <ol className="market-skills">
                  {data.market.skills.map((skill) => (
                    <li key={skill.label}>
                      <span>{skill.label}</span>
                      <span className="market-skill-track"><span style={{ width: `${(skill.count / maxSkillCount) * 100}%` }} /></span>
                      <strong>{skill.count}</strong>
                    </li>
                  ))}
                </ol>
              ) : <p className="market-no-skills">Published job descriptions do not yet contain enough recognized skill signals.</p>}
            </article>
          </div>
        )}
      </section> : null}
    </main>
  );
}

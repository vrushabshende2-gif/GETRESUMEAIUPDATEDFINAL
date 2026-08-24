import { Icon } from "@/components/icons";
import type { RecruiterCandidateProfile } from "@/lib/recruiting/service";

export function RecruiterCandidateProfileView({ candidate }: { candidate: RecruiterCandidateProfile }) {
  const hasEvidence = candidate.experience.length || candidate.projects.length || candidate.skills.length || candidate.education.length || candidate.certifications.length;

  return <>
    <header className="hub-header recruiter-candidate-header">
      <div>
        <p className="hub-eyebrow">Discoverable candidate evidence</p>
        <h1>{candidate.name}<br /><em>{candidate.title}</em></h1>
        <p>This view contains the career evidence the candidate chose to share. Email, phone, address, and external contact links remain private.</p>
      </div>
      {candidate.match.targetJobTitle ? <div className="candidate-profile-fit"><span>Evidence fit for</span><b>{candidate.match.targetJobTitle}</b><strong>{candidate.match.score}<small>/100</small></strong></div> : null}
    </header>

    <div className="candidate-profile-layout">
      <aside className="candidate-profile-insights">
        <section>
          <p className="hub-eyebrow">Transparent matching</p>
          <h2>Why this profile surfaced</h2>
          <div className="candidate-profile-metric"><span>Requirement evidence</span><b>{candidate.match.score}%</b></div>
          <div className="candidate-profile-metric"><span>Concept alignment</span><b>{candidate.match.semanticScore}%</b></div>
        </section>
        {candidate.match.verifiedSignals.length ? <section>
          <p className="hub-eyebrow">Verified signals</p>
          <div className="candidate-profile-tags">{candidate.match.verifiedSignals.map((signal) => <span key={signal}><Icon name="shield" size={13} /> {signal}</span>)}</div>
        </section> : null}
        {candidate.match.matched.length ? <section>
          <p className="hub-eyebrow">Supported requirements</p>
          <ul className="candidate-profile-requirements candidate-profile-requirements--matched">{candidate.match.matched.slice(0, 6).map((requirement) => <li key={requirement}><Icon name="check" size={13} /> {requirement}</li>)}</ul>
        </section> : null}
        {candidate.match.missing.length ? <section>
          <p className="hub-eyebrow">Review in context</p>
          <ul className="candidate-profile-requirements">{candidate.match.missing.slice(0, 4).map((requirement) => <li key={requirement}>{requirement}</li>)}</ul>
        </section> : null}
      </aside>

      <article className="candidate-profile-resume" aria-label={`${candidate.name}'s shared resume evidence`}>
        {candidate.summary ? <section><h2>Profile</h2><p>{candidate.summary}</p></section> : null}
        {candidate.experience.length ? <section><h2>Experience</h2>{candidate.experience.map((experience) => <div className="candidate-profile-entry" key={experience.id}><div><h3>{experience.role}</h3><p>{experience.company}{experience.dates ? ` · ${experience.dates}` : ""}{experience.location ? ` · ${experience.location}` : ""}</p></div>{experience.bullets.length ? <ul>{experience.bullets.map((bullet) => <li key={bullet.id}>{bullet.text}</li>)}</ul> : null}</div>)}</section> : null}
        {candidate.projects.length ? <section><h2>Projects</h2>{candidate.projects.map((project) => <div className="candidate-profile-entry" key={project.id}><div><h3>{project.name}</h3><p>{project.dates}</p></div>{project.description ? <p>{project.description}</p> : null}{project.bullets.length ? <ul>{project.bullets.map((bullet) => <li key={bullet.id}>{bullet.text}</li>)}</ul> : null}</div>)}</section> : null}
        {candidate.skills.length ? <section><h2>Skills</h2><div className="candidate-profile-skills">{candidate.skills.map((skill) => <span key={skill}>{skill}</span>)}</div></section> : null}
        {candidate.education.length ? <section><h2>Education</h2>{candidate.education.map((education, index) => <div className="candidate-profile-entry" key={`${education.school}-${index}`}><h3>{education.degree}</h3><p>{education.school}{education.dates ? ` · ${education.dates}` : ""}</p></div>)}</section> : null}
        {candidate.certifications.length ? <section><h2>Certifications</h2>{candidate.certifications.map((certification) => <div className="candidate-profile-entry" key={certification.id}><h3>{certification.name}</h3><p>{certification.issuer}{certification.date ? ` · ${certification.date}` : ""}</p></div>)}</section> : null}
        {!hasEvidence ? <div className="candidate-profile-empty"><Icon name="document" size={22} /><p>This candidate has not added shareable career evidence yet.</p></div> : null}
      </article>
    </div>
  </>;
}

import Link from "next/link";

import { BrandMark } from "@/components/brand-mark";
import { Icon } from "@/components/icons";

const proofPoints = [
  ["97", "ATS-safe structure"],
  ["4.8×", "faster tailoring"],
  ["0", "invented claims"],
];

const steps = [
  {
    index: "01",
    title: "Bring your real story.",
    body: "Turn your experience, projects, skills, and wins into a private career profile you control.",
    icon: "spark" as const,
  },
  {
    index: "02",
    title: "Read the role beneath the buzzwords.",
    body: "We break down the job description into requirements, evidence, and the language recruiters are actually looking for.",
    icon: "scan" as const,
  },
  {
    index: "03",
    title: "Send a resume with receipts.",
    body: "Every suggested change is tied to your own confirmed experience. You approve every word before it leaves your desk.",
    icon: "check" as const,
  },
];

export default function Home() {
  return (
    <main className="marketing-page">
      <nav className="marketing-nav" aria-label="Primary navigation">
        <Link href="/" className="brand-link" aria-label="GetResume AI home">
          <BrandMark />
          <span>GetResume<span className="brand-accent">AI</span></span>
        </Link>

        <div className="marketing-nav__links">
          <a href="#how-it-works">How it works</a>
          <a href="#why-it-works">Why it works</a>
          <Link href="/jobs">Browse jobs</Link>
        </div>

        <div className="marketing-nav__actions">
          <Link className="text-link" href="/sign-in">Sign in</Link>
          <Link className="button button--small" href="/studio">Build my resume <Icon name="arrow-up-right" size={15} /></Link>
        </div>
      </nav>

      <section className="hero-section">
        <div className="hero-section__copy">
          <p className="eyebrow"><span className="pulse-dot" /> Career strategy, with receipts</p>
          <h1>
            Put your <em>real work</em>
            <br />in the room.
          </h1>
          <p className="hero-section__lede">
            Build a role-specific resume that reads beautifully to people and cleanly to applicant tracking systems. No keyword soup. No made-up achievements.
          </p>
          <div className="hero-section__actions">
            <Link className="button button--large" href="/studio">Start with my experience <Icon name="arrow-right" size={18} /></Link>
            <a className="play-link" href="#how-it-works"><span className="play-link__orb"><Icon name="play" size={14} /></span> See the method</a>
          </div>
          <div className="hero-proof" aria-label="Product proof points">
            {proofPoints.map(([value, label]) => (
              <div key={label} className="hero-proof__item">
                <strong>{value}</strong>
                <span>{label}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="hero-art" aria-label="A resume quality dashboard preview">
          <div className="hero-art__ray hero-art__ray--yellow" />
          <div className="hero-art__ray hero-art__ray--peach" />
          <div className="hero-art__ray hero-art__ray--aqua" />
          <div className="score-orbit score-orbit--outer" />
          <div className="score-orbit score-orbit--inner" />
          <div className="resume-fragment">
            <div className="resume-fragment__topline"><span className="resume-fragment__dot" /> Tailored for product roles</div>
            <p className="resume-fragment__name">Maya<br />Kapur</p>
            <div className="resume-fragment__rule" />
            <div className="resume-fragment__heading">Experience</div>
            <div className="resume-fragment__lines"><span /><span /><span /><span /></div>
          </div>
          <div className="score-card">
            <span>ROLE FIT</span>
            <strong>86</strong>
            <small>up 12 points</small>
          </div>
          <div className="evidence-card"><Icon name="check" size={15} /> Evidence linked to 9 requirements</div>
          <div className="floating-star">✦</div>
        </div>
      </section>

      <section id="how-it-works" className="method-section">
        <div className="section-kicker">A better way to tailor</div>
        <div className="method-heading">
          <h2>Not a template machine.<br />A <em>thinking partner.</em></h2>
          <p>Great resumes are not generated from thin air. They are composed from evidence, shaped for a role, and checked before they go out.</p>
        </div>
        <div className="method-grid">
          {steps.map((step) => (
            <article key={step.index} className="method-card">
              <div className="method-card__meta"><span>{step.index}</span><Icon name={step.icon} size={24} /></div>
              <h3>{step.title}</h3>
              <p>{step.body}</p>
              <span className="method-card__line" />
            </article>
          ))}
        </div>
      </section>

      <section id="why-it-works" className="belief-section">
        <p className="eyebrow eyebrow--dark">Built for the part nobody sees</p>
        <h2>Your resume has two audiences.<br /><em>Respect both.</em></h2>
        <div className="belief-grid">
          <div>
            <span className="belief-grid__number">01</span>
            <h3>People need a story.</h3>
            <p>We give your strongest work a clear point of view—not a list of duties dressed up with adjectives.</p>
          </div>
          <div>
            <span className="belief-grid__number">02</span>
            <h3>Systems need structure.</h3>
            <p>Every document is checked for extraction order, contact details, section structure, density, and requirement coverage.</p>
          </div>
          <div>
            <span className="belief-grid__number">03</span>
            <h3>You need control.</h3>
            <p>Nothing gets added without evidence. Every recommendation has a reason, and every change is yours to accept or ignore.</p>
          </div>
        </div>
      </section>

      <section className="cta-section">
        <div><p className="eyebrow"><span className="pulse-dot" /> Your next role is not generic</p><h2>Neither should<br />your resume be.</h2></div>
        <Link href="/studio" className="button button--light button--large">Build my first version <Icon name="arrow-right" size={18} /></Link>
      </section>

      <footer className="site-footer">
        <Link href="/" className="brand-link"><BrandMark /><span>GetResume<span className="brand-accent">AI</span></span></Link>
        <p>Made for evidence-led career moves.</p>
        <div><Link href="/jobs">Jobs</Link><Link href="/sign-in">Sign in</Link><a href="mailto:hello@getresume.ai">Contact</a></div>
      </footer>
    </main>
  );
}

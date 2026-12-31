# GetResume AI

An evidence-led resume platform that helps candidates tailor ATS-friendly resumes to a job description without fabricating their experience. It also includes public job publishing, recruiter workspaces, explicit candidate visibility controls, skills assessments, review links, and account privacy controls.

## What is included

- Email/password accounts with six-digit verification and password reset, hashed passwords, HTTP-only sessions, rate limits, and candidate/recruiter/admin roles. Resetting a password revokes every active session.
- A resume studio with verified identity lock, autosave, immutable version history, tailored branches, frozen review links, explainable ATS diagnostics, and real server-generated PDF downloads.
- Gemini API generation with an explicit consent checkbox and accept/discard controls. The prompt omits email, phone, location, and website; it only sends career evidence plus the supplied job description. Generation requests are traced, input-hashed, and cached for 24 hours per user.
- Private career preferences, ranked candidate job feeds, immutable-revision job applications, and organization-isolated recruiter workspaces with explainable, opt-in candidate ranking.
- Short, server-scored assessments that add a verified signal only after a passing score.
- Candidate privacy controls, data export, and permanent account deletion.
- A responsive orange, cream, plum, yellow, and aqua interface with empty, error, robots, and sitemap states.

## Free-only operating model

The application uses free/open-source runtime dependencies: Next.js, Neon’s serverless PostgreSQL driver, SQLite for local one-instance development, pdf-lib, native `fetch`, and Docker. It deliberately has no paid AI fallback or payment integration.

For AI, configure a Google Gemini Developer API key that remains on its Free Tier. The default model is gemini-3.1-flash-lite; it is configurable because provider availability and free quotas can change. The free tier has rate limits and may use submitted content to improve the provider's products, so the product requires informed opt-in before a generation request. Do not add billing or a paid fallback if the zero-cost constraint must remain absolute. ATS diagnostics are deterministic guidance, not a guarantee of an ATS pass or job outcome.

For verification email, configure a Resend API key with Sending access. During local testing use `GetResume AI <onboarding@resend.dev>` as `EMAIL_FROM`; this sender can deliver only to the email address connected to your Resend account. Verify your own domain in Resend before inviting real users. JWTs are used only for session security; they cannot send email.

## Local setup

1. Install Node.js 22 or later.
2. Copy .env.example to .env.
3. Fill GEMINI_API_KEY for AI generation, then set RESEND_API_KEY and EMAIL_FROM for email delivery.
   To provision a platform administrator securely, add their exact verified email to ADMIN_EMAILS before they sign up.
   For a Vercel deployment, also add a free Neon pooled PostgreSQL connection string as DATABASE_URL and run `npm run db:migrate:postgres` once.
4. Install packages and run the application:

    npm install
    npm run dev

Open http://localhost:3000. Without email configuration in development, the verification code is shown only in the local sign-up flow. In production, Resend configuration is required and OTPs are never returned to the browser.

## Commands

    npm run dev
    npm run lint
    npm test
    npm run build
    npm run start
    npm run preflight:deploy
    npm run db:migrate:postgres
    npm run db:import:sqlite

## Docker

Create .env from .env.example, then run:

    docker compose up --build

SQLite data is mounted in the named getresume-data volume. It is a cost-free local and one-instance option. For Vercel or any serverless deployment, configure Neon Postgres so data persists across invocations and deployments.

`Dockerfile` includes a health check at `/api/health` and `.dockerignore` ensures `.env` is never baked into the image. Run SQLite mode only as **one long-lived instance with a persistent volume**. For serverless or multi-instance use, set `DATABASE_URL` so the same application runs on the included shared Postgres adapter.

### Neon Postgres for a zero-cost serverless deployment

The runtime has one asynchronous repository layer. It uses SQLite when no `DATABASE_URL` is configured locally and uses Postgres automatically outside test mode when a `DATABASE_URL` is present. The user-facing contracts—accounts, locked contacts, resumes, revisions, ATS history, AI traces, queue tasks, and audit logs—remain the same.

1. Create a free Neon project and copy its **pooled** PostgreSQL connection string. Put it in `DATABASE_URL` locally and in Vercel’s Production environment variables. Never commit it.
2. Apply the idempotent schema once:

       npm run db:migrate:postgres

3. If local SQLite already contains accounts or resumes, first run `npm run backup:db`, then migrate those rows safely:

       npm run db:import:sqlite

   Existing matching rows are preserved. The older `scripts/export-sqlite-to-postgres.mjs` remains available when using a local `psql` workflow.
4. Deploy with `DATABASE_URL` set. The `/api/health` response reports `databaseDriver: "postgres"` when the app is using persistent Postgres.

Neon’s free allowance and Vercel Hobby limits can change, and a hobby deployment is appropriate for a personal/portfolio launch rather than a contractual production SLA. The application has no paid database, worker, or AI fallback.

For the studio and privacy update, run `npm run db:migrate:postgres` against the existing Neon database before deploying the app. The migration adds private job targets and review link preferences. It turns candidate discoverability off once because the old default did not record who explicitly opted in. Existing candidates can enable it again in Settings. New review links expire, and older links show no contact card after migration. Users can revoke their older links from the Share dialog.

The follow-up migration adds administrator-managed organization verification. Only verified organizations can browse candidates who enabled discovery. Existing job postings and direct applications retain their usual access. Administrators should confirm an organization's identity and the recruiter's authority before marking it verified.

Before deploying, run `npm run preflight:deploy`. It checks that required production configuration exists without printing any secret value, warns about Resend’s development sender, and refuses a launch that omits the protected task-runner secret.

### SQLite backup

For the supported one-instance deployment, create an online SQLite backup before releases and on a regular schedule:

    npm run backup:db

The command reads DATABASE_PATH (or data/getresume.db) and writes a timestamped copy to backups/ by default. Set DATABASE_BACKUP_DIR to place backups on a mounted storage path. Copy encrypted backups off the host according to your retention policy; the local backups directory is intentionally ignored by Git.

### Durable background tasks

The application has a durable outbox for expired OTP/session cleanup and every full Gemini workflow: résumé drafts, career positioning, interview preparation, recruiter job-description review, and builder-wide assistant proposals. Configure `TASK_RUNNER_SECRET` with a long random value (for example, `node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"`). On a long-lived Node host, the production entrypoint invokes its protected internal task route shortly after startup and every 15 seconds. On a Vercel-style serverless host, every authenticated generation-status request advances one durable task before reading its own status, so no paid always-on worker or cron is required. The worker claims tasks transactionally, retries failures with bounded backoff, redacts contact details from the AI job payload, validates cached and generated output before it is shown, and records terminal failures.

## Key folders

    src/app                 Pages, route handlers, route metadata, and layout CSS
    src/components          Interactive studio, auth, jobs, review, assessment, and recruiter UI
    src/lib/ai              Gemini prompt boundary, trace/cache gateway, response validation, and rate limiting
    src/lib/auth            Password hashing, OTPs, sessions, and visibility updates
    src/lib/db              SQLite/Postgres adapter, schema, and resume persistence
    src/lib/assessments     Question catalog and server-side scoring
    src/lib/recruiting      Organization, job publishing, and privacy-aware candidate ranking
    src/lib/pdf             Server-side ATS-safe PDF generator

## Security and data notes

- Passwords use scrypt with a unique salt. OTPs and session tokens are stored as hashes.
- Sessions are opaque, HTTP-only, same-site cookies - not email-sending JWTs.
- Resume name and email are locked to the verified account when saving or exporting.
- API routes enforce session and role checks where required. Public review comments and auth endpoints are rate-limited.
- Rate-limit counters use hashed keys in the datastore so limits survive application restarts; an in-memory fallback is used only if the datastore is temporarily unavailable.
- Share links use long random tokens stored only as hashes.
- Saved changes produce immutable resume revisions; restoring a version creates a new revision rather than deleting history. Review links and submitted applications point to a specific revision.
- Candidate marketplace visibility is opt-in and stored per account. Recruiter views intentionally omit candidate contact details.
- AI output is treated as an untrusted draft and may edit only the existing summary and existing bullet IDs. The user must review it before saving/exporting.
- Global headers provide CSP, clickjacking protection, MIME-sniffing protection, a strict referrer policy, and a restricted browser-permissions policy.

## Verification performed

The project is checked with ESLint, Vitest, and a production Next.js build. Browser-based end-to-end verification should be run after placing your own environment secrets in .env, because email delivery and Gemini generation must use your accounts.

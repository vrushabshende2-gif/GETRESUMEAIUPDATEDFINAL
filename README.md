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

The application uses free/open-source runtime dependencies: Next.js, SQLite, pdf-lib, native `fetch`, and Docker. It deliberately has no paid AI fallback or payment integration.

For AI, configure a Google Gemini Developer API key that remains on its Free Tier. The default model is gemini-3.1-flash-lite; it is configurable because provider availability and free quotas can change. The free tier has rate limits and may use submitted content to improve the provider's products, so the product requires informed opt-in before a generation request. Do not add billing or a paid fallback if the zero-cost constraint must remain absolute. ATS diagnostics are deterministic guidance, not a guarantee of an ATS pass or job outcome.

For verification email, configure a Resend API key with Sending access. During local testing use `GetResume AI <onboarding@resend.dev>` as `EMAIL_FROM`; this sender can deliver only to the email address connected to your Resend account. Verify your own domain in Resend before inviting real users. JWTs are used only for session security; they cannot send email.

## Local setup

1. Install Node.js 22 or later.
2. Copy .env.example to .env.
3. Fill GEMINI_API_KEY for AI generation, then set RESEND_API_KEY and EMAIL_FROM for email delivery.
   To provision a platform administrator securely, add their exact verified email to ADMIN_EMAILS before they sign up.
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

## Docker

Create .env from .env.example, then run:

    docker compose up --build

SQLite data is mounted in the named getresume-data volume. Use a managed, encrypted database before treating a multi-instance deployment as production-ready; local SQLite is intentionally chosen here to keep the project cost-free and self-contained.

`Dockerfile` includes a health check at `/api/health` and `.dockerignore` ensures `.env` is never baked into the image. Run this SQLite build as **one long-lived instance with a persistent volume**. Do not deploy it as a serverless or horizontally scaled service: the database file and in-memory rate limits are instance-local. A future multi-instance launch needs credentials for a managed Postgres database, shared rate-limit store, and object storage; those third-party accounts have not been configured in this repository.

### Managed Postgres preparation

The repository contains a dependency-free migration package for a free-tier PostgreSQL provider such as Neon. It prepares the schema and exports the existing SQLite data, but it does not silently switch the running application to a different database backend.

1. Create an empty Postgres database and set `DATABASE_URL` only in your shell or deployment environment.
2. Apply [schema.sql](infra/postgres/schema.sql) with your provider’s `psql` connection command.
3. Export and import the local data:

       node scripts/export-sqlite-to-postgres.mjs | psql "$DATABASE_URL"

4. Verify row counts and a candidate/recruiter workflow in a staging environment before enabling a multi-instance runtime.

The application runtime still deliberately uses SQLite until an asynchronous Postgres repository migration is completed and tested; setting `DATABASE_URL` alone does not redirect production traffic.

Before deploying, run `npm run preflight:deploy`. It checks that required production configuration exists without printing any secret value, warns about Resend’s development sender, and refuses a launch that omits the protected task-runner secret.

### SQLite backup

For the supported one-instance deployment, create an online SQLite backup before releases and on a regular schedule:

    npm run backup:db

The command reads DATABASE_PATH (or data/getresume.db) and writes a timestamped copy to backups/ by default. Set DATABASE_BACKUP_DIR to place backups on a mounted storage path. Copy encrypted backups off the host according to your retention policy; the local backups directory is intentionally ignored by Git.

### Durable background tasks

The application has a durable SQLite outbox for expired OTP/session cleanup and every full Gemini workflow: résumé drafts, career positioning, interview preparation, recruiter job-description review, and builder-wide assistant proposals. Configure `TASK_RUNNER_SECRET` with a long random value (for example, `node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"`). The production entrypoint invokes its protected internal task route shortly after startup and every 15 seconds, so the browser can safely poll a durable generation ID instead of holding one long AI request open. The worker claims tasks transactionally, retries failures with bounded backoff, redacts contact details from the AI job payload, validates cached and generated output before it is shown, and records terminal failures. For a managed multi-instance deployment, keep the same task contract but move the table/worker to a shared Postgres-backed queue.

## Key folders

    src/app                 Pages, route handlers, route metadata, and layout CSS
    src/components          Interactive studio, auth, jobs, review, assessment, and recruiter UI
    src/lib/ai              Gemini prompt boundary, trace/cache gateway, response validation, and rate limiting
    src/lib/auth            Password hashing, OTPs, sessions, and visibility updates
    src/lib/db              SQLite schema and resume persistence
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

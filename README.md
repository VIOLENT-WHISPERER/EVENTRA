# Eventra — Event Made Easy

Integrated event management platform for colleges, clubs, communities, and professional networks. Built with Next.js App Router, TypeScript, Tailwind CSS, Prisma, Auth.js (database sessions), `pdf-lib`, `qrcode`, `html5-qrcode`, Recharts, Vitest, and Playwright.

## Quick Start

1. **Install dependencies**

   ```bash
   npm install
   ```

2. **Configure environment**

   Copy `.env.example` to `.env` (already pre-configured for local SQLite development):

   ```bash
   cp .env.example .env
   ```

   Key variables:
   - `DATABASE_URL`: Defaults to `file:./dev.db` (SQLite for local development). For PostgreSQL in production, update `prisma/schema.prisma` `datasource db { provider = "postgresql" }` and set `DATABASE_URL="postgresql://..."`.
   - `AUTH_SECRET`: 32+ character secret used by Auth.js and ticket token HMAC derivation.
   - `APP_URL`: Base URL (default `http://localhost:3000`).
   - `APP_CURRENCY` / `APP_LOCALE`: Defaults to `INR` / `en-IN`.
   - `STORAGE_DRIVER` / `UPLOAD_DIR`: Defaults to `local` / `./storage/uploads`.
   - `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`: Optional. Without SMTP credentials, notifications are delivered in-app only and the UI explicitly states that emails are not sent.

3. **Run migrations and seed demo data**

   ```bash
   npx prisma migrate deploy
   npm run db:seed
   ```

4. **Start the development server**

   ```bash
   npm run dev
   ```

   Open `http://localhost:3000`.

## Deploying to Vercel (Zero Local Requirements After Deploy)

Once pushed to GitHub and deployed to Vercel, nothing needs to run locally:

1. **Create a PostgreSQL database** (e.g. **Neon**, **Supabase**, or **Vercel Postgres**) and copy its `postgresql://...` connection string.
2. **Import your GitHub repository in Vercel** and set these Environment Variables in **Vercel → Project Settings → Environment Variables**:
   - `DATABASE_URL`: your `postgresql://...` connection string
   - `AUTH_SECRET`: a random 32+ character secret
   - `AUTH_TRUST_HOST`: `true`
   - `APP_URL`: `https://<your-vercel-domain>.vercel.app`
   - `APP_CURRENCY`: `INR`
   - `APP_LOCALE`: `en-IN`
3. **Deploy**: Vercel automatically runs `npm run vercel-build` (`scripts/vercel-build.mjs`), which detects your PostgreSQL `DATABASE_URL`, generates the PostgreSQL Prisma Client from `prisma/schema.postgres.prisma`, pushes the schema (`prisma db push`), seeds the database once if empty, and builds Next.js.

## Seeded Demo Accounts

All seeded demo entities are flagged `is_demo = true` in the database and labelled **Demo data** in the UI.  
Password for all seeded accounts: `Eventra123!`

| Role | Name | Email |
| --- | --- | --- |
| Super Admin | Aarav Mehta | `admin@eventra.local` |
| Nexus Engineering Society — Owner | Priya Nair | `owner.nexus@eventra.local` |
| Nexus Engineering Society — Organiser | Rohan Kulkarni | `organiser.nexus@eventra.local` |
| Nexus Engineering Society — Volunteer Lead | Sneha Verma | `volunteer.nexus@eventra.local` |
| Civic Builders Collective — Owner | Vikram Rao | `owner.civic@eventra.local` |
| Civic Builders Collective — Organiser | Ananya Sen | `organiser.civic@eventra.local` |
| Civic Builders Collective — Volunteer Lead | Kabir Joshi | `volunteer.civic@eventra.local` |
| Participant (Public Passport `/p/diya-sharma`) | Diya Sharma | `diya@eventra.local` |
| Participant | Arjun Patel | `arjun@eventra.local` |
| Participant | Meera Iyer | `meera@eventra.local` |
| Participant | Siddharth Das | `siddharth@eventra.local` |
| Participant | Neha Kapoor | `neha@eventra.local` |
| Participant | Karan Malhotra | `karan@eventra.local` |
| Participant | Tara Menon | `tara@eventra.local` |

## Testing

- **Unit & Concurrency Tests (Vitest)**

  Covers the RBAC permission matrix (363 role/action assertions), 32-byte token hashing, parallel last-seat registration concurrency, waitlist promotion, parallel QR scan concurrency, check-in outcomes & reversals, rule-driven achievements, renormalised Event DNA scoring, all DNA issue rules, budget math, and schedule overlap detection:

  ```bash
  npm test
  ```

- **Typecheck & Production Build**

  ```bash
  npm run typecheck
  npm run build
  ```

- **End-to-End Tests (Playwright)**

  Tests the full lifecycle (sign up, browse, org setup, event creation + moderation, registration, QR ticket, scanner check-in, Passport stamp, achievement unlock, certificate issue/verify/PDF, Event DNA issue detection & resolution, event completion & Event Memory report, prior-edition insights, admin suspension) plus failure paths:

  ```bash
  npm run test:e2e
  ```

## Scheduled Jobs

- **24-hour Event Reminder Job**: Sends idempotent `EVENT_REMINDER` in-app (and SMTP if configured) notifications to confirmed attendees of `PUBLISHED` events starting within 24 hours.
  - Run via CLI / cron: `npx tsx scripts/run-reminders.ts`
  - Or trigger from `/admin` → **Event DNA & Settings** → **Run 24h Event Reminder Job**.

## Documentation & Architecture

- Modular domain services live in `src/server/*` (`access`, `achievements`, `admin`, `analytics`, `attendance`, `audit`, `auth`, `budget`, `certificates`, `dna`, `events`, `feedback`, `notifications`, `organisations`, `passport`, `registrations`, `sessions`, `storage`, `tasks`, `tickets`).
- [docs/event-dna.md](docs/event-dna.md): Event DNA weighting, renormalisation, issue detection rules, Planning Assistant defaults, and Event Memory.
- [docs/permissions.md](docs/permissions.md): Role permission matrix and security architecture.

## Known Limitations

- **Local SQLite for development**: PostgreSQL is the target production database; local development uses SQLite (`file:./dev.db`) with in-process write-transaction serialisation in `src/lib/prisma.ts`. Switching to PostgreSQL requires updating `prisma/schema.prisma` provider to `postgresql` and creating PostgreSQL migrations.
- **In-memory rate limiting**: Rate limiting in `src/lib/rate-limit.ts` uses an in-memory sliding window map suitable for single-instance deployments; multi-instance deployments should swap in a Redis/database store.
- **S3 storage adapter**: `LocalDiskStorageAdapter` is active by default; S3 environment variables are reserved in `.env.example` for extending `getStorageAdapter()`.
- **Optional SMTP**: Without SMTP credentials, notifications remain in-app only.

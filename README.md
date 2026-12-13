# Secure Banking Fund Transfer & Transaction Reconciliation System

A production-deployable core-banking backend and dual-portal web application implementing atomic double-entry bookkeeping, idempotent fund transfers with ordered row locks, distributed saga orchestration, and algorithmic transaction reconciliation.

Based on the research paper: *"Secure Banking Fund Transfer and Transaction Reconciliation System"*.

---

## Architecture & Tech Stack

- **Backend (`server/`):** Node.js 20+, TypeScript, Express, raw SQL via `pg` (no ORM on money/ledger paths), `argon2`, `jsonwebtoken`, `otplib`, `zod`, `helmet`, `pdfkit`, `csv-parse`.
- **Database:** PostgreSQL 16/18 (`BIGINT` whole-paise amounts, UUID PKs, `CHECK` constraints for non-negative customer balance & maker ≠ checker, `BEFORE UPDATE OR DELETE` append-only triggers on `ledger_entries` & `audit_log`).
- **Frontend (`web/`):** React 18, Vite, TypeScript, Tailwind CSS (light/dark persisted in `localStorage`), React Router, TanStack Query v5, Recharts, Lucide React, live SSE updates.
- **Background Workers:** Transactional Outbox Relay (2s poll → `notifications` + SSE), Recovery Job (10s poll on stuck `PENDING` sagas), NEFT Batch Processor (60s cycle + manual trigger).
- **Optional Infrastructure (`docker-compose.yml`):** Postgres starts by default; Redis & RabbitMQ are under `--profile full`, with clean in-memory / Postgres / outbox-relay fallbacks when unset.

---

## Quick Start & Deployment

### Prerequisites
- Node.js 20+
- PostgreSQL 16+ (via `docker compose up -d`, local PostgreSQL, or automatic `embedded-postgres` fallback if Docker is unavailable)

### Development Mode
```bash
cp .env.example .env
docker compose up -d          # optional if using local/embedded Postgres
npm install                   # installs root, server, and web dependencies
npm run setup                 # runs SQL migrations and seeds demo data
npm run dev                   # starts API (http://localhost:4000) & Web (http://localhost:5173)
```

### Production Build & Deploy
```bash
npm run build                 # compiles server TypeScript -> server/dist and builds web -> web/dist
NODE_ENV=production npm start # serves API + static React SPA bundle on port 4000
```

### Testing & Reset
```bash
npm test                      # runs all 26 Jest tests against isolated secure_banking_test DB + coverage
npm run reset                 # drops, migrates, and freshly re-seeds the database
```

---

## Demo Accounts (Password for all: `Demo@12345`)

| Role | Email | Purpose |
|---|---|---|
| **Admin (Maker)** | `admin1@bank.test` | Full admin; proposes reconciliation exceptions & edits limits |
| **Admin (Checker)** | `admin2@bank.test` | Full admin; approves Maker proposals (`approved_by <> proposed_by`) |
| **Teller** | `teller@bank.test` | KYC verification, account activation/freeze, transfer retries |
| **Auditor** | `auditor@bank.test` | Strictly read-only across all views (`403` on writes, UI buttons hidden) |
| **Customer (Verified)** | `rahul@bank.test` | Verified customer with 2 active accounts (`401234567890`, `401234567891`) |
| **Customer (Verified)** | `priya@bank.test` | Verified customer with 1 active account (`402345678901`) |
| **Customer (KYC Pending)** | `newuser@bank.test` | Unverified customer to test KYC queue & account creation block |

---

## Troubleshooting

- **Port 4000 or 5173 in use:** Check running Node processes (`Get-Process node` on Windows) or change `PORT` in `.env`.
- **Docker not running / unavailable:** Ensure PostgreSQL is running locally or let `npm run dev` launch the bundled `embedded-postgres` cluster automatically on port `5432` (stored in `.pgdata/`).
- **Re-seeding corrupted state:** Run `npm run reset` at the repo root to cleanly drop tables, reapply triggers/migrations, and seed fresh accounts and ~40 balanced historical transfers.

---

## Limits of the Simulation

External transfers (`IMPS` / `NEFT`) communicate over real HTTP with the simulated bank service mounted at `/bank`. Unlike production NPCI/RBI clearing networks, this simulator has **no partial settlement, no clearing cut-off windows, and no chargebacks**. All UI surfaces label this clearly as `SIMULATED BANK`.

# Ledgerly

**Know where every rupee goes.**

Ledgerly is a modular, mobile-first **Project-Based Financial Management Progressive Web Application (PWA)** designed for construction contractors, freelancers, event organizers, consultants, property managers, and small businesses.

---

## 1. Core Architectural Principle

**Supabase PostgreSQL is the authoritative database and single source of truth.**
Google Sheets is an asynchronous live mirror. Google Drive stores independent dated backup snapshots.

```text
USER ACTION
   ↓
LEDGERLY PWA (React + TypeScript + IndexedDB Offline Queue)
   ↓  [Hop 1: Idempotent Client UUID Upsert]
SUPABASE POSTGRESQL (17 Tables + Strict Workspace RLS)
   ↓  [Confirmed DB Change -> Non-Blocking Outbox Trigger]
DURABLE SYNC QUEUE (public.sync_jobs + FOR UPDATE SKIP LOCKED)
   ↓  [Hop 2: Supabase Edge Functions + Exponential Backoff]
GOOGLE SHEETS MIRROR (sync_mappings) & GOOGLE DRIVE SNAPSHOTS (backup_history)
```

Google outages never block or invalidate a confirmed Supabase transaction.

---

## 2. Database Schema (17 Tables + Private Token Vault)

Run [001_ledgerly_schema.sql](supabase/migrations/001_ledgerly_schema.sql) in your Supabase SQL Editor or via `supabase db push`.

Tables created:
1. `profiles` (auto-populated on Auth signup)
2. `workspaces` (multi-industry, multi-currency)
3. `workspace_members` (`owner`, `admin`, `member`, `viewer` with covering index)
4. `projects` (budgets, dates, client links, industry templates)
5. `contacts` (clients, suppliers, contractors, workers)
6. `categories` (user-customizable; never hardcoded in math)
7. `accounts` (bank, UPI, cash, petty cash, credit)
8. `transactions` (`amount_paise BIGINT`, income/expense/transfer, refunds, reversals)
9. `budgets` (project, category, monthly scopes)
10. `payment_obligations` (receivables, payables, advances, partial payments)
11. `transaction_attachments`
12. `transaction_tags`
13. `google_integrations` (public status/folder metadata only)
14. `sync_jobs` (durable transactional outbox with pending deduplication index)
15. `sync_mappings` (maps Supabase UUID -> Google Sheet row index for zero-duplicate incremental upserts)
16. `backup_jobs`
17. `backup_history` (verified dated snapshots with SHA-256 checksums)
- Plus `private.google_oauth_tokens` (AES-256-GCM encrypted refresh tokens isolated in a non-exposed schema, never readable from the browser).

---

## 3. Supabase Setup

1. Create a free Supabase project and run [supabase/migrations/001_ledgerly_schema.sql](supabase/migrations/001_ledgerly_schema.sql).
2. Enable **Email/Password** and **Google** providers under **Authentication -> Providers**.
3. Add your app URL (e.g. `http://localhost:5173/` and production URL) under **Authentication -> URL Configuration**.
4. Copy `.env.example` to `.env` and fill in `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`.

---

## 4. Google OAuth, Sheets & Drive Setup (Server-Side Edge Functions)

1. In Google Cloud Console, enable **Google Sheets API** and **Google Drive API**.
2. Create an OAuth 2.0 Client ID (Web application) with your Ledgerly URL as Authorized Redirect URI.
3. Generate a 32-byte base64 AES-256 key (`openssl rand -base64 32`) and set Edge Function secrets:
   ```bash
   supabase secrets set GOOGLE_CLIENT_ID=... GOOGLE_CLIENT_SECRET=... TOKEN_ENCRYPTION_KEY_B64=...
   ```
4. Deploy the 3 Edge Functions:
   ```bash
   supabase functions deploy google-oauth
   supabase functions deploy sync-google-sheets
   supabase functions deploy drive-backup
   ```
5. Optionally schedule `sync-google-sheets` every 5 minutes via Supabase Cron (`pg_cron` + `pg_net`) so queued changes sync automatically even when no browser tab is open.

---

## 5. Financial Correctness Guarantees

Centralized in [src/core/finance.ts](src/core/finance.ts):
- All monetary values use integer minor units (`amountPaise`).
- `Net Cash Flow = Income Received - Expenses Paid`.
- Internal transfers never inflate income or expenses.
- Refunds/reversals subtract cleanly from their bucket.
- Pending receivables and unpaid payables are tracked separately and never counted as received/paid cash until recorded.

---

## 6. Backup, Export & Restoration

- **Excel Export (`.xlsx`):** Multi-sheet formatted workbooks (Summary, Transactions with auto-filter, Category Breakdown, Payment Obligations) generated client-side via lazy-loaded ExcelJS.
- **Dated Backups & Restore:** Download verified JSON workspace snapshots or push dated snapshots to Google Drive via `drive-backup`. Restore any snapshot into a fresh workspace from **Backup & Sync -> Restore from JSON Backup**.

---

## 7. Local Development & Testing

```bash
npm install
npm test        # Vitest financial correctness & backup restore tests
npm run build   # TypeScript check + Vite production PWA build
npm run dev     # Start local dev server
```

---

## 8. Known Limitations

- **Google Sheets sync is one-way (`Supabase -> Google Sheets`)** in v1.0; manual edits inside Google Sheets will not overwrite Supabase.
- **Free Supabase projects** pause after 7 days of inactivity on the free tier; scheduled `pg_cron` pings or active usage keep them awake.
- **Offline mode without Supabase credentials** persists cleanly to local IndexedDB in the browser; connect Supabase in `.env` for multi-device cloud persistence, team roles, and Google Edge Function sync.

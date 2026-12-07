# Tutor Payments Tracker

A web app for a college Distance Education office that pays tutors **per registration**. It replaces a manual process of counting registrations from student-system reports and building a payroll spreadsheet by hand.

> **About this repository.** I built the original for a college's Distance Education office during a contract in fall 2026. This is a generic portfolio version: the institution's name, branding, email addresses, payroll account number, pay rates and hosting details have been replaced with placeholders, and it has never contained real student or tutor data. All data in the tests and demo is fictional.

## What it does

1. **Upload reports.** Staff upload the student system's (Banner/Argos) Course Summary and Multi-Class List exports as `.xlsx`. The readers handle several report layouts and reject reports that don't fit the term.
2. **Work out what to claim.** The app applies the office's pay rules (below) to find the base list, late registrations and completions that haven't been claimed yet.
3. **Finalize for Payroll.** Each batch is recorded permanently, so every registration is claimed **exactly once**. The app produces the Payroll memo as an Excel workbook in Payroll's own layout (with live formulas), plus a payment statement per tutor (HTML, Excel or CSV) and draft emails to each tutor.
4. **Track submission.** Staff mark each tutor's batch as submitted, with a full audit trail.

Other tabs compare two class-list uploads (added / dropped / newly completed), show term statistics, and list every action in an activity log. Built-in guides and a practice mode walk new staff through the workflow on sample data.

## Pay rules

| Rule | Detail |
|---|---|
| Baseline | Everyone registered on **day 18** of the term (start + 18 days, editable per term) is paid in the first batch. |
| Late registrations | After the baseline, new registrations are claimed whenever the office chooses. Each is paid once per course; dropping and re-registering is not paid again. |
| Who counts | Registration codes AU, IR, PR and RE count. Waitlists and every dropped/withdrawn code do not. |
| Completions | A separate fee per learner whose final grade is a number above 0, payable even after the term is archived (late grades are common). |
| Rate classes | Faculty and vocational rates for registration and completion, editable in Settings. (The rates in this repo are placeholders.) |

## Stack

- **Front end:** React 19, TypeScript, Vite, Mantine UI
- **Back end:** Supabase: Postgres with row-level security, invite-only Auth, Edge Functions (Deno), `pg_cron`, Vault
- **Integration:** Brightspace Valence API with OAuth 2.0 client credentials (optional nightly class-list sync)
- **Testing:** Node test runner, embedded Postgres (PGlite) for database tests, Playwright for end-to-end guide tests

## Security and data handling

- Sign-in is invite only; public sign-up is off.
- Every table has row-level security. Writes go through `security definer` functions that check the caller and write to an **append-only audit log**.
- Snapshots, comparisons and finalized payroll batches are append-only by design; mistakes are undone with explicit, logged undo tools.
- Intended to be hosted in a Canadian Supabase region. No real data belongs in the repository; tests use made-up people and IDs.

## Checks

- `npm test` runs everything: the file readers and memo builders (`src/**/*.test.ts`) and the database test.
- `npm run test:db` runs just the database: every migration (except the `pg_cron` one) in an embedded Postgres, with no Docker, plus the payment rules, RLS and the audit trail.
- `npm run test:e2e` runs the Playwright guide tests.
- `npm run build` and `npm run lint`.

## Run it locally

1. `npm install`
2. Copy `.env.example` to `.env` and fill in your Supabase URL and publishable key, **or** run the local sandbox: `npx supabase start`, then `npm run dev:sandbox` (log in as `dev` / `devpassword`).
3. `npm run dev`

## Database

Everything (tables, row-level security, functions, the audit log, the scheduled sync) is created by the migrations in `supabase/migrations/`, run in filename order. Nothing needs to be seeded: rates are set in Settings, and courses and class lists come from uploads.

### Set up a database

1. Create a Supabase project: region Canada (Central), Data API on, "Automatically expose new tables" off, automatic RLS on.
2. Apply the schema, either way:
   - CLI: `npx supabase link --project-ref <ref>` then `npx supabase db push`
   - SQL Editor (if your network blocks database connections): build one file and paste it in a single run:
     ```bash
     cat supabase/migrations/*.sql > setup.sql
     ```
3. In the SQL Editor, once: `select vault.create_secret('https://<ref>.supabase.co', 'project_url');`
4. Brightspace keys and functions:
   ```bash
   npm run keys:generate
   npx supabase secrets set --env-file supabase/.env.keys --project-ref <ref>
   npx supabase secrets set BRIGHTSPACE_HOST=<host> BRIGHTSPACE_CLIENT_ID=<id> "BRIGHTSPACE_SCOPE=enrollment:orgunit:read organizations:organization:read orgunits:course:read" --project-ref <ref>
   npx supabase functions deploy jwks --no-verify-jwt --use-api --project-ref <ref>
   npx supabase functions deploy sync-next --no-verify-jwt --use-api --project-ref <ref>
   npx supabase functions deploy lookup-course-names --no-verify-jwt --use-api --project-ref <ref>
   npx supabase functions deploy brightspace-access --no-verify-jwt --use-api --project-ref <ref>
   ```
   Delete `supabase/.env.keys` afterwards. Register the Brightspace OAuth app with JWKS URL `https://<ref>.supabase.co/functions/v1/jwks`; its scopes must include every scope in `BRIGHTSPACE_SCOPE`.
   Brightspace is optional: skip this step and the app works on uploads alone.
5. Authentication:
   - turn off "Allow new users to sign up", then add users (Auto Confirm);
   - turn off "Secure email change";
   - URL Configuration: set the Site URL to the hosted app's address and add it to Redirect URLs (password-reset links
     go there).
6. Make at least one admin (can reset staff passwords), in the SQL Editor:
   `insert into app_admins (user_id) select id from auth.users where email = '<their email>';`
7. Host the site: any static host. Build `npm run build`, serve `dist/` (single-page app: unknown paths fall back to
   `index.html`), with env `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY` and `NODE_VERSION=22`. On Cloudflare
   Pages: connect the GitHub repo, build command `npm run build`, output `dist`.

## Layout

- `src/` the app, one folder per tab:
  - `payments/` the Payments tab (`Payments.tsx`), its tables, `Uploads.tsx` (upload + confirm), `payrollMemo.ts` (payroll CSV and payment statements)
  - `courses/` the Courses tab, course drawer, Brightspace course list
  - `compare/` the Compare tab (Banner class lists, Brightspace scans)
  - `imports/` readers for the Banner/Argos exports and pasted memos, each with a `.test.ts`
  - `lib/` shared bits: Supabase client, preferences, brand colours, term names
  - `App.tsx`, `main.tsx`, `Settings.tsx` at the top
- `supabase/migrations/` schema, RLS, append-only triggers, `create_snapshot()`, `new_students()`, `export_new_students()`, nightly schedule
- `supabase/functions/sync-next/` pulls one course from Brightspace and saves a snapshot or a check
- `supabase/functions/lookup-course-names/` looks up course names for the Add courses preview
- `supabase/functions/jwks/` public key Brightspace uses to verify our token requests
- `supabase/functions/_shared/` Brightspace client-credentials auth, shared by the functions above
- `scripts/generate-brightspace-keys.mjs` one-time key pair

## Author

Matthew Tindogan · [github.com/TrainerBlu3](https://github.com/TrainerBlu3)

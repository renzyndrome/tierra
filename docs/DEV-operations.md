# Operations: developer notes

## CI

`.github/workflows/ci.yml` runs on pull requests and on pushes to `main`:

1. `pnpm install --frozen-lockfile` (Node 22, pnpm 10.23.0)
2. `npx vitest run`
3. `npm run build`
4. `npx tsc --noEmit`, failing only on `TS2304` and `TS2552` (undefined names).
   Other type errors are known noise.

E2E tests do not run in CI.

## Health check

`GET /api/health` (`src/routes/api/health.ts`). Public on purpose.

- `200 {"status":"ok"}`: the server reads the database.
- `503 {"status":"error"}`: it does not. Details go to the server log.

No caching.

## Startup env check

`src/server.ts` logs `Missing server environment variables: ...` for
`VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` and
`SUPABASE_SERVICE_ROLE_KEY`. It logs only and does not stop the server.

## E2E production guard

Many specs create, edit and delete rows. `playwright.config.ts` stops before any
test when `E2E_BASE_URL` is the production site, or when it or
`VITE_SUPABASE_URL` (`.env` included) is a hosted `*.supabase.co` project
(`src/lib/e2eTarget.ts`).

Override: `E2E_ALLOW_PRODUCTION_READONLY=1`. Only `auth-gate`,
`header-identity` and `smoke-account-mgmt` run. See `e2e/README.md`.

## Default error pages

`src/router.tsx`:

- Error: "Page failed to load." and **Retry**
- Unknown address: "Page not found." and **Dashboard**

## SQL files

- `supabase/YYYY-MM-DD_feature.sql` with a matching `_rollback.sql`.
- Gitignored (`*.sql`). The owner runs them in the SQL editor.
- Prefer additive changes. Read the file header first: it states the run order,
  the checks before and after, and any hold.
- Some rollback files refuse to run once data exists.

## Member data check

`/admin/members/data-check` (Admin, **Members** tab, **Data check**). Needs
`members.read`. Read only.

Active members with a gap, one tab per gap with a count: **No contact**,
**No Quest Circle**, **No discipler**, **No birthday**,
**Name review pending**. Search by name. A name opens the member edit page.

Code: `src/lib/memberDataCheck.ts`,
`src/server/functions/memberDataCheck.ts`. Only names and gap flags leave the
server.

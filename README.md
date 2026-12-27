# Tierra: Quest Laguna church management

Church management app for Quest Laguna.

## Modules

- **Directory**: members, Quest Circles, ministries, satellites, name review,
  data check
- **Service attendance**: QR and manual check-in, review queue, follow-up lists,
  analytics, prophetic words
- **Member registration and claims**: remembered phones, Quest Circle sign-up QR,
  admin review
- **Finances**: transactions (void, not delete), finance PIN, giving statements,
  expense reports
- **Inventory**: items, maintenance, borrow requests
- **Accounts**: six roles with an editable permission matrix, email invites

Guides and developer notes: [`docs/`](./docs). Deployment:
[`DEPLOY.md`](./DEPLOY.md).

## Stack

TanStack Start (React 19), Supabase (Postgres, Auth, Storage), Tailwind CSS v4
with shadcn/ui, Zod, Recharts, Vitest, Playwright.

## Setup

Node 22 and pnpm.

```bash
pnpm install
pnpm dev      # http://localhost:3000
pnpm build
```

`.env`:

```env
VITE_SUPABASE_URL=
VITE_SUPABASE_ANON_KEY=
SUPABASE_SERVICE_ROLE_KEY=
APP_URL=
# Optional
RESEND_API_KEY=
RESEND_FROM=
TYPESAFE_API_KEY=
```

## Tests

```bash
pnpm test        # unit and component tests (Vitest)
pnpm test:e2e    # Playwright, never against production
```

E2E setup: [`e2e/README.md`](./e2e/README.md). CI runs the unit tests, the build
and an undefined-name check.

## Layout

```
src/routes/             pages (admin, checkin, display, directory, finances, profile)
src/components/         UI components
src/server/functions/   guarded server functions
src/lib/                pure rules, types, constants
src/tests/              Vitest
e2e/                    Playwright
supabase/               local SQL files (gitignored)
```

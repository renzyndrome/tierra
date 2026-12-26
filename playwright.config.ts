import { fileURLToPath } from 'node:url'
import { defineConfig, devices } from '@playwright/test'
import { loadEnv } from 'vite'
import { isProductionTarget } from './src/lib/e2eTarget'

// E2E config for the account-management flows.
//
// Requires (see e2e/README.md):
//   - the account-management migration applied to the target database
//   - a running app at E2E_BASE_URL (default http://localhost:3000)
//   - an admin account: E2E_ADMIN_EMAIL / E2E_ADMIN_PASSWORD
//
// Run:  E2E_ADMIN_EMAIL=... E2E_ADMIN_PASSWORD=... pnpm test:e2e

const BASE_URL = process.env.E2E_BASE_URL || 'http://localhost:3000'

// A local app can still point at the production database, so read the same
// .env files the dev server reads.
const SUPABASE_URL = loadEnv(
  'development',
  fileURLToPath(new URL('.', import.meta.url)),
  'VITE_',
).VITE_SUPABASE_URL

const PRODUCTION = isProductionTarget(BASE_URL, SUPABASE_URL)

if (PRODUCTION && process.env.E2E_ALLOW_PRODUCTION_READONLY !== '1') {
  throw new Error(
    'E2E target is production. Use a local or staging target, or set E2E_ALLOW_PRODUCTION_READONLY=1 for read-only specs.',
  )
}

// Allowlist, so a new spec stays off production until reviewed as read-only.
const READONLY_SPECS = [
  '**/auth-gate.spec.ts',
  '**/header-identity.spec.ts',
  '**/smoke-account-mgmt.spec.ts',
]

export default defineConfig({
  testDir: './e2e',
  ...(PRODUCTION ? { testMatch: READONLY_SPECS } : {}),
  timeout: 30_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  retries: process.env.CI ? 1 : 0,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: BASE_URL,
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
  ],

  // Optionally let Playwright start the dev server. Disabled by default because
  // a server is usually already running; enable by setting E2E_START_SERVER=1.
  webServer: process.env.E2E_START_SERVER
    ? {
        command: 'pnpm dev',
        url: BASE_URL,
        timeout: 120_000,
        reuseExistingServer: !process.env.CI,
      }
    : undefined,
})

// Env names read by the server Supabase clients (see src/lib/supabase.ts).
const REQUIRED_SERVER_ENV = [
  'VITE_SUPABASE_URL',
  'VITE_SUPABASE_ANON_KEY',
  'SUPABASE_SERVICE_ROLE_KEY',
] as const

/** Names of required server env vars that are unset or empty. */
export function missingServerEnv(env: Record<string, string | undefined>): string[] {
  return REQUIRED_SERVER_ENV.filter((name) => !env[name])
}

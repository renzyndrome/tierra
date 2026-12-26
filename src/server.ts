// Custom TanStack Start server entry: the default handler plus a one-time env check.
import handler, { createServerEntry } from '@tanstack/react-start/server-entry'
import { missingServerEnv } from './lib/serverEnv'

// Logged, not thrown: a throw here would take the whole site down.
const missing = missingServerEnv(process.env)
if (missing.length > 0) {
  console.error(`Missing server environment variables: ${missing.join(', ')}`)
}

export default createServerEntry({
  fetch: (...args) => handler.fetch(...args),
})

// Guard for the e2e suite: many specs create, edit and delete rows.

const PRODUCTION_HOST = 'admin.questlaguna.org'

function hostOf(url: string): string {
  try {
    return new URL(url.includes('://') ? url : `https://${url}`).hostname
  } catch {
    return ''
  }
}

/**
 * True when the app under test, or the database behind it, is production.
 * Every hosted `*.supabase.co` project counts as production.
 */
export function isProductionTarget(baseUrl: string, supabaseUrl?: string): boolean {
  return [baseUrl, supabaseUrl ?? '']
    .map(hostOf)
    .some((host) => host === PRODUCTION_HOST || host.endsWith('.supabase.co'))
}

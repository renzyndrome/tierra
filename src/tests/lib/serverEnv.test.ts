import { describe, it, expect } from 'vitest'
import { missingServerEnv } from '../../lib/serverEnv'

describe('missingServerEnv', () => {
  it('lists nothing when every name is set', () => {
    expect(
      missingServerEnv({
        VITE_SUPABASE_URL: 'http://localhost:54321',
        VITE_SUPABASE_ANON_KEY: 'anon',
        SUPABASE_SERVICE_ROLE_KEY: 'service',
      }),
    ).toEqual([])
  })

  it('lists unset and empty names, never values', () => {
    expect(missingServerEnv({ VITE_SUPABASE_URL: 'http://localhost:54321', VITE_SUPABASE_ANON_KEY: '' })).toEqual([
      'VITE_SUPABASE_ANON_KEY',
      'SUPABASE_SERVICE_ROLE_KEY',
    ])
  })
})

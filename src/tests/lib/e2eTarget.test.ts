import { describe, it, expect } from 'vitest'
import { isProductionTarget } from '../../lib/e2eTarget'

describe('isProductionTarget', () => {
  it.each([
    ['https://admin.questlaguna.org', undefined],
    ['https://ADMIN.questlaguna.org/admin', ''],
    ['admin.questlaguna.org', undefined],
    ['http://localhost:3000', 'https://abcdefgh.supabase.co'],
    ['https://abcdefgh.supabase.co', undefined],
  ])('is true for %s with %s', (base, supabase) => {
    expect(isProductionTarget(base, supabase)).toBe(true)
  })

  it.each([
    ['http://localhost:3000', undefined],
    ['http://127.0.0.1:3150', 'http://127.0.0.1:54321'],
    ['http://localhost:3000', 'http://localhost:54321'],
    ['http://localhost:3000', 'https://supabase.co.example.com'],
  ])('is false for %s with %s', (base, supabase) => {
    expect(isProductionTarget(base, supabase)).toBe(false)
  })
})

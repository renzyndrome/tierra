import { describe, it, expect, vi, beforeEach } from 'vitest'

const limit = vi.fn()
const createServerAdminClient = vi.fn(() => ({ from: () => ({ select: () => ({ limit }) }) }))
vi.mock('../../lib/supabase', () => ({ createServerAdminClient: () => createServerAdminClient() }))

import { Route } from '../../routes/api/health'

const get = (): Promise<Response> => (Route.options as any).server.handlers.GET()

describe('GET /api/health', () => {
  beforeEach(() => {
    limit.mockReset()
    vi.spyOn(console, 'error').mockImplementation(() => {})
  })

  it('returns 200 ok, uncached', async () => {
    limit.mockResolvedValue({ error: null })
    const res = await get()
    expect(res.status).toBe(200)
    expect(res.headers.get('cache-control')).toBe('no-store')
    expect(await res.json()).toEqual({ status: 'ok' })
  })

  it('returns 503 with no details when the read fails', async () => {
    limit.mockResolvedValue({ error: { message: 'secret detail' } })
    const res = await get()
    expect(res.status).toBe(503)
    expect(await res.json()).toEqual({ status: 'error' })
  })

  it('returns 503 when the client cannot be created', async () => {
    createServerAdminClient.mockImplementationOnce(() => {
      throw new Error('missing key')
    })
    expect((await get()).status).toBe(503)
  })
})

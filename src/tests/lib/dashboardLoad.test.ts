import { describe, expect, it } from 'vitest'
import { INITIAL_LOAD_STATE, loadStatus, recordLoad } from '../../lib/dashboardLoad'

describe('recordLoad', () => {
  it('returns a new state and leaves the old one', () => {
    const next = recordLoad(INITIAL_LOAD_STATE, 'finances', false)
    expect(next.finances).toEqual({ loaded: false, failed: true })
    expect(INITIAL_LOAD_STATE.finances).toEqual({ loaded: false, failed: false })
  })
  it('keeps earlier data marked as loaded after a failed refresh', () => {
    const ok = recordLoad(INITIAL_LOAD_STATE, 'members', true)
    expect(recordLoad(ok, 'members', false).members).toEqual({ loaded: true, failed: true })
  })
  it('clears the failure on the next good load', () => {
    const bad = recordLoad(INITIAL_LOAD_STATE, 'members', false)
    expect(recordLoad(bad, 'members', true).members).toEqual({ loaded: true, failed: false })
  })
  it('marks a failed side list without dropping the main list', () => {
    expect(recordLoad(INITIAL_LOAD_STATE, 'members', true, false).members).toEqual({ loaded: true, failed: true })
  })
})

describe('loadStatus', () => {
  it('has no message without a failure', () => {
    expect(loadStatus(INITIAL_LOAD_STATE, ['members'])).toEqual({ message: null, blank: false })
  })
  it('hides content that never loaded', () => {
    const state = recordLoad(INITIAL_LOAD_STATE, 'cellGroups', false)
    expect(loadStatus(state, ['members', 'cellGroups'])).toEqual({
      message: 'Quest Circles failed to load. Retry.',
      blank: true,
    })
  })
  it('keeps content that loaded before', () => {
    const state = recordLoad(recordLoad(INITIAL_LOAD_STATE, 'inventory', true), 'inventory', false)
    expect(loadStatus(state, ['inventory'])).toEqual({ message: 'Inventory failed to load. Retry.', blank: false })
  })
  it('names every failed group', () => {
    const state = recordLoad(recordLoad(INITIAL_LOAD_STATE, 'members', false), 'ministries', false)
    expect(loadStatus(state, ['members', 'ministries']).message).toBe('Members, Ministries failed to load. Retry.')
  })
})

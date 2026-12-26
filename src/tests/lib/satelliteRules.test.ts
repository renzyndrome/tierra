// Unit tests for the satellite create and delete refusals.

import { describe, it, expect } from 'vitest'
import {
  SATELLITE_HAS_CIRCLES,
  SATELLITE_HAS_MEMBERS,
  SATELLITE_ROLE_REFUSED,
  satelliteDeleteBlockReason,
  satelliteManageBlockReason,
} from '../../lib/satelliteRules'

describe('satelliteManageBlockReason', () => {
  it('refuses the satellite role', () => {
    expect(satelliteManageBlockReason('satellite')).toBe(SATELLITE_ROLE_REFUSED)
  })

  it.each(['admin', 'finance', 'registration', 'discipleship', 'member'] as const)('leaves %s unchanged', (role) => {
    expect(satelliteManageBlockReason(role)).toBeNull()
  })
})

describe('satelliteDeleteBlockReason', () => {
  it('allows an empty satellite', () => {
    expect(satelliteDeleteBlockReason({ members: 0, circles: 0 })).toBeNull()
  })

  it('refuses a satellite with members', () => {
    expect(satelliteDeleteBlockReason({ members: 1, circles: 0 })).toBe(SATELLITE_HAS_MEMBERS)
    expect(SATELLITE_HAS_MEMBERS).toBe('Satellite has members. Move them first.')
  })

  it('refuses a satellite with Quest Circles', () => {
    expect(satelliteDeleteBlockReason({ members: 0, circles: 2 })).toBe(SATELLITE_HAS_CIRCLES)
    expect(SATELLITE_HAS_CIRCLES).toBe('Satellite has Quest Circles. Move them first.')
  })

  it('reports members first', () => {
    expect(satelliteDeleteBlockReason({ members: 3, circles: 2 })).toBe(SATELLITE_HAS_MEMBERS)
  })
})

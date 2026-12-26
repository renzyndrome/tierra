// Satellite server functions. getSatellites is deliberately PUBLIC: it uses the
// anon client and the satellites table is public-read (names only). Writes
// need satellites.write.

import { createServerFn } from '@tanstack/react-start'
import { z } from 'zod'
import { createServerSupabaseClient, createServerAdminClient } from '../../lib/supabase'
import { requirePermission } from './_authGuard'
import { satelliteDeleteBlockReason, satelliteManageBlockReason } from '../../lib/satelliteRules'

export interface SatelliteRow {
  id: string
  name: string
  is_active: boolean
  created_at: string
}

// Get all satellites (active only by default)
export const getSatellites = createServerFn({ method: 'POST' })
  .inputValidator((includeInactive?: boolean) => z.boolean().optional().parse(includeInactive))
  .handler(async ({ data: includeInactive }) => {
    const supabase = createServerSupabaseClient()

    let query = supabase
      .from('satellites')
      .select('*')
      .order('name', { ascending: true })

    if (!includeInactive) {
      query = query.eq('is_active', true)
    }

    const { data, error } = await query

    if (error) {
      console.error('Get satellites error:', error)
      throw new Error('Failed to fetch satellites')
    }

    return data as SatelliteRow[]
  })

// Add a new satellite
const addSatelliteSchema = z.object({
  accessToken: z.string(),
  name: z.string().min(1, 'Satellite name is required').max(100),
})

export const addSatellite = createServerFn({ method: 'POST' })
  .inputValidator((data: z.infer<typeof addSatelliteSchema>) => addSatelliteSchema.parse(data))
  .handler(async ({ data }) => {
    const caller = await requirePermission(data.accessToken, 'satellites.write')
    const roleRefusal = satelliteManageBlockReason(caller.role)
    if (roleRefusal) throw new Error(roleRefusal)
    const supabase = createServerAdminClient()

    const { data: satellite, error } = await supabase
      .from('satellites')
      .insert({ name: data.name })
      .select()
      .single()

    if (error) {
      console.error('Add satellite error:', error)
      if (error.code === '23505') {
        throw new Error('A satellite with this name already exists')
      }
      throw new Error('Failed to add satellite')
    }

    return satellite as SatelliteRow
  })

// Delete a satellite
const deleteSatelliteSchema = z.object({
  accessToken: z.string(),
  id: z.string().uuid(),
})

export const deleteSatellite = createServerFn({ method: 'POST' })
  .inputValidator((data: z.infer<typeof deleteSatelliteSchema>) => deleteSatelliteSchema.parse(data))
  .handler(async ({ data }) => {
    const caller = await requirePermission(data.accessToken, 'satellites.write')
    const roleRefusal = satelliteManageBlockReason(caller.role)
    if (roleRefusal) throw new Error(roleRefusal)
    const supabase = createServerAdminClient()

    // The delete cascades to Quest Circles and unlinks members, so only an
    // empty satellite goes. Archived and inactive rows count too.
    const [membersRes, circlesRes] = await Promise.all([
      supabase.from('members').select('id', { count: 'exact', head: true }).eq('satellite_id', data.id),
      supabase.from('cell_groups').select('id', { count: 'exact', head: true }).eq('satellite_id', data.id),
    ])
    const readErr = membersRes.error ?? circlesRes.error
    if (readErr || membersRes.count == null || circlesRes.count == null) {
      console.error('Delete satellite check error:', readErr)
      throw new Error('Failed to delete satellite')
    }
    const blockReason = satelliteDeleteBlockReason({ members: membersRes.count, circles: circlesRes.count })
    if (blockReason) throw new Error(blockReason)

    const { error } = await supabase
      .from('satellites')
      .delete()
      .eq('id', data.id)

    if (error) {
      console.error('Delete satellite error:', error)
      throw new Error('Failed to delete satellite')
    }

    return { success: true }
  })

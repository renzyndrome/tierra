// Quest Laguna - Directory: gaps in active member records (read only)
//
// Guarded by 'members.read'. Only names and gap flags leave the server.

import { createServerFn } from '@tanstack/react-start'
import { z } from 'zod'
import { createServerAdminClient } from '../../lib/supabase'
import { requirePermission } from './_authGuard'
import { fetchAllPages, type PageResult } from '../../lib/fetchAllPages'
import {
  buildDataCheck,
  type DataCheckCircle,
  type DataCheckMember,
  type DataCheckMembership,
  type DataCheckRow,
} from '../../lib/memberDataCheck'

const LOAD_FAILED = 'List not loaded. Retry.'

async function readAll<T>(label: string, page: (from: number, to: number) => unknown): Promise<T[]> {
  const read = await fetchAllPages<T>((from, to) => page(from, to) as PromiseLike<PageResult<T>>)
  if (read.error) {
    console.error(`Error loading ${label}:`, read.error)
    throw new Error(LOAD_FAILED)
  }
  return read.rows
}

const schema = z.object({ accessToken: z.string() })

export const getMemberDataCheck = createServerFn({ method: 'POST' })
  .inputValidator((data: z.input<typeof schema>) => schema.parse(data))
  .handler(async ({ data }): Promise<DataCheckRow[]> => {
    await requirePermission(data.accessToken, 'members.read')
    const admin = createServerAdminClient()

    const [members, circles, memberships] = await Promise.all([
      readAll<DataCheckMember>('members', (from, to) =>
        admin
          .from('members')
          .select('id, name, phone, email, birthday, discipler_id, name_parts_status, is_archived')
          .not('is_archived', 'is', true)
          .order('id')
          .range(from, to),
      ),
      readAll<DataCheckCircle>('circles', (from, to) =>
        admin.from('cell_groups').select('id, leader_id, co_leader_id, is_active, is_team').order('id').range(from, to),
      ),
      readAll<DataCheckMembership>('circle memberships', (from, to) =>
        admin.from('member_cell_groups').select('member_id, cell_group_id, is_active').order('id').range(from, to),
      ),
    ])
    return buildDataCheck(members, circles, memberships)
  })

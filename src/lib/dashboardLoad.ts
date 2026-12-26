// Load state of the admin dashboard data, one entry per data group, so a failed
// load shows as an error instead of zero counts and zero amounts.

export type LoadGroup = 'satellites' | 'members' | 'cellGroups' | 'ministries' | 'finances' | 'inventory'

export type LoadState = Record<LoadGroup, { loaded: boolean; failed: boolean }>

const LABELS: Record<LoadGroup, string> = {
  satellites: 'Satellites',
  members: 'Members',
  cellGroups: 'Quest Circles',
  ministries: 'Ministries',
  finances: 'Finances',
  inventory: 'Inventory',
}

const UNLOADED = { loaded: false, failed: false }

export const INITIAL_LOAD_STATE: LoadState = {
  satellites: UNLOADED,
  members: UNLOADED,
  cellGroups: UNLOADED,
  ministries: UNLOADED,
  finances: UNLOADED,
  inventory: UNLOADED,
}

/**
 * Next state after one load. `ok` is the main list; `extraOk` a side list of
 * the same group (archived or inactive rows). Data loaded earlier stays loaded.
 */
export function recordLoad(state: LoadState, group: LoadGroup, ok: boolean, extraOk = true): LoadState {
  return { ...state, [group]: { loaded: state[group].loaded || ok, failed: !ok || !extraOk } }
}

/**
 * Error message for a view over these groups, and whether its content must be
 * hidden because a failed group holds no data yet.
 */
export function loadStatus(state: LoadState, groups: LoadGroup[]): { message: string | null; blank: boolean } {
  const failed = groups.filter((g) => state[g].failed)
  if (failed.length === 0) return { message: null, blank: false }
  return {
    message: `${failed.map((g) => LABELS[g]).join(', ')} failed to load. Retry.`,
    blank: failed.some((g) => !state[g].loaded),
  }
}

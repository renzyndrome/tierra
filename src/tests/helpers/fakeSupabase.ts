// In-memory stand-in for the Supabase clients, for running server function
// handlers and the real auth guards. Use in a test file:
//   vi.mock('../../lib/supabase', async () => (await import('../helpers/fakeSupabase')).supabaseModuleMock)
//
// Supports the query methods the handlers call. Embedded relations are not
// resolved: seed a row with the embedded object when a test needs one.

export type Row = Record<string, any>

export interface Call {
  table: string
  op: 'select' | 'insert' | 'update' | 'delete'
  payload: unknown
  filters: [string, ...unknown[]][]
}

interface Options {
  /** Column sets that must stay unique on insert (23505). Nulls never clash. */
  unique?: Record<string, string[]>
  /** Column defaults applied on insert. */
  defaults?: Record<string, () => Row>
}

/** PostgREST returns at most this many rows per request. */
const MAX_ROWS = 1000

export const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`

let tables: Record<string, Row[]> = {}
let calls: Call[] = []
let users: Record<string, string> = {}
let failures: Record<string, { code: string; message: string }> = {}
let options: Options = {}
let hooks: Record<string, () => void> = {}
let nextId = 1000

const like = (value: unknown, pattern: string) =>
  new RegExp(`^${pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/%/g, '.*')}$`, 'i').test(String(value ?? ''))

function compare(a: unknown, b: unknown): number {
  if (a === b) return 0
  if (a == null) return 1
  if (b == null) return -1
  return a < b ? -1 : 1
}

/** One condition of an .or() string, such as name.ilike.%a% or id.in.(1,2). */
function condition(text: string): (r: Row) => boolean {
  const [column, op, ...rest] = text.split('.')
  const value = rest.join('.')
  if (op === 'is' && value === 'null') return (r) => r[column] == null
  if (op === 'ilike') return (r) => like(r[column], value)
  if (op === 'eq') return (r) => String(r[column]) === value
  if (op === 'in') return (r) => value.slice(1, -1).split(',').includes(String(r[column]))
  throw new Error(`fakeSupabase: unsupported or() operator ${op}`)
}

class Query implements PromiseLike<any> {
  private call: Call
  private tests: ((r: Row) => boolean)[] = []
  private sorts: { column: string; ascending: boolean }[] = []
  private window: [number, number] | null = null
  private max: number | null = null
  private one: 'single' | 'maybeSingle' | null = null
  private counted = false
  private head = false

  constructor(table: string) {
    this.call = { table, op: 'select', payload: null, filters: [] }
    calls.push(this.call)
  }

  private where(name: string, args: unknown[], test: (r: Row) => boolean) {
    this.call.filters.push([name, ...args])
    this.tests.push(test)
    return this
  }

  select(_columns?: string, opts?: { count?: string; head?: boolean }) {
    this.counted = opts?.count === 'exact'
    this.head = opts?.head === true
    return this
  }
  insert(payload: Row | Row[]) {
    this.call.op = 'insert'
    this.call.payload = payload
    return this
  }
  update(payload: Row) {
    this.call.op = 'update'
    this.call.payload = payload
    return this
  }
  delete() {
    this.call.op = 'delete'
    return this
  }
  eq(column: string, value: unknown) {
    return this.where('eq', [column, value], (r) => r[column] === value)
  }
  neq(column: string, value: unknown) {
    return this.where('neq', [column, value], (r) => r[column] !== value)
  }
  is(column: string, value: unknown) {
    return this.where('is', [column, value], (r) => (r[column] ?? null) === value)
  }
  not(column: string, op: string, value: unknown) {
    if (op !== 'is') throw new Error(`fakeSupabase: unsupported not() operator ${op}`)
    return this.where('not', [column, op, value], (r) => (r[column] ?? null) !== value)
  }
  in(column: string, values: unknown[]) {
    return this.where('in', [column, values], (r) => values.includes(r[column]))
  }
  gte(column: string, value: any) {
    return this.where('gte', [column, value], (r) => r[column] >= value)
  }
  lte(column: string, value: any) {
    return this.where('lte', [column, value], (r) => r[column] <= value)
  }
  lt(column: string, value: any) {
    return this.where('lt', [column, value], (r) => r[column] < value)
  }
  ilike(column: string, pattern: string) {
    return this.where('ilike', [column, pattern], (r) => like(r[column], pattern))
  }
  or(expression: string) {
    const any = expression.split(/,(?![^(]*\))/).map(condition)
    return this.where('or', [expression], (r) => any.some((test) => test(r)))
  }
  order(column: string, opts?: { ascending?: boolean }) {
    this.sorts.push({ column, ascending: opts?.ascending !== false })
    return this
  }
  range(from: number, to: number) {
    this.window = [from, to]
    return this
  }
  limit(n: number) {
    this.max = n
    return this
  }
  single() {
    this.one = 'single'
    return this
  }
  maybeSingle() {
    this.one = 'maybeSingle'
    return this
  }

  private run(): { data: any; error: any; count?: number | null } {
    const { table, op, payload } = this.call
    const failure = failures[`${table}:${op}`]
    if (failure) return { data: null, error: failure, count: null }
    const all = (tables[table] ??= [])
    const matches = (r: Row) => this.tests.every((test) => test(r))
    let rows: Row[]

    if (op === 'insert') {
      const added: Row[] = []
      for (const input of ([] as Row[]).concat(payload as Row)) {
        const row: Row = { id: uuid(nextId++), ...options.defaults?.[table]?.(), ...input }
        const keys = options.unique?.[table]
        const clash =
          keys &&
          keys.every((k) => row[k] != null) &&
          [...all, ...added].some((r) => keys.every((k) => r[k] === row[k]))
        if (clash) return { data: null, error: { code: '23505', message: 'duplicate key' } }
        added.push(row)
      }
      tables[table] = [...all, ...added]
      rows = added
    } else if (op === 'update') {
      rows = []
      tables[table] = all.map((r) => {
        if (!matches(r)) return r
        const next = { ...r, ...(payload as Row) }
        rows.push(next)
        return next
      })
    } else if (op === 'delete') {
      rows = all.filter(matches)
      tables[table] = all.filter((r) => !matches(r))
    } else {
      rows = all.filter(matches)
    }

    rows = [...rows].sort((a, b) => {
      for (const { column, ascending } of this.sorts) {
        const order = compare(a[column], b[column])
        if (order !== 0) return ascending ? order : -order
      }
      return 0
    })
    const count = this.counted ? rows.length : null
    if (this.window) rows = rows.slice(this.window[0], this.window[1] + 1)
    rows = rows.slice(0, Math.min(this.max ?? MAX_ROWS, MAX_ROWS)).map((r) => ({ ...r }))

    if (this.head) return { data: null, error: null, count }
    if (this.one) {
      if (rows.length === 1) return { data: rows[0], error: null, count }
      if (rows.length === 0 && this.one === 'maybeSingle') return { data: null, error: null, count }
      return { data: null, error: { code: 'PGRST116', message: 'not one row' }, count }
    }
    return { data: rows, error: null, count }
  }

  then<A = any, B = never>(
    resolve?: ((value: any) => A | PromiseLike<A>) | null,
    reject?: ((reason: unknown) => B | PromiseLike<B>) | null,
  ): PromiseLike<A | B> {
    const key = `${this.call.table}:${this.call.op}`
    return new Promise((done) => {
      const result = this.run()
      const hook = hooks[key]
      delete hooks[key]
      hook?.()
      done(result)
    }).then(resolve, reject)
  }
}

export const fakeClient = {
  from: (table: string) => new Query(table),
  // Other schemas share the table map, keyed "schema.table".
  schema: (name: string) => ({ from: (table: string) => new Query(`${name}.${table}`) }),
  rpc: async () => ({ data: [], error: null }),
  auth: {
    getUser: async (token: string) =>
      users[token]
        ? { data: { user: { id: users[token], email: null } }, error: null }
        : { data: { user: null }, error: { message: 'bad token' } },
  },
}

export const supabaseModuleMock = {
  createServerAdminClient: () => fakeClient,
  createServerSupabaseClient: () => fakeClient,
}

export const db = {
  reset(seed: Record<string, Row[]> = {}, opts: Options = {}) {
    tables = { user_profiles: [], role_permissions: [], user_finance_pins: [], ...structuredClone(seed) }
    calls = []
    users = {}
    failures = {}
    hooks = {}
    options = opts
    nextId = 1000
  },
  /** The rows of a table as they now stand. */
  rows: (table: string): Row[] => tables[table] ?? [],
  /** Every query made, in order. */
  calls: (): Call[] => calls,
  /** Queries that changed data. */
  writes: (): Call[] => calls.filter((c) => c.op !== 'select'),
  /** Run once after the next such query, to act as a concurrent request. */
  after(table: string, op: Call['op'], hook: () => void) {
    hooks[`${table}:${op}`] = hook
  },
  fail(table: string, op: Call['op'], code = 'XX000') {
    failures[`${table}:${op}`] = { code, message: 'down' }
  },
}

/**
 * Add a fake account and return its access token. The role holds exactly the
 * listed permissions; the finance PIN is unlocked unless locked is set.
 */
export function signIn(
  opts: { role?: string; permissions?: string[]; memberId?: string | null; locked?: boolean } = {},
): { accessToken: string; userId: string } {
  const n = Object.keys(users).length + 1
  const userId = uuid(900_000 + n)
  const accessToken = `token-${n}`
  // A role per account, so two callers in one test never share permissions.
  const role = opts.role ?? `test-role-${n}`
  users[accessToken] = userId
  tables.user_profiles.push({ id: userId, role, satellite_id: null, is_active: true, member_id: opts.memberId ?? null })
  for (const permission of opts.permissions ?? []) tables.role_permissions.push({ role, permission })
  if (!opts.locked) {
    tables.user_finance_pins.push({ user_id: userId, unlocked_until: new Date(Date.now() + 3_600_000).toISOString() })
  }
  return { accessToken, userId }
}

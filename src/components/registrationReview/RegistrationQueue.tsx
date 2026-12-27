// Registrations tab of /admin/claims: filters, paging and decisions.
import { MEMBER_LOGIN_ENABLED } from '../../lib/registrationReview'

import { useCallback, useEffect, useState } from 'react'
import { useConfirm, useTextPrompt } from '../ui/confirm-dialog'
import { useToast } from '../ui/toast'
import { Button } from '../ui/button'
import {
  exportRegistrations,
  getRegistrations,
  rejectRegistration,
  sendRegistrationLogin,
  type RegistrationItem,
  type RegistrationPage,
} from '../../server/functions/memberRegistrationAdmin'
import { REGISTRATION_EXPORT_HEADERS, REGISTRATION_PAGE_SIZE } from '../../lib/registrationReview'
import { toCsv } from '../../lib/followUp'
import { churchToday } from '../../lib/sessionSchedule'
import { usePermissionCheck } from '../../lib/useLivePermission'
import type { RegistrationStatus } from '../../lib/registrationTypes'
import { RegistrationCard } from './RegistrationCard'
import { DecisionDialog, type Decision } from './DecisionDialog'

const FILTERS: [RegistrationStatus, string][] = [
  ['pending', 'Pending'],
  ['linked', 'Linked'],
  ['rejected', 'Rejected'],
]

export function RegistrationQueue({
  accessToken,
  onPendingCount,
}: {
  accessToken: string
  onPendingCount: (count: number) => void
}) {
  const toast = useToast()
  const confirm = useConfirm()
  const prompt = useTextPrompt()
  const can = usePermissionCheck()
  const canWrite = can('members.write') === true
  const canInvite = MEMBER_LOGIN_ENABLED && can('users.manage') === true

  const [status, setStatus] = useState<RegistrationStatus>('pending')
  const [exporting, setExporting] = useState(false)
  const [page, setPage] = useState(0)
  const [result, setResult] = useState<RegistrationPage | null>(null)
  const [error, setError] = useState('')
  const [busyId, setBusyId] = useState<string | null>(null)
  const [decision, setDecision] = useState<Decision | null>(null)

  const load = useCallback(async () => {
    setError('')
    try {
      const next = await getRegistrations({ data: { accessToken, status, page } })
      // The last row of a page was resolved: step back.
      if (next.items.length === 0 && page > 0) {
        setPage(page - 1)
        return
      }
      setResult(next)
      onPendingCount(next.pendingCount)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Registrations failed to load. Retry.')
    }
  }, [accessToken, status, page, onPendingCount])

  useEffect(() => {
    load()
  }, [load])

  const show = (next: RegistrationStatus, nextPage: number) => {
    if (next === status && nextPage === page) return
    setResult(null)
    setStatus(next)
    setPage(nextPage)
  }

  const run = async (id: string, fn: () => Promise<void>) => {
    setBusyId(id)
    try {
      await fn()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Action failed. Retry.')
    } finally {
      // Reload after a refusal too: another admin may have resolved the row.
      await load()
      setBusyId(null)
    }
  }

  const reject = async (item: RegistrationItem) => {
    const note = await prompt({ title: 'Rejection note (optional)', confirmLabel: 'Reject', required: false })
    if (note === null) return
    await run(item.registration.id, async () => {
      await rejectRegistration({ data: { accessToken, registrationId: item.registration.id, note } })
      toast.success('Registration rejected.')
    })
  }

  const sendLogin = async (item: RegistrationItem, resend: boolean) => {
    const label = resend ? 'Resend login' : 'Send login'
    const ok = await confirm({
      title: label,
      description: resend ? 'Fresh link to the account email address.' : `Login email to ${item.registration.email}.`,
      confirmLabel: label,
    })
    if (!ok) return
    await run(item.registration.id, async () => {
      const sent = await sendRegistrationLogin({
        data: { accessToken, registrationId: item.registration.id, resend },
      })
      if (sent.notice) toast.error(sent.notice)
      else toast.success(sent.emailed ? 'Login sent.' : resend ? 'Email not sent.' : 'Account created. Email not sent.')
      if (sent.actionLink) {
        await prompt({ title: 'Sign-in link', confirmLabel: 'Done', defaultValue: sent.actionLink, readOnly: true })
      }
    })
  }

  // One sheet of every pending and linked registration, for the login plan.
  const handleExport = async () => {
    setExporting(true)
    try {
      const { rows } = await exportRegistrations({ data: { accessToken } })
      if (rows.length === 0) {
        toast.error('No registrations to export.')
        return
      }
      const csv = toCsv(REGISTRATION_EXPORT_HEADERS, rows)
      const url = URL.createObjectURL(new Blob(['\ufeff', csv], { type: 'text/csv;charset=utf-8;' }))
      const link = document.createElement('a')
      link.href = url
      link.download = `registrations-${churchToday()}.csv`
      link.click()
      URL.revokeObjectURL(url)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Export failed. Retry.')
    } finally {
      setExporting(false)
    }
  }

  const pages = result ? Math.max(1, Math.ceil(result.total / REGISTRATION_PAGE_SIZE)) : 1

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap gap-2">
        {FILTERS.map(([value, label]) => (
          <button
            key={value}
            type="button"
            aria-pressed={value === status}
            onClick={() => show(value, 0)}
            className={`min-h-11 px-4 py-2.5 text-sm rounded-lg border transition-colors ${
              value === status
                ? 'bg-[#8B1538] text-white border-[#8B1538]'
                : 'bg-white text-gray-700 border-gray-200 hover:border-gray-300'
            }`}
          >
            {label}
          </button>
        ))}
        {canWrite && (
          <Button variant="outline" className="ml-auto min-h-11" disabled={exporting} onClick={handleExport}>
            {exporting ? 'Exporting…' : 'Export'}
          </Button>
        )}
      </div>

      {error ? (
        <div className="flex flex-wrap items-center justify-between gap-3 p-4 rounded-xl bg-red-50 border border-red-200 text-red-700 text-sm">
          <span>{error}</span>
          <Button variant="outline" onClick={load}>
            Retry
          </Button>
        </div>
      ) : !result ? (
        <p className="p-8 text-center text-gray-500">Loading…</p>
      ) : result.items.length === 0 ? (
        <div className="p-8 text-center text-gray-500 bg-gray-50 rounded-xl border border-gray-200">
          No {status} registrations.
        </div>
      ) : (
        <div className="space-y-4">
          {result.items.map((item) => (
            <RegistrationCard
              key={item.registration.id}
              item={item}
              accessToken={accessToken}
              canWrite={canWrite}
              canInvite={canInvite}
              busy={busyId !== null}
              onLink={(i, member) => setDecision({ item: i, member })}
              onNewMember={(i) => setDecision({ item: i, member: null })}
              onReject={reject}
              onSendLogin={sendLogin}
            />
          ))}
        </div>
      )}

      {result && pages > 1 && (
        <div className="flex items-center justify-between gap-3">
          <Button variant="outline" disabled={page === 0} onClick={() => show(status, page - 1)}>
            Previous
          </Button>
          <span className="text-sm text-gray-500">
            Page {page + 1} of {pages}
          </span>
          <Button variant="outline" disabled={page + 1 >= pages} onClick={() => show(status, page + 1)}>
            Next
          </Button>
        </div>
      )}

      {decision && (
        <DecisionDialog
          decision={decision}
          accessToken={accessToken}
          onClose={() => {
            setDecision(null)
            load()
          }}
          onDone={() => {
            setDecision(null)
            load()
          }}
        />
      )}
    </div>
  )
}

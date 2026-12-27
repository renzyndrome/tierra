import { Link } from '@tanstack/react-router'
// One registration: submitted answers, candidate records and actions.
// Follows the layout of ClaimQueue.

import { useState } from 'react'
import { claimReasonLabel, type ClaimReason } from '../../lib/memberClaim'
import { RECORD_HAS_ACCOUNT, type LoginState } from '../../lib/registrationReview'
import type { RegistrationItem } from '../../server/functions/memberRegistrationAdmin'
import { MemberPicker, type PickedMember } from './MemberPicker'

export interface RegistrationActions {
  onLink: (item: RegistrationItem, member: PickedMember) => void
  onNewMember: (item: RegistrationItem) => void
  onReject: (item: RegistrationItem) => void
  onSendLogin: (item: RegistrationItem, resend: boolean) => void
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString('en-PH', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  })
}

const STATUS_BADGES = {
  pending: ['Pending', 'bg-amber-100 text-amber-800'],
  linked: ['Linked', 'bg-emerald-100 text-emerald-800'],
  rejected: ['Rejected', 'bg-red-100 text-red-700'],
} as const

function loginLabel(login: LoginState): string {
  if (login.state === 'sent') {
    if (!login.sentAt) return 'Login sent'
    const date = new Date(login.sentAt).toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric' })
    return `Login sent ${date}`
  }
  return { none: 'No login', active: 'Login active', other: RECORD_HAS_ACCOUNT }[login.state as 'none' | 'active' | 'other']
}

const primaryButton =
  'min-h-11 px-4 py-2.5 text-sm font-semibold bg-[#8B1538] hover:bg-[#6B0F2B] disabled:opacity-40 text-white rounded-lg'
const outlineButton =
  'min-h-11 px-4 py-2.5 text-sm font-semibold border border-[#8B1538] text-[#8B1538] hover:bg-[#8B1538]/5 disabled:opacity-60 rounded-lg'

export function RegistrationCard({
  item,
  accessToken,
  canWrite,
  canInvite,
  busy,
  onLink,
  onNewMember,
  onReject,
  onSendLogin,
}: RegistrationActions & {
  item: RegistrationItem
  accessToken: string
  canWrite: boolean
  canInvite: boolean
  busy: boolean
}) {
  const reg = item.registration
  const [searching, setSearching] = useState(false)
  const [badge, tone] = STATUS_BADGES[reg.status]
  const birthday = `${MONTHS[reg.birthday_month - 1]} ${reg.birthday_day}, ${reg.birth_year}`
  const discipler = item.discipler_candidates[0]
  const disciplerMatch =
    reg.status === 'pending' && reg.discipler_name
      ? discipler
        ? `Record match: ${discipler.name} (${Math.round(discipler.score * 100)}%)`
        : 'No record match'
      : null
  const answers: [string, string | null][] = [
    ['Birthday', birthday],
    ['Mobile', reg.phone],
    ['Email', reg.email],
    ['Satellite', item.satellite_name],
    ['Quest Circle', item.circle_name],
    ['Discipler', reg.discipler_name],
    ['Ministries', item.ministry_names.join(', ')],
    ['Year joined', reg.year_joined ? String(reg.year_joined) : null],
  ]

  return (
    <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
      <div className="p-4 bg-gray-50 border-b border-gray-200">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0 flex-1">
            <p className="font-semibold text-gray-900 break-words">
              {reg.first_name} {reg.last_name}
            </p>
            <p className="text-xs text-gray-500 break-words">
              Submitted {formatDateTime(reg.created_at)}
              {item.service_label ? `, ${item.service_label}` : ''}
            </p>
          </div>
          <span className={`px-2 py-1 text-xs font-medium rounded-full ${tone}`}>{badge}</span>
        </div>
        <dl className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1 text-sm">
          {answers.map(([label, value]) => (
            <div key={label} className="flex gap-2 min-w-0">
              <dt className="w-24 shrink-0 text-gray-500">{label}</dt>
              <dd className="min-w-0 break-words text-gray-900">
                <span>{value || 'None'}</span>
                {label === 'Discipler' && disciplerMatch && (
                  <span className="block text-xs text-gray-500">{disciplerMatch}</span>
                )}
              </dd>
            </div>
          ))}
        </dl>
      </div>

      {reg.status === 'pending' ? (
        <div className="p-4">
          {item.candidates.length === 0 ? (
            <p className="text-sm text-gray-500 mb-4">No matching record.</p>
          ) : (
            <div className="space-y-2 mb-4">
              <p className="text-sm text-gray-600">Possible matches:</p>
              {item.candidates.map((cand, idx) => (
                <div
                  key={cand.id}
                  className={`flex flex-wrap items-center justify-between gap-3 p-3 rounded-lg border ${
                    idx === 0 ? 'border-[#8B1538]/40 bg-[#8B1538]/5' : 'border-gray-200'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium text-gray-900 break-words">{cand.name}</span>
                      <span className="text-xs font-semibold text-[#8B1538]">
                        {Math.round(cand.score * 100)}% match
                      </span>
                      {cand.already_linked && (
                        <span className="px-2 py-0.5 text-[10px] uppercase tracking-wide bg-amber-100 text-amber-800 rounded-full">
                          Already linked
                        </span>
                      )}
                    </div>
                    <div className="mt-1 flex flex-wrap gap-1 text-xs text-gray-500">
                      {cand.satellite_name && <span className="mr-2">{cand.satellite_name}</span>}
                      {cand.reasons.map((r) => (
                        <span key={r} className="px-2 py-0.5 text-[10px] bg-gray-100 text-gray-600 rounded">
                          {claimReasonLabel(r as ClaimReason)}
                        </span>
                      ))}
                    </div>
                  </div>
                  {canWrite && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => onLink(item, { id: cand.id, name: cand.name })}
                      className={`shrink-0 ${primaryButton}`}
                    >
                      Link
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}

          {canWrite && (
            <div className="pt-3 border-t border-gray-100 space-y-3">
              {searching && (
                <MemberPicker
                  id={`pick-${reg.id}`}
                  label="Member record"
                  accessToken={accessToken}
                  selected={null}
                  onSelect={(member) => {
                    if (!member) return
                    setSearching(false)
                    onLink(item, member)
                  }}
                />
              )}
              <div className="flex flex-wrap gap-2">
                <button type="button" disabled={busy} onClick={() => setSearching((v) => !v)} className={outlineButton}>
                  Pick other record
                </button>
                <button type="button" disabled={busy} onClick={() => onNewMember(item)} className={outlineButton}>
                  New member
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => onReject(item)}
                  className="min-h-11 px-4 py-2.5 text-sm text-gray-600 hover:text-red-600 disabled:opacity-60"
                >
                  Reject
                </button>
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="p-4 flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0 text-sm text-gray-600 break-words">
            {reg.status === 'rejected' ? (
              <p>Rejected{reg.note ? `: ${reg.note}` : ''}</p>
            ) : (
              <>
                <p>
                  {item.matched_member_name ? (
                    <>
                      {reg.auto_linked ? 'Auto-linked to ' : 'Linked to '}
                      {reg.matched_member_id ? (
                        <Link
                          to="/directory/members/$memberId"
                          params={{ memberId: reg.matched_member_id }}
                          className="font-semibold text-[#8B1538] underline underline-offset-2"
                        >
                          {item.matched_member_name}
                        </Link>
                      ) : (
                        <span className="font-semibold">{item.matched_member_name}</span>
                      )}
                    </>
                  ) : (
                    'Member record removed'
                  )}
                </p>
                {item.login && <p className="mt-1 text-xs text-gray-500">{loginLabel(item.login)}</p>}
                {reg.note && <p className="mt-1 text-xs text-amber-700">{reg.note}</p>}
              </>
            )}
          </div>
          {canInvite && (item.login?.state === 'none' || item.login?.state === 'sent') && (
            <button
              type="button"
              disabled={busy}
              onClick={() => onSendLogin(item, item.login?.state === 'sent')}
              className={outlineButton}
            >
              {item.login.state === 'sent' ? 'Resend login' : 'Send login'}
            </button>
          )}
        </div>
      )}
    </div>
  )
}

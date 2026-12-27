// Link a registration to a record, or create a new member from it.

import { useEffect, useState } from 'react'
import { useToast } from '../ui/toast'
import { Button } from '../ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../ui/dialog'
import { MemberPicker, type PickedMember } from './MemberPicker'
import {
  createMemberFromRegistration,
  getRegistrationDiff,
  linkRegistration,
  type LinkPreview,
  type RegistrationItem,
} from '../../server/functions/memberRegistrationAdmin'
import {
  REGISTRATION_FIELD_LABELS,
  defaultTicks,
  disciplerPrefill,
  type RegistrationField,
} from '../../lib/registrationReview'

/** member is null for a new record. */
export interface Decision {
  item: RegistrationItem
  member: PickedMember | null
}

export function DecisionDialog({
  decision,
  accessToken,
  onClose,
  onDone,
}: {
  decision: Decision
  accessToken: string
  onClose: () => void
  onDone: () => void
}) {
  const { item, member } = decision
  const reg = item.registration
  const toast = useToast()
  const [preview, setPreview] = useState<LinkPreview | null>(null)
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const [ticked, setTicked] = useState<RegistrationField[]>([])
  const [discipler, setDiscipler] = useState<PickedMember | null>(() =>
    member ? disciplerPrefill(item.discipler_candidates, member.id) : null,
  )
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!member) return
    let cancelled = false
    setError('')
    getRegistrationDiff({ data: { accessToken, registrationId: reg.id, memberId: member.id } })
      .then((result) => {
        if (cancelled) return
        setPreview(result)
        const prefilled = disciplerPrefill(item.discipler_candidates, member.id) !== null
        setTicked(defaultTicks(result.diffs, prefilled))
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Record failed to load. Retry.')
      })
    return () => {
      cancelled = true
    }
  }, [accessToken, reg.id, item, member, attempt])

  const toggle = (field: RegistrationField, on: boolean) =>
    setTicked((current) => (on ? [...current, field] : current.filter((f) => f !== field)))

  // Picking a discipler ticks the field when the record has none.
  const pickDiscipler = (picked: PickedMember | null) => {
    setDiscipler(picked)
    const empty = preview?.diffs.find((d) => d.field === 'discipler')?.current === ''
    toggle('discipler', false)
    if (picked && empty) toggle('discipler', true)
  }

  const needsDiscipler = ticked.includes('discipler') && !discipler

  const save = async () => {
    setSaving(true)
    try {
      const disciplerId = discipler?.id ?? null
      const result = member
        ? await linkRegistration({
            data: { accessToken, registrationId: reg.id, memberId: member.id, fields: ticked, disciplerId },
          })
        : await createMemberFromRegistration({ data: { accessToken, registrationId: reg.id, disciplerId } })
      toast.success(member ? 'Registration linked.' : 'Member created and linked.')
      if (result.notice) toast.error(result.notice)
      onDone()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Action failed. Retry.')
      setSaving(false)
    }
  }

  const disciplerPicker = (
    <div className="space-y-1">
      {reg.discipler_name && <p className="text-xs text-gray-500">Typed discipler: {reg.discipler_name}</p>}
      <MemberPicker
        id="registration-discipler"
        label="Discipler record"
        accessToken={accessToken}
        selected={discipler}
        onSelect={member ? pickDiscipler : setDiscipler}
        excludeId={member?.id}
      />
    </div>
  )

  return (
    <Dialog open onOpenChange={(open) => !open && !saving && onClose()}>
      <DialogContent className="sm:max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{member ? 'Link record' : 'New member'}</DialogTitle>
          <DialogDescription className="break-words">
            {member ? member.name : `${reg.first_name} ${reg.last_name}`}
          </DialogDescription>
        </DialogHeader>

        {!member ? (
          <div className="space-y-4">
            <p className="text-sm text-gray-600">Record created from the submitted answers.</p>
            {reg.discipler_name && disciplerPicker}
          </div>
        ) : error ? (
          <div className="space-y-2">
            <p className="text-sm text-red-600">{error}</p>
            <Button variant="outline" onClick={() => setAttempt((n) => n + 1)}>
              Retry
            </Button>
          </div>
        ) : !preview ? (
          <p className="text-sm text-gray-500">Loading…</p>
        ) : preview.diffs.length === 0 ? (
          <p className="text-sm text-gray-500">No differing answers.</p>
        ) : (
          <fieldset className="space-y-3">
            <legend className="mb-2 text-sm text-gray-600">Ticked answers replace record values.</legend>
            {preview.diffs.map((diff) => (
              <div key={diff.field} className="rounded-lg border border-gray-200 p-3">
                <label className="flex items-start gap-3 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={ticked.includes(diff.field)}
                    onChange={(e) => toggle(diff.field, e.target.checked)}
                    className="mt-0.5 w-5 h-5 rounded border-gray-300 text-[#8B1538] focus:ring-[#8B1538]"
                  />
                  <span className="min-w-0 text-sm break-words">
                    <span className="block font-medium text-gray-900">{REGISTRATION_FIELD_LABELS[diff.field]}</span>
                    <span className="block text-gray-900">Answer: {diff.submitted}</span>
                    <span className="block text-gray-500">Record: {diff.current || 'Empty'}</span>
                  </span>
                </label>
                {diff.field === 'discipler' && <div className="mt-2 pl-8">{disciplerPicker}</div>}
              </div>
            ))}
          </fieldset>
        )}

        {needsDiscipler && <p className="text-sm text-amber-700">Discipler not selected.</p>}

        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button
            onClick={save}
            disabled={saving || needsDiscipler || (member !== null && !preview)}
            className="bg-[#8B1538] hover:bg-[#6B0F2B] text-white"
          >
            {saving ? 'Saving…' : member ? 'Link' : 'Create record'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

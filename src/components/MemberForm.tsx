// Quest Laguna Directory - Member Form Component

import { useState, useEffect } from 'react'
import type { Member, MemberInsert, SatelliteRow, CellGroup } from '../lib/types'
import { uploadMemberPhoto, getPlaceholderAvatar } from '../lib/storage'
import { CIVIL_STATUSES, MEMBER_CATEGORIES, FOLLOW_THROUGH_STAGES, DISCIPLESHIP_JOURNEY_STAGES, LEADERSHIP_LEVELS } from '../lib/constants'
import { circleAfterDisciplerPick, circlesLedBy, circlesNotLedBy, disciplerToNarrowBy } from '../lib/circleRules'
import { cleanPart, composeName, initialNameParts, type NameParts } from '../lib/nameParts'

type NamePartKey = keyof NameParts
type NamePartsForm = Record<NamePartKey, string>

const EMPTY_NAME_PARTS: NamePartsForm = { first_name: '', middle_name: '', last_name: '', suffix: '' }

const NAME_PART_FIELDS: { key: NamePartKey; label: string; required: boolean }[] = [
  { key: 'first_name', label: 'First name', required: true },
  { key: 'middle_name', label: 'Middle name', required: false },
  { key: 'last_name', label: 'Last name', required: true },
  { key: 'suffix', label: 'Suffix', required: false },
]

const cleanNameParts = (f: NamePartsForm): NameParts => ({
  first_name: cleanPart(f.first_name),
  middle_name: cleanPart(f.middle_name),
  last_name: cleanPart(f.last_name),
  suffix: cleanPart(f.suffix),
})

interface MemberFormProps {
  member?: Member | null
  satellites: SatelliteRow[]
  cellGroups?: CellGroup[]
  currentCellGroupId?: string | null
  allMembers?: { id: string; name: string }[]
  currentDisciplerId?: string | null
  /**
   * The stored discipler as the profile read returns it (edit page). Names a
   * discipler missing from allMembers (archived) in the Discipler field.
   */
  currentDiscipler?: { id: string; name: string } | null
  /**
   * Quest Circle list still loading or failed to load (create page). While
   * loading, the Discipler field waits, so a discipler pick always applies
   * the circle rules. Omitted: the list is loaded (or not used).
   */
  circlesLoad?: 'loading' | 'failed'
  onSubmit: (data: MemberInsert, cellGroupId?: string | null) => Promise<void>
  onCancel: () => void
  isSubmitting?: boolean
}

export function MemberForm({
  member,
  satellites,
  cellGroups,
  currentCellGroupId,
  allMembers,
  currentDisciplerId,
  currentDiscipler,
  circlesLoad,
  onSubmit,
  onCancel,
  isSubmitting = false,
}: MemberFormProps) {
  const [formData, setFormData] = useState<MemberInsert>({
    name: '',
    email: null,
    phone: null,
    age: null,
    birthday: null,
    gender: null,
    city: '',
    address: null,
    satellite_id: null,
    discipleship_stage: 'Newbie',
    membership_status: 'active',
    joined_date: null,
    photo_url: null,
    bio: null,
    spiritual_description: null,
    prayer_needs: null,
    emergency_contact_name: null,
    emergency_contact_phone: null,
    civil_status: null,
    spouse_name: null,
    wedding_anniversary: null,
    num_children: null,
    member_category: null,
    follow_through: null,
    discipleship_journey: null,
    leadership_level: 'Member',
    community: null,
    facebook_url: null,
    spiritual_name: null,
    is_vision_keeper: false,
    is_full_time: false,
  })

  const [selectedCellGroupId, setSelectedCellGroupId] = useState<string | null>(currentCellGroupId ?? null)
  const [selectedDisciplerId, setSelectedDisciplerId] = useState<string | null>(currentDisciplerId ?? null)
  // True after picking a discipler who leads two or more circles, until a
  // Quest Circle option (or "No Quest Circle") is chosen.
  const [circleChoiceRequired, setCircleChoiceRequired] = useState(false)
  const [photoFile, setPhotoFile] = useState<File | null>(null)
  const [photoPreview, setPhotoPreview] = useState<string | null>(null)
  const [uploadingPhoto, setUploadingPhoto] = useState(false)
  const [errors, setErrors] = useState<Record<string, string>>({})
  // Split name. On an edit the boxes start from the stored split (auto or
  // confirmed) or a guess from `name`; the parts are saved, and `name` rebuilt
  // from them, only after a name box changes.
  const [nameParts, setNameParts] = useState<NamePartsForm>(EMPTY_NAME_PARTS)
  const [nameTouched, setNameTouched] = useState(false)
  const [nameSource, setNameSource] = useState<'confirmed' | 'auto' | 'guess' | null>(null)

  // Initialize form with member data if editing
  useEffect(() => {
    if (member) {
      const init = initialNameParts(member)
      setNameParts({
        first_name: init.parts.first_name ?? '',
        middle_name: init.parts.middle_name ?? '',
        last_name: init.parts.last_name ?? '',
        suffix: init.parts.suffix ?? '',
      })
      setNameSource(init.source)
      setNameTouched(false)
      setFormData({
        name: member.name,
        email: member.email,
        phone: member.phone,
        age: member.age,
        birthday: member.birthday,
        gender: member.gender,
        city: member.city,
        address: member.address,
        satellite_id: member.satellite_id,
        discipleship_stage: member.discipleship_stage,
        membership_status: member.membership_status,
        joined_date: member.joined_date,
        photo_url: member.photo_url,
        bio: member.bio,
        spiritual_description: member.spiritual_description,
        prayer_needs: member.prayer_needs,
        emergency_contact_name: member.emergency_contact_name,
        emergency_contact_phone: member.emergency_contact_phone,
        civil_status: member.civil_status,
        spouse_name: member.spouse_name,
        wedding_anniversary: member.wedding_anniversary,
        num_children: member.num_children,
        member_category: member.member_category,
        follow_through: member.follow_through,
        discipleship_journey: member.discipleship_journey,
        leadership_level: member.leadership_level,
        community: member.community,
        facebook_url: member.facebook_url,
        spiritual_name: member.spiritual_name,
        is_vision_keeper: member.is_vision_keeper,
        is_full_time: member.is_full_time,
      })
      setPhotoPreview(member.photo_url)
    }
  }, [member])

  const handleChange = (
    e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>
  ) => {
    const { name, value, type } = e.target

    let parsedValue: string | number | boolean | null = value

    if (type === 'checkbox') {
      parsedValue = (e.target as HTMLInputElement).checked
    } else if (type === 'number') {
      parsedValue = value ? parseInt(value, 10) : null
    } else if (value === '') {
      parsedValue = null
    }

    setFormData((prev) => ({
      ...prev,
      [name]: parsedValue,
    }))

    // Clear error for this field
    if (errors[name]) {
      setErrors((prev) => {
        const newErrors = { ...prev }
        delete newErrors[name]
        return newErrors
      })
    }
  }

  const handleNamePartChange = (key: NamePartKey, value: string) => {
    const next = { ...nameParts, [key]: value }
    setNameParts(next)
    setNameTouched(true)
    setFormData((prev) => ({ ...prev, name: composeName(cleanNameParts(next)) }))
    if (errors[key] || errors.name) {
      setErrors((prev) => {
        const newErrors = { ...prev }
        delete newErrors[key]
        delete newErrors.name
        return newErrors
      })
    }
  }

  // The name is written on a create, and on an edit once a name box changed.
  const writesName = !member || nameTouched

  const handlePhotoChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (file) {
      setPhotoFile(file)
      // Create preview
      const reader = new FileReader()
      reader.onloadend = () => {
        setPhotoPreview(reader.result as string)
      }
      reader.readAsDataURL(file)
    }
  }

  const validate = (): boolean => {
    const newErrors: Record<string, string> = {}

    if (writesName) {
      const parts = cleanNameParts(nameParts)
      if (!parts.first_name) newErrors.first_name = 'First name required.'
      if (!parts.last_name) newErrors.last_name = 'Last name required.'
      if (composeName(parts).length > 100) newErrors.name = 'Full name over 100 characters. Shorten a part.'
    }

    if (formData.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(formData.email)) {
      newErrors.email = 'Email address invalid.'
    }

    if (formData.age && (formData.age < 1 || formData.age > 120)) {
      newErrors.age = 'Age must be between 1 and 120'
    }

    setErrors(newErrors)
    return Object.keys(newErrors).length === 0
  }

  // On an edit, circles the member leads or co-leads are never offered: a
  // circle leader cannot join their own circle as a member. Teams are never
  // offered: team membership is managed on the team's own page.
  const joinableCircles = cellGroups ? circlesNotLedBy(cellGroups, member?.id) : []

  // A chosen discipler narrows the Quest Circle field to the circles they lead
  // or co-lead. The current selection stays listed so it still shows. A
  // stored discipler missing from the picker (archived) narrows nothing.
  const narrowByDisciplerId = disciplerToNarrowBy(selectedDisciplerId, allMembers)
  const circleOptions = (() => {
    if (!cellGroups) return []
    const base = narrowByDisciplerId ? circlesLedBy(joinableCircles, narrowByDisciplerId) : joinableCircles
    const current = selectedCellGroupId && !base.some((cg) => cg.id === selectedCellGroupId)
      ? cellGroups.find((cg) => cg.id === selectedCellGroupId)
      : undefined
    return current ? [current, ...base] : base
  })()

  const handleDisciplerChange = (id: string | null) => {
    setSelectedDisciplerId(id)
    if (!cellGroups) return
    if (!id) {
      // No discipler: the field lists every circle again and keeps its value.
      setCircleChoiceRequired(false)
      return
    }
    const next = circleAfterDisciplerPick(circlesLedBy(joinableCircles, id).map((cg) => cg.id))
    setSelectedCellGroupId(next.selectedId)
    setCircleChoiceRequired(next.choiceRequired)
  }

  const handleCircleChange = (id: string | null) => {
    setSelectedCellGroupId(id)
    setCircleChoiceRequired(false)
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()

    if (circleChoiceRequired) {
      return
    }

    if (!validate()) {
      return
    }

    let photoUrl = formData.photo_url

    // Upload photo if selected
    if (photoFile) {
      setUploadingPhoto(true)
      const tempId = member?.id || `temp-${Date.now()}`
      const { url, error } = await uploadMemberPhoto(tempId, photoFile)
      setUploadingPhoto(false)

      if (error) {
        setErrors((prev) => ({ ...prev, photo: error.message }))
        return
      }

      photoUrl = url
    }

    // Parts only when the name is written, so an unrelated edit never
    // confirms a guessed split (the server stamps a sent split as confirmed).
    const parts = cleanNameParts(nameParts)
    await onSubmit({
      ...formData,
      ...(writesName ? { ...parts, name: composeName(parts) } : {}),
      photo_url: photoUrl,
      ...(allMembers ? { discipler_id: selectedDisciplerId } : {}),
    }, cellGroups ? selectedCellGroupId : undefined)
  }

  const avatarUrl = photoPreview || getPlaceholderAvatar(formData.name || 'New Member')

  return (
    <form onSubmit={handleSubmit} className="space-y-6">
      {/* Photo Upload */}
      <div className="flex items-center gap-6">
        <div className="relative">
          <img
            src={avatarUrl}
            alt="Profile"
            className="w-24 h-24 rounded-full object-cover"
          />
          <label className="absolute bottom-0 right-0 p-1 bg-[#8B1538] rounded-full cursor-pointer hover:bg-[#6B0F2B] transition-colors">
            <svg className="w-4 h-4 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 9a2 2 0 012-2h.93a2 2 0 001.664-.89l.812-1.22A2 2 0 0110.07 4h3.86a2 2 0 011.664.89l.812 1.22A2 2 0 0018.07 7H19a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2V9z" />
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 13a3 3 0 11-6 0 3 3 0 016 0z" />
            </svg>
            <input
              type="file"
              aria-label="Upload photo"
              accept="image/*"
              onChange={handlePhotoChange}
              className="hidden"
            />
          </label>
        </div>
        <div>
          <p className="text-sm text-gray-600">Upload a profile photo</p>
          <p className="text-xs text-gray-400">JPEG, PNG, WebP, GIF. Max 5MB.</p>
          {errors.photo && <p className="text-xs text-red-500 mt-1">{errors.photo}</p>}
        </div>
      </div>

      {/* Basic Information */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* Name (split) */}
        <div className="md:col-span-2">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {NAME_PART_FIELDS.map((f) => (
              <div key={f.key}>
                <label htmlFor={`member-${f.key}`} className="block text-sm font-medium text-gray-700 mb-1">
                  {f.label} {f.required && <span className="text-red-500">*</span>}
                </label>
                <input
                  id={`member-${f.key}`}
                  type="text"
                  name={f.key}
                  value={nameParts[f.key]}
                  onChange={(e) => handleNamePartChange(f.key, e.target.value)}
                  maxLength={f.key === 'suffix' ? 20 : 60}
                  className={`w-full px-3 py-2 border rounded-lg focus:ring-2 focus:ring-[#8B1538] focus:border-transparent outline-none ${
                    errors[f.key] ? 'border-red-500' : 'border-gray-300'
                  }`}
                  placeholder={f.label}
                />
                {errors[f.key] && <p className="text-xs text-red-500 mt-1">{errors[f.key]}</p>}
              </div>
            ))}
          </div>
          {errors.name && <p className="text-xs text-red-500 mt-1">{errors.name}</p>}
          {member && !nameTouched && nameSource === 'guess' && (
            <p className="text-xs text-amber-700 mt-1">Guessed split. Saved only after a name edit.</p>
          )}
          {member && !nameTouched && nameSource === 'auto' && (
            <p className="text-xs text-gray-500 mt-1">Auto split from a two-word name.</p>
          )}
          {member && nameTouched && formData.name !== member.name && (
            <p className="text-xs text-gray-500 mt-1">Display name on save: {formData.name || '–'}</p>
          )}
        </div>

        {/* Email */}
        <div>
          <label htmlFor="member-email" className="block text-sm font-medium text-gray-700 mb-1">Email</label>
          <input
            id="member-email"
            type="email"
            name="email"
            value={formData.email || ''}
            onChange={handleChange}
            className={`w-full px-3 py-2 border rounded-lg focus:ring-2 focus:ring-[#8B1538] focus:border-transparent outline-none ${
              errors.email ? 'border-red-500' : 'border-gray-300'
            }`}
            placeholder="email@example.com"
          />
          {errors.email && <p className="text-xs text-red-500 mt-1">{errors.email}</p>}
        </div>

        {/* Phone */}
        <div>
          <label htmlFor="member-phone" className="block text-sm font-medium text-gray-700 mb-1">Phone</label>
          <input
            id="member-phone"
            type="tel"
            name="phone"
            inputMode="tel"
            value={formData.phone || ''}
            onChange={handleChange}
            className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-[#8B1538] focus:border-transparent outline-none"
            placeholder="09XX XXX XXXX"
          />
        </div>

        {/* Facebook URL */}
        <div>
          <label htmlFor="member-facebook_url" className="block text-sm font-medium text-gray-700 mb-1">Facebook URL</label>
          <input
            id="member-facebook_url"
            type="url"
            name="facebook_url"
            value={formData.facebook_url || ''}
            onChange={handleChange}
            className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-[#8B1538] focus:border-transparent outline-none"
            placeholder="https://facebook.com/username"
          />
        </div>

        {/* Age */}
        <div>
          <label htmlFor="member-age" className="block text-sm font-medium text-gray-700 mb-1">Age</label>
          <input
            id="member-age"
            type="number"
            name="age"
            inputMode="numeric"
            value={formData.age || ''}
            onChange={handleChange}
            min="1"
            max="120"
            className={`w-full px-3 py-2 border rounded-lg focus:ring-2 focus:ring-[#8B1538] focus:border-transparent outline-none ${
              errors.age ? 'border-red-500' : 'border-gray-300'
            }`}
            placeholder="Age"
          />
          {errors.age && <p className="text-xs text-red-500 mt-1">{errors.age}</p>}
        </div>

        {/* Birthday */}
        <div>
          <label htmlFor="member-birthday" className="block text-sm font-medium text-gray-700 mb-1">Birthday</label>
          <input
            id="member-birthday"
            type="date"
            name="birthday"
            value={formData.birthday || ''}
            onChange={handleChange}
            className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-[#8B1538] focus:border-transparent outline-none"
          />
        </div>

        {/* Gender */}
        <div>
          <label htmlFor="member-gender" className="block text-sm font-medium text-gray-700 mb-1">Gender</label>
          <select
            id="member-gender"
            name="gender"
            value={formData.gender || ''}
            onChange={handleChange}
            className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-[#8B1538] focus:border-transparent outline-none"
          >
            <option value="">Select gender</option>
            <option value="male">Male</option>
            <option value="female">Female</option>
          </select>
        </div>

        {/* City */}
        <div>
          <label htmlFor="member-city" className="block text-sm font-medium text-gray-700 mb-1">
            City
          </label>
          <input
            id="member-city"
            type="text"
            name="city"
            value={formData.city}
            onChange={handleChange}
            className={`w-full px-3 py-2 border rounded-lg focus:ring-2 focus:ring-[#8B1538] focus:border-transparent outline-none ${
              errors.city ? 'border-red-500' : 'border-gray-300'
            }`}
            placeholder="City"
          />
          {errors.city && <p className="text-xs text-red-500 mt-1">{errors.city}</p>}
        </div>

        {/* Address */}
        <div>
          <label htmlFor="member-address" className="block text-sm font-medium text-gray-700 mb-1">Address</label>
          <input
            id="member-address"
            type="text"
            name="address"
            value={formData.address || ''}
            onChange={handleChange}
            className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-[#8B1538] focus:border-transparent outline-none"
            placeholder="Full address"
          />
        </div>
      </div>

      {/* Church Information */}
      <div className="border-t pt-6">
        <h3 className="text-lg font-semibold text-gray-900 mb-4">Church Information</h3>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* Satellite */}
          <div>
            <label htmlFor="member-satellite_id" className="block text-sm font-medium text-gray-700 mb-1">Satellite</label>
            <select
              id="member-satellite_id"
              name="satellite_id"
              value={formData.satellite_id || ''}
              onChange={handleChange}
              className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-[#8B1538] focus:border-transparent outline-none"
            >
              <option value="">Select satellite</option>
              {satellites.map((sat) => (
                <option key={sat.id} value={sat.id}>
                  {sat.name}
                </option>
              ))}
            </select>
          </div>

          {/* Quest Circle (searchable). Hidden when the list failed to load. */}
          {circlesLoad === 'failed' && (
            <p className="text-sm text-amber-700 md:pt-7">Quest Circles not loaded. Reload to assign a circle.</p>
          )}
          {circlesLoad !== 'failed' && cellGroups && cellGroups.length > 0 && (
            <div>
              <CellGroupSearch
                cellGroups={circleOptions}
                selectedId={selectedCellGroupId}
                onChange={handleCircleChange}
              />
              {circleChoiceRequired && (
                <p className="mt-1 text-xs text-amber-700">Choose a Quest Circle.</p>
              )}
            </div>
          )}

          {/* Discipler (searchable). Waits for the Quest Circle list, so a pick
              always applies the circle preselect and choice rule. */}
          {allMembers && allMembers.length > 0 && (
            circlesLoad === 'loading' ? (
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Discipler</label>
                <p className="px-3 py-2 text-sm text-gray-500">Loading Quest Circles...</p>
              </div>
            ) : (
              <DisciplerSearch
                members={allMembers.filter(m => m.id !== member?.id)}
                selectedId={selectedDisciplerId}
                unlistedName={
                  currentDiscipler && currentDiscipler.id === selectedDisciplerId ? currentDiscipler.name : null
                }
                onChange={handleDisciplerChange}
              />
            )
          )}

          {/* Discipleship Stage */}
          <div>
            <label htmlFor="member-discipleship_stage" className="block text-sm font-medium text-gray-700 mb-1">
              Discipleship Stage
            </label>
            <select
              id="member-discipleship_stage"
              name="discipleship_stage"
              value={formData.discipleship_stage}
              onChange={handleChange}
              className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-[#8B1538] focus:border-transparent outline-none"
            >
              <option value="Newbie">New Friends</option>
              <option value="Growing">Schooling</option>
              <option value="Leader">Leader</option>
            </select>
          </div>

          {/* Membership Status */}
          <div>
            <label htmlFor="member-membership_status" className="block text-sm font-medium text-gray-700 mb-1">Membership Status</label>
            <select
              id="member-membership_status"
              name="membership_status"
              value={formData.membership_status || 'active'}
              onChange={handleChange}
              className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-[#8B1538] focus:border-transparent outline-none"
            >
              <option value="visitor">Visitor</option>
              <option value="regular">Regular</option>
              <option value="active">Active</option>
              <option value="inactive">Inactive</option>
            </select>
          </div>

          {/* Joined Date */}
          <div>
            <label htmlFor="member-joined_date" className="block text-sm font-medium text-gray-700 mb-1">Joined Date</label>
            <input
              id="member-joined_date"
              type="date"
              name="joined_date"
              value={formData.joined_date || ''}
              onChange={handleChange}
              className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-[#8B1538] focus:border-transparent outline-none"
            />
          </div>

          {/* Member Category */}
          <div>
            <label htmlFor="member-member_category" className="block text-sm font-medium text-gray-700 mb-1">Category</label>
            <select
              id="member-member_category"
              name="member_category"
              value={formData.member_category || ''}
              onChange={handleChange}
              className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-[#8B1538] focus:border-transparent outline-none"
            >
              <option value="">Select category</option>
              {MEMBER_CATEGORIES.map((cat) => (
                <option key={cat.value} value={cat.value}>{cat.label}</option>
              ))}
            </select>
          </div>

          {/* Leadership Level */}
          <div>
            <label htmlFor="member-leadership_level" className="block text-sm font-medium text-gray-700 mb-1">Leadership Level</label>
            <select
              id="member-leadership_level"
              name="leadership_level"
              value={formData.leadership_level || 'Member'}
              onChange={handleChange}
              className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-[#8B1538] focus:border-transparent outline-none"
            >
              {LEADERSHIP_LEVELS.map((level) => (
                <option key={level.value} value={level.value}>{level.label}</option>
              ))}
            </select>
          </div>

          {/* Discipleship Journey */}
          <div>
            <label htmlFor="member-discipleship_journey" className="block text-sm font-medium text-gray-700 mb-1">Discipleship Journey</label>
            <select
              id="member-discipleship_journey"
              name="discipleship_journey"
              value={formData.discipleship_journey || ''}
              onChange={handleChange}
              className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-[#8B1538] focus:border-transparent outline-none"
            >
              <option value="">Select journey stage</option>
              {DISCIPLESHIP_JOURNEY_STAGES.map((stage) => (
                <option key={stage.value} value={stage.value}>{stage.label}</option>
              ))}
            </select>
          </div>

          {/* Follow Through */}
          <div>
            <label htmlFor="member-follow_through" className="block text-sm font-medium text-gray-700 mb-1">Follow Through</label>
            <select
              id="member-follow_through"
              name="follow_through"
              value={formData.follow_through || ''}
              onChange={handleChange}
              className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-[#8B1538] focus:border-transparent outline-none"
            >
              <option value="">Select stage</option>
              {FOLLOW_THROUGH_STAGES.map((stage) => (
                <option key={stage.value} value={stage.value}>{stage.label}</option>
              ))}
            </select>
          </div>

          {/* Community */}
          <div>
            <label htmlFor="member-community" className="block text-sm font-medium text-gray-700 mb-1">Community</label>
            <input
              id="member-community"
              type="text"
              name="community"
              value={formData.community || ''}
              onChange={handleChange}
              className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-[#8B1538] focus:border-transparent outline-none"
              placeholder="Sub-area (e.g., Dela Paz)"
            />
          </div>
        </div>
      </div>

      {/* Personal Details */}
      <div className="border-t pt-6">
        <h3 className="text-lg font-semibold text-gray-900 mb-4">Personal Details</h3>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* Civil Status */}
          <div>
            <label htmlFor="member-civil_status" className="block text-sm font-medium text-gray-700 mb-1">Civil Status</label>
            <select
              id="member-civil_status"
              name="civil_status"
              value={formData.civil_status || ''}
              onChange={handleChange}
              className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-[#8B1538] focus:border-transparent outline-none"
            >
              <option value="">Select status</option>
              {CIVIL_STATUSES.map((status) => (
                <option key={status.value} value={status.value}>{status.label}</option>
              ))}
            </select>
          </div>

          {/* Num Children */}
          <div>
            <label htmlFor="member-num_children" className="block text-sm font-medium text-gray-700 mb-1">Number of Children</label>
            <input
              id="member-num_children"
              type="number"
              name="num_children"
              inputMode="numeric"
              value={formData.num_children ?? ''}
              onChange={handleChange}
              min="0"
              className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-[#8B1538] focus:border-transparent outline-none"
              placeholder="0"
            />
          </div>

          {/* Spouse Name (show when married) */}
          {formData.civil_status === 'married' && (
            <>
              <div>
                <label htmlFor="member-spouse_name" className="block text-sm font-medium text-gray-700 mb-1">Spouse Name</label>
                <input
                  id="member-spouse_name"
                  type="text"
                  name="spouse_name"
                  value={formData.spouse_name || ''}
                  onChange={handleChange}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-[#8B1538] focus:border-transparent outline-none"
                  placeholder="Spouse's name"
                />
              </div>
              <div>
                <label htmlFor="member-wedding_anniversary" className="block text-sm font-medium text-gray-700 mb-1">Wedding Anniversary</label>
                <input
                  id="member-wedding_anniversary"
                  type="text"
                  name="wedding_anniversary"
                  value={formData.wedding_anniversary || ''}
                  onChange={handleChange}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-[#8B1538] focus:border-transparent outline-none"
                  placeholder="e.g., 12/4"
                />
              </div>
            </>
          )}

          {/* Special Designations */}
          <div>
            <label htmlFor="member-spiritual_name" className="block text-sm font-medium text-gray-700 mb-1">Spiritual Name</label>
            <input
              id="member-spiritual_name"
              type="text"
              name="spiritual_name"
              value={formData.spiritual_name || ''}
              onChange={handleChange}
              className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-[#8B1538] focus:border-transparent outline-none"
              placeholder="Vision/spiritual name"
            />
          </div>

          <div className="flex items-center gap-6 pt-6">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                name="is_vision_keeper"
                checked={formData.is_vision_keeper || false}
                onChange={handleChange}
                className="w-4 h-4 text-[#8B1538] rounded border-gray-300 focus:ring-[#8B1538]"
              />
              <span className="text-sm text-gray-700">Vision Keeper</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                name="is_full_time"
                checked={formData.is_full_time || false}
                onChange={handleChange}
                className="w-4 h-4 text-[#8B1538] rounded border-gray-300 focus:ring-[#8B1538]"
              />
              <span className="text-sm text-gray-700">Full-Time</span>
            </label>
          </div>
        </div>
      </div>

      {/* Profile */}
      <div className="border-t pt-6">
        <h3 className="text-lg font-semibold text-gray-900 mb-4">Profile</h3>
        <div className="space-y-4">
          {/* Bio */}
          <div>
            <label htmlFor="member-bio" className="block text-sm font-medium text-gray-700 mb-1">Bio</label>
            <textarea
              id="member-bio"
              name="bio"
              value={formData.bio || ''}
              onChange={handleChange}
              rows={3}
              maxLength={500}
              className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-[#8B1538] focus:border-transparent outline-none resize-none"
              placeholder="Brief introduction..."
            />
          </div>

          {/* Spiritual Description */}
          <div>
            <label htmlFor="member-spiritual_description" className="block text-sm font-medium text-gray-700 mb-1">Spiritual Journey</label>
            <textarea
              id="member-spiritual_description"
              name="spiritual_description"
              value={formData.spiritual_description || ''}
              onChange={handleChange}
              rows={3}
              maxLength={500}
              className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-[#8B1538] focus:border-transparent outline-none resize-none"
              placeholder="Share your spiritual journey..."
            />
          </div>

          {/* Prayer Needs */}
          <div>
            <label htmlFor="member-prayer_needs" className="block text-sm font-medium text-gray-700 mb-1">Prayer Needs</label>
            <textarea
              id="member-prayer_needs"
              name="prayer_needs"
              value={formData.prayer_needs || ''}
              onChange={handleChange}
              rows={2}
              maxLength={500}
              className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-[#8B1538] focus:border-transparent outline-none resize-none"
              placeholder="How can we pray for you?"
            />
          </div>
        </div>
      </div>

      {/* Emergency Contact */}
      <div className="border-t pt-6">
        <h3 className="text-lg font-semibold text-gray-900 mb-4">Emergency Contact</h3>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label htmlFor="member-emergency_contact_name" className="block text-sm font-medium text-gray-700 mb-1">Contact Name</label>
            <input
              id="member-emergency_contact_name"
              type="text"
              name="emergency_contact_name"
              value={formData.emergency_contact_name || ''}
              onChange={handleChange}
              className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-[#8B1538] focus:border-transparent outline-none"
              placeholder="Emergency contact name"
            />
          </div>
          <div>
            <label htmlFor="member-emergency_contact_phone" className="block text-sm font-medium text-gray-700 mb-1">Contact Phone</label>
            <input
              id="member-emergency_contact_phone"
              type="tel"
              name="emergency_contact_phone"
              inputMode="tel"
              value={formData.emergency_contact_phone || ''}
              onChange={handleChange}
              className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-[#8B1538] focus:border-transparent outline-none"
              placeholder="Emergency contact phone"
            />
          </div>
        </div>
      </div>

      {/* Actions */}
      <div className="flex justify-end gap-3 pt-4 border-t">
        <button
          type="button"
          onClick={onCancel}
          disabled={isSubmitting || uploadingPhoto}
          className="px-4 py-2 text-gray-700 bg-gray-100 rounded-lg hover:bg-gray-200 transition-colors disabled:opacity-50"
        >
          Cancel
        </button>
        <button
          type="submit"
          disabled={isSubmitting || uploadingPhoto || circleChoiceRequired}
          className="px-4 py-2 text-white bg-[#8B1538] rounded-lg hover:bg-[#6B0F2B] transition-colors disabled:opacity-50 flex items-center gap-2"
        >
          {(isSubmitting || uploadingPhoto) && (
            <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
          )}
          {member ? 'Update Member' : 'Create Member'}
        </button>
      </div>
    </form>
  )
}

// ============================================
// QUEST CIRCLE SEARCH (typeahead)
// ============================================

function CellGroupSearch({
  cellGroups,
  selectedId,
  onChange,
}: {
  cellGroups: CellGroup[]
  selectedId: string | null
  onChange: (id: string | null) => void
}) {
  const [query, setQuery] = useState('')
  const [isOpen, setIsOpen] = useState(false)

  const selectedGroup = selectedId ? cellGroups.find(cg => cg.id === selectedId) : null

  const filtered = query.trim()
    ? cellGroups.filter(cg => cg.name.toLowerCase().includes(query.toLowerCase()))
    : cellGroups

  const handleSelect = (id: string | null) => {
    onChange(id)
    setQuery('')
    setIsOpen(false)
  }

  return (
    <div className="relative">
      <label htmlFor="member-quest-circle" className="block text-sm font-medium text-gray-700 mb-1">Quest Circle</label>
      {selectedGroup ? (
        <div className="flex items-center justify-between px-3 py-2 border border-gray-300 rounded-lg bg-gray-50">
          <span className="text-sm text-gray-900 truncate">{selectedGroup.name}</span>
          <button
            type="button"
            onClick={() => handleSelect(null)}
            className="ml-2 text-gray-400 hover:text-red-500 flex-shrink-0"
            title="Remove Quest Circle"
            aria-label="Remove Quest Circle"
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>
      ) : (
        <input
          id="member-quest-circle"
          type="text"
          value={query}
          onChange={(e) => { setQuery(e.target.value); setIsOpen(true) }}
          onFocus={() => setIsOpen(true)}
          placeholder="Search Quest Circle..."
          className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-[#8B1538] focus:border-transparent outline-none"
        />
      )}
      {isOpen && !selectedGroup && (
        <div className="absolute z-10 w-full mt-1 bg-white border border-gray-200 rounded-lg shadow-lg max-h-48 overflow-y-auto">
          <button
            type="button"
            onClick={() => handleSelect(null)}
            className="w-full text-left px-3 py-2 text-sm text-gray-400 hover:bg-gray-50"
          >
            No Quest Circle
          </button>
          {filtered.length === 0 ? (
            <div className="px-3 py-2 text-sm text-gray-400">No matches</div>
          ) : (
            filtered.map(cg => (
              <button
                key={cg.id}
                type="button"
                onClick={() => handleSelect(cg.id)}
                className="w-full text-left px-3 py-2 text-sm text-gray-900 hover:bg-[#8B1538]/5 hover:text-[#8B1538]"
              >
                {cg.name}
              </button>
            ))
          )}
        </div>
      )}
      {/* Close dropdown on outside click */}
      {isOpen && !selectedGroup && (
        <div className="fixed inset-0 z-0" onClick={() => setIsOpen(false)} />
      )}
    </div>
  )
}

// ============================================
// DISCIPLER SEARCH (typeahead)
// ============================================

function DisciplerSearch({
  members,
  selectedId,
  unlistedName,
  onChange,
}: {
  members: { id: string; name: string }[]
  selectedId: string | null
  /** Name of a selected discipler missing from members (archived), when known. */
  unlistedName?: string | null
  onChange: (id: string | null) => void
}) {
  const [query, setQuery] = useState('')
  const [isOpen, setIsOpen] = useState(false)

  const selectedMember = selectedId ? members.find(m => m.id === selectedId) : null
  // A stored discipler not in the list (getAllMembersLite leaves out archived
  // members). Shown with a Clear action instead of an empty field that would
  // still keep the id.
  const unlisted = Boolean(selectedId) && !selectedMember

  const filtered = query.trim()
    ? members.filter(m => m.name.toLowerCase().includes(query.toLowerCase())).slice(0, 20)
    : members.slice(0, 20)

  const handleSelect = (id: string | null) => {
    onChange(id)
    setQuery('')
    setIsOpen(false)
  }

  return (
    <div className="relative">
      <label htmlFor="member-discipler" className="block text-sm font-medium text-gray-700 mb-1">Discipler</label>
      {unlisted ? (
        <div className="flex items-center justify-between px-3 py-2 border border-gray-300 rounded-lg bg-gray-50">
          <span className="text-sm text-gray-900 truncate">
            {unlistedName?.trim() || 'Archived member'}
            {unlistedName?.trim() && <span className="ml-2 text-xs text-gray-500">Archived</span>}
          </span>
          <button
            type="button"
            onClick={() => handleSelect(null)}
            className="ml-2 text-sm text-[#8B1538] hover:underline flex-shrink-0"
          >
            Clear
          </button>
        </div>
      ) : selectedMember ? (
        <div className="flex items-center justify-between px-3 py-2 border border-gray-300 rounded-lg bg-gray-50">
          <span className="text-sm text-gray-900 truncate">{selectedMember.name}</span>
          <button
            type="button"
            onClick={() => handleSelect(null)}
            className="ml-2 text-gray-400 hover:text-red-500 flex-shrink-0"
            title="Remove discipler"
            aria-label="Remove discipler"
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>
      ) : (
        <input
          id="member-discipler"
          type="text"
          value={query}
          onChange={(e) => { setQuery(e.target.value); setIsOpen(true) }}
          onFocus={() => setIsOpen(true)}
          placeholder="Search discipler..."
          className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-[#8B1538] focus:border-transparent outline-none"
        />
      )}
      {isOpen && !selectedMember && !unlisted && (
        <div className="absolute z-10 w-full mt-1 bg-white border border-gray-200 rounded-lg shadow-lg max-h-48 overflow-y-auto">
          <button
            type="button"
            onClick={() => handleSelect(null)}
            className="w-full text-left px-3 py-2 text-sm text-gray-400 hover:bg-gray-50"
          >
            No discipler
          </button>
          {filtered.length === 0 ? (
            <div className="px-3 py-2 text-sm text-gray-400">No matches</div>
          ) : (
            filtered.map(m => (
              <button
                key={m.id}
                type="button"
                onClick={() => handleSelect(m.id)}
                className="w-full text-left px-3 py-2 text-sm text-gray-900 hover:bg-[#8B1538]/5 hover:text-[#8B1538]"
              >
                {m.name}
              </button>
            ))
          )}
        </div>
      )}
      {isOpen && !selectedMember && !unlisted && (
        <div className="fixed inset-0 z-0" onClick={() => setIsOpen(false)} />
      )}
    </div>
  )
}

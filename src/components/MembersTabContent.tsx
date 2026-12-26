// Quest Laguna Directory - Members Tab Content (Card/Table Toggle)

import { useState, useMemo } from 'react'
import { Link } from '@tanstack/react-router'
import { MemberCard, MemberCardSkeleton } from './MemberCard'
import { archiveMember, restoreMember, deleteMember } from '../server/functions/members'
import { useAuth } from './AuthProvider'
import { useConfirm } from './ui/confirm-dialog'
import { useToast } from './ui/toast'
import { getPlaceholderAvatar } from '../lib/storage'
import { MEMBER_CATEGORIES, LEADERSHIP_LEVELS, DISCIPLESHIP_JOURNEY_STAGES, STAGE_LABELS } from '../lib/constants'
import type { Member, Satellite } from '../lib/types'
import { downloadExcel, downloadPDF } from '../lib/export'

// shadcn/ui
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from './ui/card'
import { Button } from './ui/button'
import { Input } from './ui/input'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from './ui/table'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from './ui/dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from './ui/dropdown-menu'

// ============================================
// TYPES
// ============================================

interface MembersTabContentProps {
  members: Member[]
  archivedMembers?: Member[]
  satellites: Satellite[]
  isLoading: boolean
  onDataChanged: () => void
  memberIdsInCellGroups?: Set<string>
}

type ViewMode = 'card' | 'table'

// ============================================
// COMPONENT
// ============================================

export function MembersTabContent({ members: activeMembers, archivedMembers = [], satellites, isLoading, onDataChanged, memberIdsInCellGroups }: MembersTabContentProps) {
  const { session } = useAuth()
  const toast = useToast()
  const confirm = useConfirm()
  const accessToken = session?.access_token ?? ''
  // View mode
  const [viewMode, setViewMode] = useState<ViewMode>('card')

  // Active or archived records. Every filter below works on the chosen list.
  const [recordView, setRecordView] = useState<'active' | 'archived'>('active')
  const members = recordView === 'archived' ? archivedMembers : activeMembers

  // Filters (internal — separate from dashboard shared filters)
  const [searchQuery, setSearchQuery] = useState('')
  const [filterSatellite, setFilterSatellite] = useState('')
  const [filterStage, setFilterStage] = useState('')
  const [filterStatus, setFilterStatus] = useState('')
  const [filterCity, setFilterCity] = useState('')
  const [filterCategory, setFilterCategory] = useState('')
  const [filterLeadership, setFilterLeadership] = useState('')
  const [filterJourney, setFilterJourney] = useState('')
  const [filterCellGroup, setFilterCellGroup] = useState('')
  const [filterDiscipler, setFilterDiscipler] = useState('')

  // Sort
  const [sortBy, setSortBy] = useState('name')
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('asc')

  // Actions
  const [selectedMember, setSelectedMember] = useState<Member | null>(null)
  const [showDeleteDialog, setShowDeleteDialog] = useState(false)
  const [isDeleting, setIsDeleting] = useState(false)

  // Derived data
  const uniqueCities = useMemo(
    () => [...new Set(members.map(m => m.city).filter(Boolean))].sort(),
    [members],
  )

  const hasFilters = filterSatellite || filterStage || filterStatus || filterCity || filterCategory || filterLeadership || filterJourney || filterCellGroup || filterDiscipler || sortBy !== 'name' || sortOrder !== 'asc'

  const clearFilters = () => {
    setFilterSatellite('')
    setFilterStage('')
    setFilterStatus('')
    setFilterCity('')
    setFilterCategory('')
    setFilterLeadership('')
    setFilterJourney('')
    setFilterCellGroup('')
    setFilterDiscipler('')
    setSortBy('name')
    setSortOrder('asc')
  }

  // Export helpers
  const [showExportMenu, setShowExportMenu] = useState(false)
  const exportMembers = (format: 'excel' | 'pdf') => {
    setShowExportMenu(false)
    const headers = ['Name', 'Email', 'Phone', 'Age', 'Gender', 'City', 'Satellite', 'Stage', 'Status', 'Leadership', 'Journey', 'Category', 'Joined Date']
    const rows = filteredMembers.map(m => [
      m.name,
      m.email || '',
      m.phone || '',
      m.age?.toString() || '',
      m.gender || '',
      m.city || '',
      satellites.find(s => s.id === m.satellite_id)?.name || '',
      STAGE_LABELS[m.discipleship_stage] || m.discipleship_stage,
      m.membership_status || '',
      m.leadership_level || '',
      DISCIPLESHIP_JOURNEY_STAGES.find(j => j.value === m.discipleship_journey)?.label || m.discipleship_journey || '',
      m.member_category || '',
      m.joined_date || '',
    ])
    if (format === 'excel') downloadExcel('members', headers, rows, 'Members')
    else downloadPDF('members', headers, rows, 'Members Directory')
  }

  // Filter + sort
  const filteredMembers = useMemo(() => members
    .filter((member) => {
      if (searchQuery) {
        const q = searchQuery.toLowerCase()
        const match = member.name.toLowerCase().includes(q) ||
          member.city.toLowerCase().includes(q) ||
          member.email?.toLowerCase().includes(q)
        if (!match) return false
      }
      if (filterSatellite && member.satellite_id !== filterSatellite) return false
      if (filterStage && member.discipleship_stage !== filterStage) return false
      if (filterStatus && member.membership_status !== filterStatus) return false
      if (filterCity && member.city !== filterCity) return false
      if (filterCategory && member.member_category !== filterCategory) return false
      if (filterLeadership && member.leadership_level !== filterLeadership) return false
      if (filterJourney && member.discipleship_journey !== filterJourney) return false
      if (filterCellGroup === 'no' && memberIdsInCellGroups?.has(member.id)) return false
      if (filterCellGroup === 'yes' && !memberIdsInCellGroups?.has(member.id)) return false
      if (filterDiscipler === 'no' && member.discipler_id) return false
      if (filterDiscipler === 'yes' && !member.discipler_id) return false
      return true
    })
    .sort((a, b) => {
      let cmp = 0
      switch (sortBy) {
        case 'name': cmp = a.name.localeCompare(b.name); break
        case 'age': cmp = (a.age || 0) - (b.age || 0); break
        case 'city': cmp = a.city.localeCompare(b.city); break
        case 'stage': cmp = a.discipleship_stage.localeCompare(b.discipleship_stage); break
        case 'status': cmp = (a.membership_status || '').localeCompare(b.membership_status || ''); break
        case 'newest': cmp = new Date(b.created_at).getTime() - new Date(a.created_at).getTime(); break
      }
      return sortOrder === 'desc' ? -cmp : cmp
    }), [
      members, searchQuery, filterSatellite, filterStage, filterStatus, filterCity,
      filterCategory, filterLeadership, filterJourney, filterCellGroup, filterDiscipler,
      memberIdsInCellGroups, sortBy, sortOrder,
    ])

  // Actions
  const satelliteNameById = useMemo(() => {
    const map = new Map<string, string>()
    for (const s of satellites) map.set(s.id, s.name)
    return map
  }, [satellites])

  const getSatelliteName = (satelliteId: string | null) => {
    if (!satelliteId) return 'N/A'
    return satelliteNameById.get(satelliteId)?.replace('Quest ', '') || 'N/A'
  }

  const handleArchive = async (member: Member) => {
    const ok = await confirm({
      title: `Archive ${member.name}.`,
      description: 'Restore from Archived.',
      confirmLabel: 'Archive',
    })
    if (!ok) return
    try {
      await archiveMember({ data: { accessToken, id: member.id } })
      onDataChanged()
    } catch (error) {
      console.error('Error archiving member:', error)
      // Refusals (disciples assigned, leads a circle) come back as the message.
      toast.error(error instanceof Error && error.message ? error.message : 'Archive failed. Retry.')
    }
  }

  const handleRestore = async (member: Member) => {
    try {
      await restoreMember({ data: { accessToken, id: member.id } })
      onDataChanged()
    } catch (error) {
      console.error('Error restoring member:', error)
      toast.error('Restore failed. Retry.')
    }
  }

  const handleDelete = async () => {
    if (!selectedMember) return
    setIsDeleting(true)
    try {
      await deleteMember({ data: { accessToken, id: selectedMember.id } })
      setShowDeleteDialog(false)
      setSelectedMember(null)
      onDataChanged()
    } catch (error) {
      console.error('Error deleting member:', error)
      // Refusals (disciples assigned, leads a circle, Agapay history) come back as the message.
      toast.error(error instanceof Error && error.message ? error.message : 'Delete failed. Retry.')
    } finally {
      setIsDeleting(false)
    }
  }

  return (
    <>
      <Card>
        <CardHeader>
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div>
              <CardTitle>Members Directory</CardTitle>
              <CardDescription>{isLoading ? 'Loading members...' : `${filteredMembers.length} members found`}</CardDescription>
            </div>
            <div className="flex items-center gap-2">
              <select
                value={recordView}
                onChange={(e) => setRecordView(e.target.value as 'active' | 'archived')}
                aria-label="Record status"
                className="px-3 py-1.5 border rounded-md text-sm bg-white"
              >
                <option value="active">Active</option>
                <option value="archived">Archived</option>
              </select>
              {/* View Toggle */}
              <div className="flex border rounded-lg overflow-hidden">
                <button
                  onClick={() => setViewMode('card')}
                  className={`px-3 py-1.5 text-sm ${viewMode === 'card' ? 'bg-gray-900 text-white' : 'bg-white text-gray-600 hover:bg-gray-50'}`}
                  title="Card view"
                  aria-label="Card view"
                >
                  <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2H6a2 2 0 01-2-2V6zM14 6a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2h-2a2 2 0 01-2-2V6zM4 16a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2H6a2 2 0 01-2-2v-2zM14 16a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2h-2a2 2 0 01-2-2v-2z" />
                  </svg>
                </button>
                <button
                  onClick={() => setViewMode('table')}
                  className={`px-3 py-1.5 text-sm ${viewMode === 'table' ? 'bg-gray-900 text-white' : 'bg-white text-gray-600 hover:bg-gray-50'}`}
                  title="Table view"
                  aria-label="Table view"
                >
                  <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 10h16M4 14h16M4 18h16" />
                  </svg>
                </button>
              </div>
              <div className="relative">
                <Button size="sm" variant="outline" onClick={() => setShowExportMenu(!showExportMenu)}>
                  <svg className="w-4 h-4 mr-1" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 10v6m0 0l-3-3m3 3l3-3m2 8H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" /></svg>
                  Export
                </Button>
                {showExportMenu && (
                  <>
                    <div className="fixed inset-0 z-10" onClick={() => setShowExportMenu(false)} />
                    <div className="absolute right-0 mt-1 bg-white border rounded-lg shadow-lg z-20 py-1 w-40">
                      <button onClick={() => exportMembers('excel')} className="w-full px-4 py-2 text-sm text-left hover:bg-gray-50 flex items-center gap-2">
                        <span className="text-green-600 font-bold text-xs">XLS</span> Excel
                      </button>
                      <button onClick={() => exportMembers('pdf')} className="w-full px-4 py-2 text-sm text-left hover:bg-gray-50 flex items-center gap-2">
                        <span className="text-red-600 font-bold text-xs">PDF</span> PDF
                      </button>
                    </div>
                  </>
                )}
              </div>
              <Link to="/admin/members/new">
                <Button size="sm">Add Member</Button>
              </Link>
            </div>
          </div>
        </CardHeader>
        <CardContent>
          {/* Search and Sort */}
          <div className="flex flex-col md:flex-row gap-3 mb-3">
            <div className="relative flex-1">
              <Input
                placeholder="Search by name, city, or email..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className={searchQuery ? 'pr-9' : undefined}
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Clear search"
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
                >
                  <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" /></svg>
                </button>
              )}
            </div>
            <div className="flex gap-2">
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value)}
                className="px-3 py-2 border rounded-lg text-sm bg-white"
              >
                <option value="name">Sort: Name</option>
                <option value="age">Sort: Age</option>
                <option value="city">Sort: City</option>
                <option value="stage">Sort: Stage</option>
                <option value="status">Sort: Status</option>
                <option value="newest">Sort: Newest</option>
              </select>
              <button
                onClick={() => setSortOrder(o => o === 'asc' ? 'desc' : 'asc')}
                className="px-3 py-2 border rounded-lg text-sm bg-white hover:bg-gray-50"
                title={sortOrder === 'asc' ? 'Ascending' : 'Descending'}
                aria-label={sortOrder === 'asc' ? 'Sort ascending' : 'Sort descending'}
              >
                {sortOrder === 'asc' ? '↑' : '↓'}
              </button>
            </div>
          </div>

          {/* Filters */}
          <div className="flex flex-wrap gap-2 mb-6">
            <select
              value={filterSatellite}
              onChange={(e) => setFilterSatellite(e.target.value)}
              className="px-3 py-1.5 border rounded-md text-sm bg-white"
            >
              <option value="">All Satellites</option>
              {satellites.filter(s => s.is_active).map((sat) => (
                <option key={sat.id} value={sat.id}>{sat.name}</option>
              ))}
            </select>
            <select
              value={filterStage}
              onChange={(e) => setFilterStage(e.target.value)}
              className="px-3 py-1.5 border rounded-md text-sm bg-white"
            >
              <option value="">All Stages</option>
              <option value="Newbie">New Friends</option>
              <option value="Growing">Schooling</option>
              <option value="Leader">Leader</option>
            </select>
            <select
              value={filterStatus}
              onChange={(e) => setFilterStatus(e.target.value)}
              className="px-3 py-1.5 border rounded-md text-sm bg-white"
            >
              <option value="">All Statuses</option>
              <option value="visitor">Visitor</option>
              <option value="regular">Regular</option>
              <option value="active">Active</option>
              <option value="inactive">Inactive</option>
            </select>
            <select
              value={filterCity}
              onChange={(e) => setFilterCity(e.target.value)}
              className="px-3 py-1.5 border rounded-md text-sm bg-white"
            >
              <option value="">All Cities</option>
              {uniqueCities.map((city) => (
                <option key={city} value={city}>{city}</option>
              ))}
            </select>
            <select
              value={filterCategory}
              onChange={(e) => setFilterCategory(e.target.value)}
              className="px-3 py-1.5 border rounded-md text-sm bg-white"
            >
              <option value="">All Categories</option>
              {MEMBER_CATEGORIES.map((cat) => (
                <option key={cat.value} value={cat.value}>{cat.label}</option>
              ))}
            </select>
            <select
              value={filterLeadership}
              onChange={(e) => setFilterLeadership(e.target.value)}
              className="px-3 py-1.5 border rounded-md text-sm bg-white"
            >
              <option value="">All Leadership</option>
              {LEADERSHIP_LEVELS.map((level) => (
                <option key={level.value} value={level.value}>{level.label}</option>
              ))}
            </select>
            <select
              value={filterJourney}
              onChange={(e) => setFilterJourney(e.target.value)}
              className="px-3 py-1.5 border rounded-md text-sm bg-white"
            >
              <option value="">All Journey Stages</option>
              {DISCIPLESHIP_JOURNEY_STAGES.map((stage) => (
                <option key={stage.value} value={stage.value}>{stage.label}</option>
              ))}
            </select>
            {memberIdsInCellGroups && (
              <select
                value={filterCellGroup}
                onChange={(e) => setFilterCellGroup(e.target.value)}
                className="px-3 py-1.5 border rounded-md text-sm bg-white"
              >
                <option value="">Quest Circle</option>
                <option value="no">No Quest Circle</option>
                <option value="yes">Has Quest Circle</option>
              </select>
            )}
            <select
              value={filterDiscipler}
              onChange={(e) => setFilterDiscipler(e.target.value)}
              className="px-3 py-1.5 border rounded-md text-sm bg-white"
            >
              <option value="">Discipler</option>
              <option value="no">No Discipler</option>
              <option value="yes">Has Discipler</option>
            </select>
            {hasFilters && (
              <button
                onClick={clearFilters}
                className="px-3 py-1.5 text-sm text-red-600 hover:text-red-800 hover:bg-red-50 rounded-md border border-red-200"
              >
                Clear Filters
              </button>
            )}
          </div>

          {/* Active Filter Tags */}
          {(filterSatellite || filterStage || filterStatus || filterCity || filterCategory || filterLeadership || filterJourney || filterCellGroup || filterDiscipler) && (
            <div className="flex flex-wrap gap-2 mb-4">
              {filterSatellite && (
                <FilterTag
                  label="Satellite"
                  value={satellites.find(s => s.id === filterSatellite)?.name?.replace('Quest ', '') || filterSatellite}
                  color="bg-red-50 text-red-700"
                  onRemove={() => setFilterSatellite('')}
                />
              )}
              {filterStage && (
                <FilterTag
                  label="Stage"
                  value={STAGE_LABELS[filterStage] || filterStage}
                  color="bg-amber-50 text-amber-700"
                  onRemove={() => setFilterStage('')}
                />
              )}
              {filterStatus && (
                <FilterTag
                  label="Status"
                  value={filterStatus}
                  color="bg-emerald-50 text-emerald-700"
                  onRemove={() => setFilterStatus('')}
                />
              )}
              {filterCity && (
                <FilterTag
                  label="City"
                  value={filterCity}
                  color="bg-blue-50 text-blue-700"
                  onRemove={() => setFilterCity('')}
                />
              )}
              {filterCategory && (
                <FilterTag
                  label="Category"
                  value={MEMBER_CATEGORIES.find(c => c.value === filterCategory)?.label || filterCategory}
                  color="bg-purple-50 text-purple-700"
                  onRemove={() => setFilterCategory('')}
                />
              )}
              {filterLeadership && (
                <FilterTag
                  label="Leadership"
                  value={LEADERSHIP_LEVELS.find(l => l.value === filterLeadership)?.label || filterLeadership}
                  color="bg-indigo-50 text-indigo-700"
                  onRemove={() => setFilterLeadership('')}
                />
              )}
              {filterJourney && (
                <FilterTag
                  label="Journey"
                  value={DISCIPLESHIP_JOURNEY_STAGES.find(s => s.value === filterJourney)?.label || filterJourney}
                  color="bg-teal-50 text-teal-700"
                  onRemove={() => setFilterJourney('')}
                />
              )}
              {filterCellGroup && (
                <FilterTag
                  label="Quest Circle"
                  value={filterCellGroup === 'no' ? 'No Quest Circle' : 'Has Quest Circle'}
                  color="bg-orange-50 text-orange-700"
                  onRemove={() => setFilterCellGroup('')}
                />
              )}
              {filterDiscipler && (
                <FilterTag
                  label="Discipler"
                  value={filterDiscipler === 'no' ? 'No Discipler' : 'Has Discipler'}
                  color="bg-pink-50 text-pink-700"
                  onRemove={() => setFilterDiscipler('')}
                />
              )}
            </div>
          )}

          {/* Content */}
          {isLoading ? (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {[...Array(6)].map((_, i) => <MemberCardSkeleton key={i} />)}
            </div>
          ) : filteredMembers.length === 0 ? (
            <div className="text-center py-12 text-gray-500">
              <p>{(hasFilters || searchQuery) ? 'No members match the filters' : 'No members found'}</p>
              {(hasFilters || searchQuery) && (
                <button
                  type="button"
                  onClick={() => { clearFilters(); setSearchQuery('') }}
                  className="mt-3 text-sm text-[#8B1538] hover:underline"
                >
                  Clear filters
                </button>
              )}
            </div>
          ) : viewMode === 'card' ? (
            /* ===== CARD VIEW ===== */
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {filteredMembers.map((member) => (
                <div key={member.id} className="group relative">
                  <MemberCard member={member} />
                  {/* Action menu overlay — always visible on touch, hover-reveal on desktop */}
                  <div className="absolute top-2 right-2 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
                    <MemberActionMenu
                      member={member}
                      onArchive={() => handleArchive(member)}
                      onRestore={() => handleRestore(member)}
                      onDelete={() => { setSelectedMember(member); setShowDeleteDialog(true) }}
                    />
                  </div>
                </div>
              ))}
            </div>
          ) : (
            /* ===== TABLE VIEW ===== */
            <div className="overflow-x-auto rounded-lg border">
              <Table>
                <TableHeader>
                  <TableRow className="bg-gray-50">
                    <TableHead className="font-semibold">Member</TableHead>
                    <TableHead className="font-semibold">Contact</TableHead>
                    <TableHead className="font-semibold">Satellite</TableHead>
                    <TableHead className="font-semibold">Stage</TableHead>
                    <TableHead className="font-semibold">Status</TableHead>
                    <TableHead className="font-semibold text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredMembers.map((member) => (
                    <TableRow key={member.id} className="hover:bg-gray-50">
                      <TableCell>
                        <div className="flex items-center gap-3">
                          <img
                            src={member.photo_url || getPlaceholderAvatar(member.name)}
                            alt={member.name}
                            className="w-10 h-10 rounded-full object-cover"
                          />
                          <div>
                            <div className="flex items-center gap-1.5">
                              <Link
                                to="/directory/members/$memberId"
                                params={{ memberId: member.id }}
                                className="font-medium text-gray-900 hover:text-[#8B1538] hover:underline"
                              >
                                {member.name}
                              </Link>
                              {member.member_category && (
                                <span className="px-1.5 py-0.5 rounded text-[10px] bg-purple-100 text-purple-700">
                                  {member.member_category}
                                </span>
                              )}
                              {member.leadership_level && member.leadership_level !== 'Member' && (
                                <span className="px-1.5 py-0.5 rounded text-[10px] bg-indigo-100 text-indigo-700">
                                  {member.leadership_level}
                                </span>
                              )}
                            </div>
                            <p className="text-xs text-gray-500">{member.city}</p>
                          </div>
                        </div>
                      </TableCell>
                      <TableCell>
                        <div className="text-sm">
                          {member.email && <p className="text-gray-600">{member.email}</p>}
                          {member.phone && <p className="text-gray-500 text-xs">{member.phone}</p>}
                          {!member.email && !member.phone && (
                            <span className="text-gray-400">No contact</span>
                          )}
                        </div>
                      </TableCell>
                      <TableCell>
                        <span className="px-2 py-1 rounded-full text-xs bg-red-100 text-red-800">
                          {getSatelliteName(member.satellite_id)}
                        </span>
                      </TableCell>
                      <TableCell>
                        <span
                          className={`px-2 py-1 rounded-full text-xs font-medium ${
                            member.discipleship_stage === 'Newbie'
                              ? 'bg-amber-100 text-amber-800'
                              : member.discipleship_stage === 'Growing'
                                ? 'bg-teal-100 text-teal-800'
                                : 'bg-slate-200 text-slate-800'
                          }`}
                        >
                          {STAGE_LABELS[member.discipleship_stage] || member.discipleship_stage}
                        </span>
                      </TableCell>
                      <TableCell>
                        <span
                          className={`px-2 py-1 rounded-full text-xs capitalize ${
                            member.membership_status === 'active'
                              ? 'bg-emerald-100 text-emerald-800'
                              : member.membership_status === 'inactive'
                                ? 'bg-gray-100 text-gray-600'
                                : member.membership_status === 'visitor'
                                  ? 'bg-yellow-100 text-yellow-800'
                                  : 'bg-blue-100 text-blue-800'
                          }`}
                        >
                          {member.membership_status}
                        </span>
                      </TableCell>
                      <TableCell className="text-right">
                        <MemberActionMenu
                          member={member}
                          onArchive={() => handleArchive(member)}
                          onRestore={() => handleRestore(member)}
                          onDelete={() => { setSelectedMember(member); setShowDeleteDialog(true) }}
                        />
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Delete Confirmation Dialog */}
      <Dialog open={showDeleteDialog} onOpenChange={setShowDeleteDialog}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="text-red-600">Delete Member Permanently</DialogTitle>
            <DialogDescription>
              Permanent deletion: <strong>{selectedMember?.name}</strong>. All associated data removed, no undo.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowDeleteDialog(false)}>
              Cancel
            </Button>
            <Button variant="destructive" onClick={handleDelete} disabled={isDeleting}>
              {isDeleting ? 'Deleting...' : 'Delete Permanently'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}

// ============================================
// FILTER TAG CHIP
// ============================================

function FilterTag({ label, value, color, onRemove }: { label: string; value: string; color: string; onRemove: () => void }) {
  return (
    <span className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-medium ${color}`}>
      {label}: {value}
      <button onClick={onRemove} className="hover:opacity-70 ml-0.5" aria-label="Remove filter">
        <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
        </svg>
      </button>
    </span>
  )
}

// ============================================
// MEMBER ACTION MENU (3-dot dropdown)
// ============================================

function MemberActionMenu({
  member,
  onArchive,
  onRestore,
  onDelete,
}: {
  member: Member
  onArchive: () => void
  onRestore: () => void
  onDelete: () => void
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="sm" aria-label="Member actions">
          <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M12 5v.01M12 12v.01M12 19v.01M12 6a1 1 0 110-2 1 1 0 010 2zm0 7a1 1 0 110-2 1 1 0 010 2zm0 7a1 1 0 110-2 1 1 0 010 2z"
            />
          </svg>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem asChild>
          <Link to="/directory/members/$memberId" params={{ memberId: member.id }}>
            View Profile
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <Link to="/admin/members/$memberId/edit" params={{ memberId: member.id }}>
            Edit
          </Link>
        </DropdownMenuItem>
        {member.is_archived ? (
          <DropdownMenuItem onClick={onRestore}>Restore</DropdownMenuItem>
        ) : (
          <DropdownMenuItem onClick={onArchive}>Archive</DropdownMenuItem>
        )}
        <DropdownMenuItem className="text-red-600" onClick={onDelete}>
          Delete Permanently
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

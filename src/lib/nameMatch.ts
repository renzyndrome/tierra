// Name / phone normalization helpers for service-attendance matching.
// Kept dependency-free and pure so the matching logic is unit-testable in
// isolation from Supabase.

/**
 * Normalize a person's name for exact-match comparison:
 * strip diacritics, lowercase, replace punctuation with spaces, collapse
 * whitespace. "Jose  Cruz-Reyes!" -> "jose cruz reyes".
 */
export function normalizeName(input: string | null | undefined): string {
  if (!input) return ''
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, "") // strip combining diacritics
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ') // punctuation -> space
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * Normalize a Philippine phone number to a comparable digit string.
 * Drops non-digits and maps local mobile format to the country-code form:
 * "0917 123 4567" and "+63 917 123 4567" both -> "639171234567".
 * Returns null when there are no usable digits.
 */
export function normalizePhone(input: string | null | undefined): string | null {
  if (!input) return null
  const digits = input.replace(/\D/g, '')
  if (!digits) return null
  if (digits.startsWith('0')) return '63' + digits.slice(1)
  return digits
}

export interface NamedRecord {
  id: string
  name: string
}

export interface DirectoryMember extends NamedRecord {
  phone: string | null
}

/**
 * Find members whose normalized name exactly equals the normalized query.
 * Returns all exact matches (caller decides what to do when there is more
 * than one — an ambiguous match should not auto-link).
 */
export function findExactNameMatches<T extends NamedRecord>(
  query: string,
  members: readonly T[],
): T[] {
  const target = normalizeName(query)
  if (!target) return []
  return members.filter((m) => normalizeName(m.name) === target)
}

// Confidence at/above which a fuzzy name match is trusted enough to auto-link
// without human review. Below this, the check-in goes to the review queue.
export const AUTO_MATCH_CONFIDENCE = 0.9

/**
 * Confidence (0..1) that a typed name refers to a given member's name, using a
 * token-set comparison (order- and duplicate-insensitive). Designed so that
 * middle-name usage scores high — a Filipino naming pattern:
 *   "Dominic Villacrusis" vs "Adrian Dominic Villacrusis" -> 0.9
 * Scoring:
 *   1.00  identical normalized strings
 *   0.97  same set of tokens (order/dupes aside)
 *   0.90  one name's tokens are a subset of the other, with >= 2 shared tokens
 *         (a confident partial — e.g. dropped/added first or middle name)
 *   else  Dice coefficient over the token sets (2*shared / (a + b))
 * A single shared token (e.g. just a first name) never reaches 0.90, so it
 * won't auto-link.
 */
export function nameMatchConfidence(typed: string | null | undefined, candidate: string | null | undefined): number {
  const a = normalizeName(typed)
  const b = normalizeName(candidate)
  if (!a || !b) return 0
  if (a === b) return 1

  const setA = new Set(a.split(' '))
  const setB = new Set(b.split(' '))
  let shared = 0
  for (const t of setA) if (setB.has(t)) shared++

  if (shared === setA.size && shared === setB.size) return 0.97
  if (shared >= 2 && (shared === setA.size || shared === setB.size)) return 0.9
  return (2 * shared) / (setA.size + setB.size)
}

/**
 * Staff directory search (manual check-in). Every typed token must appear in
 * the member's normalized name, in any order, so "cruz juan" finds
 * "Juan Dela Cruz" and "pena" finds "Peña". Ranked: exact name, then names
 * starting with the query, then the rest; alphabetical within each rank.
 */
export function searchDirectoryByName<T extends NamedRecord>(
  query: string,
  members: readonly T[],
  limit: number = 15,
): T[] {
  const q = normalizeName(query)
  if (!q) return []
  const tokens = q.split(' ')
  const rank = (name: string) => (name === q ? 0 : name.startsWith(q) ? 1 : 2)
  return members
    .map((m) => ({ m, name: normalizeName(m.name) }))
    .filter(({ name }) => tokens.every((t) => name.includes(t)))
    .sort((a, b) => rank(a.name) - rank(b.name) || a.name.localeCompare(b.name))
    .slice(0, limit)
    .map(({ m }) => m)
}

/**
 * Directory members whose name confidently matches `name` (the same bar as
 * auto-linking: exact, same tokens, or a middle-name subset). Used to warn
 * before registering a walk-in who may already be in the directory. Best
 * match first, then alphabetical.
 */
export function findSimilarMembers<T extends NamedRecord>(
  name: string,
  members: readonly T[],
  limit: number = 5,
  threshold: number = AUTO_MATCH_CONFIDENCE,
): T[] {
  return members
    .map((m) => ({ m, score: nameMatchConfidence(name, m.name) }))
    .filter(({ score }) => score >= threshold)
    .sort((a, b) => b.score - a.score || a.m.name.localeCompare(b.m.name))
    .slice(0, limit)
    .map(({ m }) => m)
}

/**
 * Normalize an email for comparison: trimmed and lowercased. Null when empty or
 * not shaped like an address.
 */
export function normalizeEmail(input: string | null | undefined): string | null {
  const email = (input ?? '').trim().toLowerCase()
  if (!email || !/^[^\s@]+@[^\s@]+$/.test(email)) return null
  return email
}

/**
 * Directory members whose email on file equals `email` (case-insensitive).
 * A suggestion signal only: families often share one address, so an email
 * match never auto-links a check-in by itself.
 */
export function findEmailMatches<T extends NamedRecord & { email?: string | null }>(
  email: string | null | undefined,
  members: readonly T[],
): T[] {
  const target = normalizeEmail(email)
  if (!target) return []
  return members.filter((m) => normalizeEmail(m.email) === target)
}

/**
 * Directory members sharing the typed name's surname (its last token, 3+
 * letters). Catches nickname and initials check-ins that trigram similarity
 * misses, e.g. "JC Lagdameo" -> "Joshua Lagdameo". Members whose first name
 * starts with the typed first letter rank first, then by token confidence.
 */
export function findSurnameCandidates<T extends NamedRecord>(
  typed: string,
  members: readonly T[],
  limit: number = 5,
): T[] {
  const tokens = normalizeName(typed).split(' ').filter(Boolean)
  const surname = tokens[tokens.length - 1] ?? ''
  if (tokens.length < 2 || surname.length < 3) return []
  const initial = tokens[0][0]
  return members
    .map((m) => ({ m, parts: normalizeName(m.name).split(' ') }))
    .filter(({ parts }) => parts.includes(surname))
    .map(({ m, parts }) => ({
      m,
      sameInitial: parts[0]?.[0] === initial ? 0 : 1,
      score: nameMatchConfidence(typed, m.name),
    }))
    .sort((a, b) => a.sameInitial - b.sameInitial || b.score - a.score || a.m.name.localeCompare(b.m.name))
    .slice(0, limit)
    .map(({ m }) => m)
}

/**
 * Split a typed name into leading initials and the remaining name tokens.
 * Initials are a first token of 2 letters ("JC"), 3 letters without vowels
 * ("MJC"), or 2-3 single letters ("J.C." normalizes to "j c"). Anything else
 * has no initials.
 */
export function splitInitials(typed: string): { initials: string; rest: string[] } | null {
  const tokens = normalizeName(typed).split(' ').filter(Boolean)
  const first = tokens[0] ?? ''
  if (/^[a-z]{2}$/.test(first) || /^[b-df-hj-np-tv-z]{3}$/.test(first)) {
    return { initials: first, rest: tokens.slice(1) }
  }
  let n = 0
  while (n < tokens.length && n < 3 && /^[a-z]$/.test(tokens[n])) n++
  if (n >= 2) return { initials: tokens.slice(0, n).join(''), rest: tokens.slice(n) }
  return null
}

/**
 * Directory members whose leading name parts start with the typed initials,
 * and whose name contains every other typed token: "JC" and "J.C. Cruz" find
 * "Juan Carlos Cruz"; "SJ Romero" finds "Sarah Jane Romero". Alphabetical.
 */
export function findInitialsMatches<T extends NamedRecord>(
  typed: string,
  members: readonly T[],
  limit: number = 8,
): T[] {
  const split = splitInitials(typed)
  if (!split) return []
  const letters = [...split.initials]
  return members
    .map((m) => ({ m, parts: normalizeName(m.name).split(' ') }))
    .filter(
      ({ parts }) =>
        parts.length >= letters.length + (split.rest.length > 0 ? 1 : 0) &&
        letters.every((l, i) => parts[i]?.[0] === l) &&
        split.rest.every((t) => parts.slice(letters.length).includes(t)),
    )
    .sort((a, b) => a.m.name.localeCompare(b.m.name))
    .slice(0, limit)
    .map(({ m }) => m)
}

/**
 * Directory members whose phone equals the typed number (7+ digits, local or
 * +63 form). Null-safe; no partial matches.
 */
export function findPhoneMatches<T extends NamedRecord & { phone?: string | null }>(
  typed: string,
  members: readonly T[],
): T[] {
  const target = normalizePhone(typed)
  if (!target || target.length < 7 || /[a-z]/i.test(typed)) return []
  return members.filter((m) => normalizePhone(m.phone) === target)
}

/**
 * Resolve a typed name/phone to a single directory member for auto-linking.
 * Resolution order:
 *   1. Confident name match (exact or high-confidence subset) — auto-link only
 *      when exactly ONE member clears AUTO_MATCH_CONFIDENCE. Ties (e.g. two
 *      family members sharing a name) stay ambiguous and go to review.
 *   2. Phone — only breaks a name tie: auto-link when exactly one of the tied
 *      members has that normalized number. A phone alone never links.
 * Anything else returns null: the caller records the check-in as pending for
 * admin review rather than guessing.
 */
export function resolveMemberMatch<T extends DirectoryMember>(
  rawName: string,
  rawPhone: string | null | undefined,
  directory: readonly T[],
  autoThreshold: number = AUTO_MATCH_CONFIDENCE,
): T | null {
  // Members confident enough to auto-link (deduped by id).
  const byId = new Map<string, T>()
  for (const m of directory) {
    if (nameMatchConfidence(rawName, m.name) >= autoThreshold) byId.set(m.id, m)
  }
  if (byId.size === 1) return [...byId.values()][0]

  // Phone only breaks a tie between members whose name already matched.
  const phone = normalizePhone(rawPhone)
  if (phone) {
    const byPhone = [...byId.values()].filter((m) => normalizePhone(m.phone) === phone)
    if (byPhone.length === 1) return byPhone[0]
  }

  return null
}

// Unit tests for the service-attendance name/phone matching engine.

import { describe, it, expect } from 'vitest'
import {
  normalizeName,
  normalizePhone,
  findExactNameMatches,
  resolveMemberMatch,
  nameMatchConfidence,
  searchDirectoryByName,
  findSimilarMembers,
  normalizeEmail,
  findEmailMatches,
  findSurnameCandidates,
  splitInitials,
  findInitialsMatches,
  findPhoneMatches,
  AUTO_MATCH_CONFIDENCE,
  type DirectoryMember,
} from '../../lib/nameMatch'

describe('normalizeName', () => {
  it('lowercases and trims', () => {
    expect(normalizeName('  John Cruz  ')).toBe('john cruz')
  })

  it('collapses internal whitespace', () => {
    expect(normalizeName('John   Cruz')).toBe('john cruz')
  })

  it('strips diacritics', () => {
    expect(normalizeName('José Peña')).toBe('jose pena')
  })

  it('replaces punctuation with spaces', () => {
    expect(normalizeName('Cruz-Reyes, Jr.')).toBe('cruz reyes jr')
  })

  it('returns empty string for null/undefined/blank', () => {
    expect(normalizeName(null)).toBe('')
    expect(normalizeName(undefined)).toBe('')
    expect(normalizeName('   ')).toBe('')
  })
})

describe('normalizePhone', () => {
  it('strips non-digits', () => {
    expect(normalizePhone('0917 123 4567')).toBe('639171234567')
  })

  it('maps leading 0 to country code 63', () => {
    expect(normalizePhone('09171234567')).toBe('639171234567')
  })

  it('keeps an already country-coded number', () => {
    expect(normalizePhone('+63 917 123 4567')).toBe('639171234567')
  })

  it('returns null when there are no digits', () => {
    expect(normalizePhone('n/a')).toBeNull()
    expect(normalizePhone('')).toBeNull()
    expect(normalizePhone(null)).toBeNull()
  })
})

describe('findExactNameMatches', () => {
  const dir = [
    { id: '1', name: 'John Cruz' },
    { id: '2', name: 'john  cruz' },
    { id: '3', name: 'Jane Cruz' },
  ]

  it('matches case- and whitespace-insensitively', () => {
    const matches = findExactNameMatches('JOHN CRUZ', dir)
    expect(matches.map((m) => m.id).sort()).toEqual(['1', '2'])
  })

  it('returns empty for blank query', () => {
    expect(findExactNameMatches('', dir)).toEqual([])
  })

  it('returns empty when nothing matches', () => {
    expect(findExactNameMatches('Nobody Here', dir)).toEqual([])
  })
})

describe('resolveMemberMatch', () => {
  const directory: DirectoryMember[] = [
    { id: 'a', name: 'John Cruz', phone: '09171234567' },
    { id: 'b', name: 'Jane Dela Cruz', phone: '09990001111' },
    { id: 'c', name: 'John Cruz', phone: '09225556666' }, // duplicate name
  ]

  it('auto-links on a unique exact name match', () => {
    const only = [{ id: 'a', name: 'John Cruz', phone: null }]
    expect(resolveMemberMatch('john cruz', null, only)?.id).toBe('a')
  })

  it('does NOT auto-link an ambiguous name (falls through to null)', () => {
    // Two "John Cruz" entries with different phones and no phone provided.
    expect(resolveMemberMatch('John Cruz', null, directory)).toBeNull()
  })

  it('disambiguates an ambiguous name via a unique phone match', () => {
    const match = resolveMemberMatch('John Cruz', '0922 555 6666', directory)
    expect(match?.id).toBe('c')
  })

  it('does NOT match on phone when the name does not match', () => {
    expect(resolveMemberMatch('Totally Different', '0999 000 1111', directory)).toBeNull()
  })

  it('does NOT let a phone outside the name matches break a name tie', () => {
    expect(resolveMemberMatch('John Cruz', '0999 000 1111', directory)).toBeNull()
  })

  it('returns null when neither name nor phone resolve', () => {
    expect(resolveMemberMatch('Ghost Person', '0000', directory)).toBeNull()
  })

  it('strips diacritics/punctuation before matching', () => {
    const only = [{ id: 'x', name: 'José Peña', phone: null }]
    expect(resolveMemberMatch('Jose Pena', null, only)?.id).toBe('x')
  })
})

describe('nameMatchConfidence', () => {
  it('scores identical normalized names 1.0', () => {
    expect(nameMatchConfidence('John Cruz', 'john  cruz')).toBe(1)
  })

  it('scores same token set (different order) high', () => {
    expect(nameMatchConfidence('Cruz John', 'John Cruz')).toBeGreaterThanOrEqual(0.9)
  })

  it('scores a middle-name subset (>=2 shared tokens) at the auto-match bar', () => {
    // Typed dropped the first name; both typed tokens appear in the member name.
    expect(nameMatchConfidence('Dominic Villacrusis', 'Adrian Dominic Villacrusis')).toBeGreaterThanOrEqual(
      AUTO_MATCH_CONFIDENCE,
    )
  })

  it('does NOT reach the auto-match bar on a single shared token', () => {
    expect(nameMatchConfidence('Dominic', 'Adrian Dominic Villacrusis')).toBeLessThan(AUTO_MATCH_CONFIDENCE)
  })

  it('scores unrelated names low', () => {
    expect(nameMatchConfidence('Juan Cruz', 'Pedro Santos')).toBeLessThan(0.3)
  })
})

describe('resolveMemberMatch — confident subset (middle-name) auto-match', () => {
  it('auto-links a confident subset when exactly one member matches', () => {
    const dir: DirectoryMember[] = [
      { id: 'g', name: 'Adrian Dominic Villacrusis', phone: '+639170000001' },
      { id: 'e', name: 'Dominic Maglanoc', phone: null },
    ]
    // "Dominic Villacrusis" is a confident subset of only "Adrian Dominic Villacrusis".
    expect(resolveMemberMatch('Dominic Villacrusis', null, dir)?.id).toBe('g')
  })

  it('does NOT auto-link when two members (e.g. family) both match — goes to review', () => {
    const dir: DirectoryMember[] = [
      { id: 'g', name: 'Adrian Dominic Villacrusis', phone: null },
      { id: 'm', name: 'Maria Dominic Villacrusis', phone: null },
    ]
    expect(resolveMemberMatch('Dominic Villacrusis', null, dir)).toBeNull()
  })

  it('does NOT auto-link on just a first name', () => {
    const dir: DirectoryMember[] = [
      { id: 'g', name: 'Adrian Dominic Villacrusis', phone: null },
      { id: 'e', name: 'Dominic Maglanoc', phone: null },
    ]
    expect(resolveMemberMatch('Dominic', null, dir)).toBeNull()
  })

  it('breaks an ambiguous subset tie with a unique phone', () => {
    const dir: DirectoryMember[] = [
      { id: 'g', name: 'Adrian Dominic Villacrusis', phone: '09170000001' },
      { id: 'm', name: 'Maria Dominic Villacrusis', phone: '09990001111' },
    ]
    expect(resolveMemberMatch('Dominic Villacrusis', '0917 000 0001', dir)?.id).toBe('g')
  })
})

describe('searchDirectoryByName (staff manual check-in search)', () => {
  const dir = [
    { id: '1', name: 'Juan Dela Cruz' },
    { id: '2', name: 'Maria Peña' },
    { id: '3', name: 'Juan' },
    { id: '4', name: 'Anna Juanico' },
    { id: '5', name: 'Pedro Santos' },
  ]

  it('returns nothing for a blank query', () => {
    expect(searchDirectoryByName('   ', dir)).toEqual([])
  })

  it('matches every typed token in any order', () => {
    expect(searchDirectoryByName('cruz juan', dir).map((m) => m.id)).toEqual(['1'])
  })

  it('ignores accents and case', () => {
    expect(searchDirectoryByName('PENA', dir).map((m) => m.id)).toEqual(['2'])
  })

  it('ranks exact, then prefix, then substring matches', () => {
    expect(searchDirectoryByName('juan', dir).map((m) => m.id)).toEqual(['3', '1', '4'])
  })

  it('respects the limit', () => {
    expect(searchDirectoryByName('a', dir, 2)).toHaveLength(2)
  })

  it('returns no match when a token is missing', () => {
    expect(searchDirectoryByName('juan santos', dir)).toEqual([])
  })
})

describe('findSimilarMembers (walk-in duplicate check)', () => {
  const dir = [
    { id: 'g', name: 'Adrian Dominic Villacrusis' },
    { id: 'm', name: 'Maria Dominic Villacrusis' },
    { id: 'e', name: 'Dominic Maglanoc' },
    { id: 'p', name: 'Pedro Santos' },
  ]

  it('finds an exact name, ignoring case and accents', () => {
    expect(findSimilarMembers('pedro SANTOS', dir).map((m) => m.id)).toEqual(['p'])
  })

  it('finds middle-name variants (confident subset matches)', () => {
    expect(findSimilarMembers('Dominic Villacrusis', dir).map((m) => m.id)).toEqual(['g', 'm'])
  })

  it('ignores a single shared first name', () => {
    expect(findSimilarMembers('Dominic', dir)).toEqual([])
  })

  it('returns nothing for a new name', () => {
    expect(findSimilarMembers('Lola Remedios Cruz', dir)).toEqual([])
  })

  it('respects the limit', () => {
    expect(findSimilarMembers('Dominic Villacrusis', dir, 1)).toHaveLength(1)
  })
})

describe('normalizeEmail', () => {
  it('trims and lowercases an address', () => {
    expect(normalizeEmail('  Joshua.L@Example.COM ')).toBe('joshua.l@example.com')
  })

  it('returns null for empty or non-address input', () => {
    expect(normalizeEmail('')).toBeNull()
    expect(normalizeEmail('   ')).toBeNull()
    expect(normalizeEmail(null)).toBeNull()
    expect(normalizeEmail('not an email')).toBeNull()
    expect(normalizeEmail('two@@signs')).toBeNull()
  })
})

describe('findEmailMatches (check-in email suggestion)', () => {
  const members = [
    { id: '1', name: 'Joshua Lagdameo', email: 'Joshua@Example.com' },
    { id: '2', name: 'Maria Lagdameo', email: null },
    { id: '3', name: 'Ramon Cruz', email: 'family@example.com' },
    { id: '4', name: 'Liza Cruz', email: 'FAMILY@example.com ' },
  ]

  it('matches case- and whitespace-insensitively', () => {
    expect(findEmailMatches(' joshua@example.COM', members).map((m) => m.id)).toEqual(['1'])
  })

  it('returns every owner of a shared family address', () => {
    expect(findEmailMatches('family@example.com', members).map((m) => m.id)).toEqual(['3', '4'])
  })

  it('returns nothing for a missing or invalid email', () => {
    expect(findEmailMatches(null, members)).toEqual([])
    expect(findEmailMatches('nope', members)).toEqual([])
    expect(findEmailMatches('other@example.com', members)).toEqual([])
  })
})

describe('findSurnameCandidates (nickname and initials check-ins)', () => {
  const members = [
    { id: '1', name: 'Maria Lagdameo' },
    { id: '2', name: 'Joshua Lagdameo' },
    { id: '3', name: 'Jose Castro' },
    { id: '4', name: 'Juan Carlos Lagdameo' },
  ]

  it('finds members sharing the surname, same first initial first', () => {
    const ids = findSurnameCandidates('JC Lagdameo', members).map((m) => m.id)
    expect(ids).toHaveLength(3)
    expect(ids.slice(0, 2).sort()).toEqual(['2', '4'])
    expect(ids[2]).toBe('1')
  })

  it('needs a first name and a surname of 3+ letters', () => {
    expect(findSurnameCandidates('Lagdameo', members)).toEqual([])
    expect(findSurnameCandidates('Jo Li', [{ id: '9', name: 'Ana Li' }])).toEqual([])
  })

  it('respects the limit', () => {
    expect(findSurnameCandidates('JC Lagdameo', members, 1)).toHaveLength(1)
  })
})

describe('splitInitials', () => {
  it('reads a 2-letter first token as initials', () => {
    expect(splitInitials('JC')).toEqual({ initials: 'jc', rest: [] })
    expect(splitInitials('SJ Romero')).toEqual({ initials: 'sj', rest: ['romero'] })
  })

  it('reads dotted single letters and 3 consonants', () => {
    expect(splitInitials('J.C. Cruz')).toEqual({ initials: 'jc', rest: ['cruz'] })
    expect(splitInitials('MJC')).toEqual({ initials: 'mjc', rest: [] })
  })

  it('ignores ordinary first names', () => {
    expect(splitInitials('Joshua Lagdameo')).toBeNull()
    expect(splitInitials('Jan Reyes')).toBeNull()
    expect(splitInitials('J')).toBeNull()
  })
})

describe('findInitialsMatches (staff search suggestions)', () => {
  const members = [
    { id: '1', name: 'Juan Carlos Cruz' },
    { id: '2', name: 'John Cruz' },
    { id: '3', name: 'Joshua Lagdameo' },
    { id: '4', name: 'Sarah Jane Romero' },
    { id: '5', name: 'Jose Carlo Reyes' },
  ]

  it('finds members whose leading names start with the initials', () => {
    expect(findInitialsMatches('JC', members).map((m) => m.id)).toEqual(['2', '5', '1'])
  })

  it('also requires the other typed tokens in the name', () => {
    expect(findInitialsMatches('JC Cruz', members).map((m) => m.id)).toEqual(['1'])
    expect(findInitialsMatches('SJ Romero', members).map((m) => m.id)).toEqual(['4'])
  })

  it('returns nothing without initials', () => {
    expect(findInitialsMatches('Joshua', members)).toEqual([])
  })
})

describe('findPhoneMatches', () => {
  const members = [
    { id: '1', name: 'A', phone: '+63 917 123 4567' },
    { id: '2', name: 'B', phone: null },
  ]

  it('matches local and +63 forms of the same number', () => {
    expect(findPhoneMatches('09171234567', members).map((m) => m.id)).toEqual(['1'])
  })

  it('ignores short numbers and names', () => {
    expect(findPhoneMatches('0917', members)).toEqual([])
    expect(findPhoneMatches('JC 0917 123 4567', members)).toEqual([])
  })
})

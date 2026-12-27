// The random key a phone keeps so the next check-in needs no typing. The server
// stores only its SHA-256 hash.

const STORAGE_KEY = 'ql-device-key'

/** 32 random bytes as unpadded base64url. */
export const DEVICE_KEY_PATTERN = /^[A-Za-z0-9_-]{43}$/

type KeyStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

// Used when storage is blocked (private browsing): the key lasts one page load.
let memoryKey: string | null = null

function defaultStorage(): KeyStorage | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage
  } catch {
    return null
  }
}

function generateDeviceKey(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32))
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '')
}

export function getDeviceKey(storage: KeyStorage | null = defaultStorage()): string {
  try {
    const stored = storage?.getItem(STORAGE_KEY)
    if (stored && DEVICE_KEY_PATTERN.test(stored)) return stored
  } catch {
    // Unreadable storage: fall through to the in-memory key.
  }
  memoryKey ??= generateDeviceKey()
  try {
    storage?.setItem(STORAGE_KEY, memoryKey)
  } catch {
    // Unwritable storage: the in-memory key still serves this page.
  }
  return memoryKey
}

export function forgetDeviceKey(storage: KeyStorage | null = defaultStorage()): void {
  memoryKey = null
  try {
    storage?.removeItem(STORAGE_KEY)
  } catch {
    // Nothing stored to remove.
  }
}

export async function hashDeviceKey(key: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key))
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

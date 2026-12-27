import { describe, it, expect } from 'vitest'
import { DEVICE_KEY_PATTERN, forgetDeviceKey, getDeviceKey, hashDeviceKey } from '../../lib/deviceKey'

const memoryStorage = () => {
  const map = new Map<string, string>()
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
    removeItem: (k: string) => void map.delete(k),
  }
}

describe('device key', () => {
  it('makes a 256-bit base64url key once and keeps it', () => {
    const storage = memoryStorage()
    const key = getDeviceKey(storage)
    expect(key).toMatch(DEVICE_KEY_PATTERN)
    expect(getDeviceKey(storage)).toBe(key)
  })

  it('makes a new key after forgetting', () => {
    const storage = memoryStorage()
    const key = getDeviceKey(storage)
    forgetDeviceKey(storage)
    expect(getDeviceKey(storage)).not.toBe(key)
  })

  it('works when storage throws', () => {
    const broken = {
      getItem: () => {
        throw new Error('blocked')
      },
      setItem: () => {
        throw new Error('blocked')
      },
      removeItem: () => {
        throw new Error('blocked')
      },
    }
    const key = getDeviceKey(broken)
    expect(key).toMatch(DEVICE_KEY_PATTERN)
    expect(getDeviceKey(broken)).toBe(key)
    expect(() => forgetDeviceKey(broken)).not.toThrow()
  })

  it('hashes to SHA-256 hex', async () => {
    await expect(hashDeviceKey('abc')).resolves.toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    )
  })
})

import { describe, expect, it } from 'vitest'
import { isSignedUrl, photoChange, storagePathFromPhotoValue } from '../../lib/inventoryPhoto'

const SIGNED = 'https://x.supabase.co/storage/v1/object/sign/media/inventory-photos/a-1.jpg?token=abc'
const PUBLIC = 'https://x.supabase.co/storage/v1/object/public/media/inventory-photos/a-1.jpg'

describe('isSignedUrl', () => {
  it('matches an http URL with a token query', () => {
    expect(isSignedUrl(SIGNED)).toBe(true)
  })
  it('does not match a storage path, a public URL or empty values', () => {
    expect(isSignedUrl('inventory-photos/a-1.jpg')).toBe(false)
    expect(isSignedUrl(PUBLIC)).toBe(false)
    expect(isSignedUrl(null)).toBe(false)
    expect(isSignedUrl(undefined)).toBe(false)
  })
})

describe('storagePathFromPhotoValue', () => {
  it('keeps a stored path', () => {
    expect(storagePathFromPhotoValue('inventory-photos/a-1.jpg')).toBe('inventory-photos/a-1.jpg')
  })
  it('reads the path from a public or a signed URL', () => {
    expect(storagePathFromPhotoValue(PUBLIC)).toBe('inventory-photos/a-1.jpg')
    expect(storagePathFromPhotoValue(SIGNED)).toBe('inventory-photos/a-1.jpg')
  })
  it('returns null for another URL', () => {
    expect(storagePathFromPhotoValue('https://example.com/a.jpg')).toBeNull()
  })
})

describe('photoChange', () => {
  it('sends nothing when the photo is unchanged', () => {
    expect(photoChange({ uploadedPath: null, removed: false })).toEqual({})
  })
  it('sends the new path after an upload, also after a removal', () => {
    expect(photoChange({ uploadedPath: 'p/new.jpg', removed: false })).toEqual({ photo_url: 'p/new.jpg' })
    expect(photoChange({ uploadedPath: 'p/new.jpg', removed: true })).toEqual({ photo_url: 'p/new.jpg' })
  })
  it('clears the photo when removed', () => {
    expect(photoChange({ uploadedPath: null, removed: true })).toEqual({ photo_url: null })
  })
})

// Inventory photos live in a private bucket. The database keeps the storage
// path; reads hand the browser a signed URL that expires after one hour, so a
// signed URL must never be written back as the path.

/** True for a temporary signed URL (http with a token query). */
export function isSignedUrl(value: string | null | undefined): boolean {
  return !!value && /^https?:\/\/[^?]+\?(.*&)?token=/i.test(value)
}

/**
 * Storage path behind a stored photo value: the path itself, or the part after
 * the bucket in a public or signed URL. null for any other URL.
 */
export function storagePathFromPhotoValue(value: string): string | null {
  if (!value.startsWith('http')) return value
  const match = value.match(/\/storage\/v1\/object\/(?:public|sign)\/media\/([^?]+)/)
  return match ? match[1] : null
}

/** The photo field of an item save. Empty when the photo is unchanged. */
export function photoChange({ uploadedPath, removed }: { uploadedPath: string | null; removed: boolean }): {
  photo_url?: string | null
} {
  if (uploadedPath) return { photo_url: uploadedPath }
  return removed ? { photo_url: null } : {}
}

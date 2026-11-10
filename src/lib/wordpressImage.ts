const WORDPRESS_HOST = 'thefastestsectorcom.wpcomstaging.com'
const UPLOAD_PREFIX = '/wp-content/uploads/'

/** Pathname of a WordPress upload, or null when the URL is not one of ours. */
export function wordpressUploadPath(src: string): string | null {
  const trimmed = src.trim()
  if (!trimmed || trimmed.includes('\\') || trimmed.includes('\0')) return null
  let pathname = ''
  if (trimmed.startsWith('/')) {
    pathname = trimmed.split('?')[0].split('#')[0]
  } else {
    try {
      const url = new URL(trimmed)
      if (url.hostname.toLowerCase() !== WORDPRESS_HOST) return null
      pathname = url.pathname
    } catch {
      return null
    }
  }
  if (!pathname.startsWith(UPLOAD_PREFIX)) return null
  const parts = pathname.split('/')
  if (parts.some((part, index) => part === '..' || part === '.' || (part === '' && index !== 0))) return null
  return pathname
}

/** Same-origin URL that serves a smaller cached copy. Other images are unchanged. */
export function wordpressDisplayUrl(src: string): string {
  const path = wordpressUploadPath(src)
  if (!path) return src
  return `/img?src=${encodeURIComponent(path)}`
}

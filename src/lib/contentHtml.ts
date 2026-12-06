import { wordpressDisplayUrl } from './wordpressImage'

/** One visible H1 per page, and every content image has alt text plus a reserved size. */
export function prepareContentHtml(html: string, alt: string): string {
  const safeAlt = alt.replace(/"/g, '&quot;').replace(/</g, '')
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<(\/?)h1\b/gi, '<$1h2')
    .replace(/<img\b([^>]*?)>/gi, (_match, attrs: string) => {
      let next = attrs.replace(/\ssrc\s*=\s*(['"])([^'"]+)\1/i, (_src, quote: string, value: string) => {
        return ` src=${quote}${wordpressDisplayUrl(value)}${quote}`
      })
      if (!/\salt\s*=\s*(['"])[^'"]+\1/i.test(next)) {
        next = next.replace(/\salt\s*=\s*(['"])[^'"]*\1/i, '')
        next += ` alt="${safeAlt}"`
      }
      if (!/\swidth\s*=/i.test(next)) next += ' width="1200"'
      if (!/\sheight\s*=/i.test(next)) next += ' height="675"'
      if (!/\sloading\s*=/i.test(next)) next += ' loading="lazy"'
      if (!/\sdecoding\s*=/i.test(next)) next += ' decoding="async"'
      return `<img${next}>`
    })
}

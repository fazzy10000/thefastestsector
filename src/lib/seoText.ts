const SITE_NAME = 'The Fastest Sector'
const TITLE_LIMIT = 60
const DESC_MIN = 120
const DESC_MAX = 160
const DESC_PADS = [
  ' Motorsport news from The Fastest Sector.',
  ' Formula 1, Formula E, IndyCar, F1 Academy and feeder series coverage.',
  ' Race reports, standings and analysis.',
]

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  hellip: '…',
  mdash: '—',
  ndash: '–',
  rsquo: '\u2019',
  lsquo: '\u2018',
  rdquo: '\u201d',
  ldquo: '\u201c',
}

function entityChar(code: number): string {
  if (!Number.isFinite(code) || code <= 0 || code > 0x10ffff) return ''
  if (code < 32 && code !== 9 && code !== 10 && code !== 13) return ''
  return String.fromCodePoint(code)
}

/** Turn stored WordPress entities into characters before a description is measured. */
export function decodeHtmlEntities(value: string): string {
  let current = value
  for (let pass = 0; pass < 2; pass += 1) {
    const next = current
      .replace(/&#(\d+);/g, (_, digits: string) => entityChar(Number(digits)))
      .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => entityChar(parseInt(hex, 16)))
      .replace(/&([a-z]+);/gi, (all, name: string) => NAMED_ENTITIES[name.toLowerCase()] ?? all)
    if (next === current) break
    current = next
  }
  return current
}

export function documentTitle(title?: string): string {
  const cleaned = (title || '')
    .replace(new RegExp(`\\s*[|—–-]\\s*${SITE_NAME}\\s*$`, 'i'), '')
    .replace(/\s+/g, ' ')
    .trim()
  if (!cleaned || cleaned.toLowerCase() === SITE_NAME.toLowerCase()) return SITE_NAME
  const withBrand = `${cleaned} — ${SITE_NAME}`
  if (withBrand.length <= TITLE_LIMIT) return withBrand
  if (cleaned.length <= TITLE_LIMIT) return cleaned
  const cut = cleaned.slice(0, TITLE_LIMIT - 1)
  const space = cut.lastIndexOf(' ')
  const base = (space > 30 ? cut.slice(0, space) : cut).trimEnd()
  return `${base}…`
}

export function metaDescription(text?: string, fallback?: string): string {
  let value = decodeHtmlEntities(text || fallback || 'Home of quick, quirky and reliable motorsport content. Created by women, for everyone.')
    .replace(/\s+/g, ' ')
    .trim()
  if (value.length > DESC_MAX) {
    const cut = value.slice(0, DESC_MAX - 1)
    const space = cut.lastIndexOf(' ')
    value = `${(space > 80 ? cut.slice(0, space) : cut).trimEnd()}…`
  }
  for (const pad of DESC_PADS) {
    if (value.length >= DESC_MIN) break
    if (value.includes(pad.trim())) continue
    if (value.length + pad.length <= DESC_MAX) value += pad
  }
  return value
}

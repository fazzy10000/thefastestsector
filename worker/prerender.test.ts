import { describe, expect, it } from 'vitest'
import type { Env } from './env'
import { applyPrerender, buildDocument, sanitizeArticleHtml, type PrerenderDoc } from './prerender'

const SHELL = `<!doctype html><html><head>
<title>Old title</title>
<meta name="description" content="Old description" />
<meta property="og:title" content="Old" />
<meta property="og:description" content="Old" />
<meta property="og:type" content="website" />
</head><body><div id="root"></div></body></html>`

const doc: PrerenderDoc = {
  documentTitle: 'Monaco ePrix — The Fastest Sector',
  heading: 'Monaco ePrix',
  description: 'What happened in Monaco.',
  canonicalUrl: 'https://thefastestsector.com/formula-e/monaco-eprix',
  markup: '<nav aria-label="Primary"><a href="/">Home</a></nav><main><h1>Monaco ePrix</h1><article><p>Race report</p></article></main>',
  type: 'article',
}

describe('applyPrerender', () => {
  it('puts the title, canonical, heading and article in the first HTML', () => {
    const html = applyPrerender(SHELL, doc)
    expect(html).toContain('<title>Monaco ePrix — The Fastest Sector</title>')
    expect(html).toContain('rel="canonical" href="https://thefastestsector.com/formula-e/monaco-eprix"')
    expect(html).toContain('<h1>Monaco ePrix</h1>')
    expect(html).toContain('<a href="/">Home</a>')
    expect(html).toContain('<p>Race report</p>')
    expect(html).toContain('class="tfs-static"')
    expect(html).toContain('content="What happened in Monaco."')
    expect(html).not.toContain('Old title')
  })
})

describe('buildDocument', () => {
  it('describes the homepage with the brand line after the tagline', async () => {
    const env = {
      DB: {
        prepare() {
          return {
            bind() {
              return this
            },
            all: async () => ({ results: [] }),
          }
        },
      },
    } as unknown as Env
    const home = await buildDocument(env, new URL('https://thefastestsector.com/'), 200)
    expect(home.description).toBe(
      'Home of quick, quirky and reliable motorsport content. Created by women, for everyone. Motorsport news from The Fastest Sector.',
    )
  })

  it('gives a known game its own title and heading', async () => {
    const doc = await buildDocument({} as Env, new URL('https://thefastestsector.com/games/lights-out'), 200)
    expect(doc.heading).toBe('Lights Out')
    expect(doc.documentTitle).toContain('Lights Out')
    expect(doc.markup).toContain('<h1>Lights Out</h1>')
    expect(doc.httpStatus).toBeUndefined()
  })
})

describe('sanitizeArticleHtml', () => {
  it('drops scripts and leaves a single heading level for the page title', () => {
    const clean = sanitizeArticleHtml('<h1>Inside</h1><script>alert(1)</script><p onclick="x">Hi</p>')
    expect(clean).toContain('<h2>Inside</h2>')
    expect(clean).not.toContain('script')
    expect(clean).not.toContain('onclick')
    expect(clean).toContain('<p>Hi</p>')
  })
})

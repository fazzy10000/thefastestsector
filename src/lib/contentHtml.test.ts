import { describe, expect, it } from 'vitest'
import { prepareContentHtml } from './contentHtml'

describe('prepareContentHtml', () => {
  it('gives a content image alt text and a reserved size, and demotes an inner heading', () => {
    const html = prepareContentHtml('<h1>Inside</h1><img src="/a.jpg"><img alt="" src="/b.jpg">', 'Race report')
    expect(html).toContain('<h2>Inside</h2>')
    expect(html).toContain('alt="Race report"')
    expect(html).not.toContain('alt=""')
    expect(html).toContain('width="1200"')
    expect(html).toContain('loading="lazy"')
  })
})

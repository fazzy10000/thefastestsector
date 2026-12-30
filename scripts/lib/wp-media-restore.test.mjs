import { describe, expect, it } from 'vitest'
import {
  assertSelectOnly,
  assertStagingTarget,
  extractWpUploadUrls,
  indexTarFiles,
  matchUploadUrl,
  r2KeyFor,
  rewriteWpUrls,
} from './wp-media-restore.mjs'

const files = [
  { path: '2024/05/indy.jpg', hash: 'aaa', index: 1, size: 10 },
  { path: '2026/12/64083-press-both-001.png', hash: 'bbb', index: 10, size: 10 },
  { path: '2026/12/95034-2g7a0740_gfff1cge_20250727042419-2048x2048-1.jpg', hash: 'ccc', index: 11, size: 10 },
  { path: '2026/12/11111-image-1.png', hash: 'd1', index: 20, size: 10 },
  { path: '2026/12/22222-image-1.png', hash: 'd2', index: 40, size: 10 },
  { path: '2026/08/unique-aug.jpg', hash: 'eee', index: 21, size: 10 },
  { path: '2026/12/aaaaa-unique-sep.jpg', hash: 'fff', index: 41, size: 10 },
  { path: '2023/05/image-1.png', hash: 'old', index: 2, size: 10 },
]

const index = indexTarFiles(files)

describe('wp media restore matching', () => {
  it('matches exact year/month paths and hash-prefixed reexport names', () => {
    expect(
      matchUploadUrl(
        'https://thefastestsectorcom.wpcomstaging.com/wp-content/uploads/2024/05/indy.jpg',
        index,
      ).file.path,
    ).toBe('2024/05/indy.jpg')
    expect(
      matchUploadUrl(
        'https://thefastestsectorcom.wpcomstaging.com/wp-content/uploads/2026/08/press-both-001.png',
        index,
      ).file.path,
    ).toBe('2026/12/64083-press-both-001.png')
    expect(
      matchUploadUrl(
        'https://i0.wp.com/thefastestsectorcom.wpcomstaging.com/wp-content/uploads/2026/08/2G7A0740_gfFF1CGe_20250727042419-2048x2048-1.jpg?resize=640%2C640',
        index,
      ).file.path,
    ).toBe('2026/12/95034-2g7a0740_gfff1cge_20250727042419-2048x2048-1.jpg')
  })

  it('does not match a same-named file from an unrelated month', () => {
    const result = matchUploadUrl(
      'https://thefastestsectorcom.wpcomstaging.com/wp-content/uploads/2022/01/image-1.png',
      index,
    )
    expect(result.status).toBe('unmatched')
  })

  it('uses tar order for duplicate reexport names when neighbours identify the month', () => {
    const anchors = [
      { month: '2026/08', index: 21, path: '2026/08/unique-aug.jpg' },
      { month: '2026/09', index: 41, path: '2026/12/aaaaa-unique-sep.jpg' },
    ]
    expect(anchors).toHaveLength(2)
    const august = matchUploadUrl(
      'https://thefastestsectorcom.wpcomstaging.com/wp-content/uploads/2026/08/image-1.png',
      index,
      { uniqueAnchors: anchors },
    )
    expect(august.status).toBe('matched')
    expect(august.file.path).toBe('2026/12/11111-image-1.png')
  })

  it('extracts Photon and CSS upload URLs and ignores third-party hosts', () => {
    const html = `
      <img src="https://i0.wp.com/thefastestsectorcom.wpcomstaging.com/wp-content/uploads/2026/09/start-action.webp?resize=577%2C346" />
      <div style="background-image:url(https://thefastestsectorcom.wpcomstaging.com/wp-content/uploads/2026/08/press-both-001.png)"></div>
      <img src="https://i0.wp.com/example.com/wp-content/uploads/2026/08/other.jpg" />
    `
    expect(extractWpUploadUrls(html)).toEqual([
      'https://i0.wp.com/thefastestsectorcom.wpcomstaging.com/wp-content/uploads/2026/09/start-action.webp',
      'https://thefastestsectorcom.wpcomstaging.com/wp-content/uploads/2026/08/press-both-001.png',
    ])
  })

  it('rewrites matched URLs and drops srcset that now points at one restored file', () => {
    const html =
      '<img src="https://i0.wp.com/thefastestsectorcom.wpcomstaging.com/wp-content/uploads/2026/08/press-both-001.png" srcset="https://i0.wp.com/thefastestsectorcom.wpcomstaging.com/wp-content/uploads/2026/08/press-both-001.png 800w" sizes="100vw" />'
    const rewritten = rewriteWpUrls(
      html,
      new Map([
        [
          'https://i0.wp.com/thefastestsectorcom.wpcomstaging.com/wp-content/uploads/2026/08/press-both-001.png',
          '/media/images/wp/bbb-press-both-001.png',
        ],
      ]),
    )
    expect(rewritten).toContain('/media/images/wp/bbb-press-both-001.png')
    expect(rewritten).not.toContain('srcset=')
  })

  it('builds staging-safe R2 keys and refuses production writes', () => {
    expect(r2KeyFor('abcdef1234567890', 'Press Both 001.png')).toBe(
      'images/wp/abcdef123456-Press_Both_001.png',
    )
    expect(() => assertStagingTarget('thefastestsector', 'tfs-images')).toThrow(/staging/)
    expect(() => assertSelectOnly('UPDATE articles SET title = 1')).toThrow(/SELECT/)
    expect(assertSelectOnly('SELECT id FROM articles')).toBe('SELECT id FROM articles')
  })
})

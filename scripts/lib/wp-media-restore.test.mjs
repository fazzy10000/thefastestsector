import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it } from 'vitest'
import {
  assertSelectOnly,
  assertTargetPair,
  buildAtomicSwapSql,
  buildStageContentStatements,
  buildUploadPlan,
  extractCacheKey,
  extractWpUploadUrls,
  indexTarFiles,
  matchUploadUrl,
  parseRestoreArgs,
  r2KeyFor,
  resolveTarget,
  rewriteWpUrls,
  splitSqlChunks,
  stageTableCreateSql,
  stageTableDropSql,
  targetPaths,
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

  it('maps duplicate-hash files with different names to the single uploaded R2 key', () => {
    const plan = buildUploadPlan([
      {
        status: 'matched',
        url: 'https://thefastestsector.com/wp-content/uploads/2024/05/first.jpg',
        file: { hash: 'abcdef1234567890', path: '2024/05/first.jpg' },
      },
      {
        status: 'matched',
        url: 'https://thefastestsector.com/wp-content/uploads/2024/05/second.jpg',
        file: { hash: 'abcdef1234567890', path: '2024/05/second.jpg' },
      },
    ])
    expect(plan.jobs).toHaveLength(1)
    expect(plan.jobs[0].key).toBe('images/wp/abcdef123456-first.jpg')
    expect(plan.urlMap.get('https://thefastestsector.com/wp-content/uploads/2024/05/first.jpg')).toBe(
      '/media/images/wp/abcdef123456-first.jpg',
    )
    expect(plan.urlMap.get('https://thefastestsector.com/wp-content/uploads/2024/05/second.jpg')).toBe(
      '/media/images/wp/abcdef123456-first.jpg',
    )
  })
})

describe('target allowlist, CLI gating, and state isolation', () => {
  it('enforces frozen target allowlist and skips prod copy step for prod', () => {
    const staging = resolveTarget('staging')
    const prod = resolveTarget('prod')
    expect(staging).toEqual({
      name: 'staging',
      db: 'thefastestsector-staging',
      bucket: 'tfs-images-staging',
      copyFromProd: true,
      requireSharp: false,
    })
    expect(prod).toEqual({
      name: 'prod',
      db: 'thefastestsector',
      bucket: 'tfs-images',
      copyFromProd: false,
      requireSharp: true,
    })
    expect(() => resolveTarget('production')).toThrow(/Invalid --target/)
    expect(() => assertTargetPair('staging', 'thefastestsector', 'tfs-images')).toThrow(/Target mismatch/)
    expect(() => assertTargetPair('prod', 'thefastestsector-staging', 'tfs-images-staging')).toThrow(
      /Target mismatch/,
    )
    expect(() => assertSelectOnly('UPDATE articles SET title = 1')).toThrow(/SELECT/)
    expect(assertSelectOnly('SELECT id FROM articles')).toBe('SELECT id FROM articles')
    expect(r2KeyFor('abcdef1234567890', 'Press Both 001.png')).toBe(
      'images/wp/abcdef123456-Press_Both_001.png',
    )
  })

  it('gates prod apply/rollback behind --confirm-prod and rejects invalid flag combos', () => {
    expect(() => parseRestoreArgs([])).toThrow(/Missing required --target/)
    expect(() => parseRestoreArgs(['--target', 'prod', '--bogus'])).toThrow(/Unknown argument/)
    expect(() => parseRestoreArgs(['--target', 'staging', '--tar', 'a.tar', '--apply', '--rollback'])).toThrow(
      /Cannot combine/,
    )
    expect(() => parseRestoreArgs(['--target', 'staging', '--tar', 'a.tar', '--run', '123'])).toThrow(
      /--run can only be used/,
    )
    expect(() => parseRestoreArgs(['--target', 'prod', '--tar', 'a.tar', '--apply'])).toThrow(
      /--confirm-prod/,
    )
    expect(() => parseRestoreArgs(['--target', 'prod', '--rollback'])).toThrow(/--confirm-prod/)
    expect(() => parseRestoreArgs(['--target', 'staging'])).toThrow(/Missing media export tar/)

    const prodDry = parseRestoreArgs(['--target=prod'], { WP_MEDIA_TAR: 'export.tar' })
    expect(prodDry.mode).toBe('dry-run')
    expect(prodDry.tarPath).toBe('export.tar')

    const prodApply = parseRestoreArgs(['--target', 'prod', '--tar', 'export.tar', '--apply', '--confirm-prod'])
    expect(prodApply.mode).toBe('apply')
    expect(prodApply.confirmProd).toBe(true)

    const prodRollback = parseRestoreArgs([
      '--target',
      'prod',
      '--rollback',
      '--confirm-prod',
      '--run',
      '2026-12-31T16-00-00-000Z',
    ])
    expect(prodRollback.mode).toBe('rollback')
    expect(prodRollback.tarPath).toBeNull()
    expect(prodRollback.runId).toBe('2026-12-31T16-00-00-000Z')
  })

  it('isolates state and backups per target and keys tar cache by file metadata', () => {
    const stagingPaths = targetPaths('/tmp/out', 'staging', 'run-1')
    const prodPaths = targetPaths('/tmp/out', 'prod', 'run-1')
    expect(stagingPaths.uploadedPath).not.toBe(prodPaths.uploadedPath)
    expect(stagingPaths.backupPath).not.toBe(prodPaths.backupPath)
    expect(stagingPaths.legacyStagingBackupPath).toContain('staging-backup.json')
    expect(prodPaths.legacyStagingBackupPath).toBeNull()
    expect(extractCacheKey('/dl/media export.tar', { size: 1234, mtimeMs: 9999.7 })).toBe(
      'media_export.tar-1234-9999',
    )
  })
})

describe('chunking and atomic SQL swap/rollback', () => {
  it('splits quotes and multibyte UTF-8 without exceeding byte limit or corrupting text', () => {
    const text = `<p>Lando's 🏎️ café — "fast" '${'é'.repeat(250)}'</p>`.repeat(4)
    const chunks = splitSqlChunks(text, 120)
    expect(chunks.length).toBeGreaterThan(1)
    expect(chunks.join('')).toBe(text)
    for (const chunk of chunks) {
      const quotedBytes = Buffer.byteLength(`'${chunk.replace(/'/g, "''")}'`, 'utf8')
      expect(quotedBytes).toBeLessThanOrEqual(120)
    }
  })

  it('performs atomic swap and rollback in SQLite and skips concurrent edits', () => {
    const db = new DatabaseSync(':memory:')
    db.exec(`
      CREATE TABLE articles (
        id TEXT PRIMARY KEY,
        content TEXT NOT NULL,
        featured_image TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      );
    `)
    const oldContent = `<p>Driver's 🏁 recap <img src="https://thefastestsector.com/wp-content/uploads/2024/05/indy.jpg" /></p>`
    const newContent = `<p>Driver's 🏁 recap <img src="/media/images/wp/aaa-indy.jpg" /></p>`
    db.prepare('INSERT INTO articles (id, content, featured_image, updated_at) VALUES (?, ?, ?, ?)').run(
      'wp-1',
      oldContent,
      'https://thefastestsector.com/wp-content/uploads/2024/05/indy.jpg',
      1000,
    )

    db.exec(stageTableCreateSql())

    // Stage new content and swap atomically
    for (const stmt of buildStageContentStatements('wp-1', newContent, 40)) {
      db.exec(stmt)
    }
    const swapped = db
      .prepare(
        buildAtomicSwapSql({
          id: 'wp-1',
          nextFeatured: '/media/images/wp/aaa-indy.jpg',
          expectedUpdatedAt: 1000,
          expectedFeatured: 'https://thefastestsector.com/wp-content/uploads/2024/05/indy.jpg',
          expectedOldContentBytes: Buffer.byteLength(oldContent, 'utf8'),
          expectedNewContentBytes: Buffer.byteLength(newContent, 'utf8'),
        }),
      )
      .all()
    expect(swapped).toEqual([{ id: 'wp-1' }])

    const afterApply = db.prepare('SELECT content, featured_image, updated_at FROM articles WHERE id = ?').get('wp-1')
    expect(afterApply).toEqual({
      content: newContent,
      featured_image: '/media/images/wp/aaa-indy.jpg',
      updated_at: 1000,
    })

    // Rollback atomically while unchanged
    for (const stmt of buildStageContentStatements('wp-1', oldContent, 40)) {
      db.exec(stmt)
    }
    const rolledBack = db
      .prepare(
        buildAtomicSwapSql({
          id: 'wp-1',
          nextFeatured: 'https://thefastestsector.com/wp-content/uploads/2024/05/indy.jpg',
          expectedUpdatedAt: 1000,
          expectedFeatured: '/media/images/wp/aaa-indy.jpg',
          expectedOldContentBytes: Buffer.byteLength(newContent, 'utf8'),
          expectedNewContentBytes: Buffer.byteLength(oldContent, 'utf8'),
        }),
      )
      .all()
    expect(rolledBack).toEqual([{ id: 'wp-1' }])
    expect(db.prepare('SELECT content FROM articles WHERE id = ?').get('wp-1').content).toBe(oldContent)

    // Simulate concurrent edit before swap -> must skip without clobbering
    db.prepare('UPDATE articles SET content = ?, updated_at = ? WHERE id = ?').run('<p>Editor saved</p>', 2000, 'wp-1')
    for (const stmt of buildStageContentStatements('wp-1', newContent, 40)) {
      db.exec(stmt)
    }
    const skipped = db
      .prepare(
        buildAtomicSwapSql({
          id: 'wp-1',
          nextFeatured: '/media/images/wp/aaa-indy.jpg',
          expectedUpdatedAt: 1000,
          expectedFeatured: 'https://thefastestsector.com/wp-content/uploads/2024/05/indy.jpg',
          expectedOldContentBytes: Buffer.byteLength(oldContent, 'utf8'),
          expectedNewContentBytes: Buffer.byteLength(newContent, 'utf8'),
        }),
      )
      .all()
    expect(skipped).toEqual([])
    expect(db.prepare('SELECT content, updated_at FROM articles WHERE id = ?').get('wp-1')).toEqual({
      content: '<p>Editor saved</p>',
      updated_at: 2000,
    })

    db.exec(stageTableDropSql())
    db.close()
  })
})

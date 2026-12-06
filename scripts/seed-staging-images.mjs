import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const wranglerJs = path.join(root, 'node_modules', 'wrangler', 'bin', 'wrangler.js')

function run(args) {
  const r = spawnSync(process.execPath, [wranglerJs, ...args], {
    cwd: root,
    encoding: 'utf8',
    windowsHide: true,
    maxBuffer: 32 * 1024 * 1024,
  })
  if (r.status !== 0) throw new Error(r.stderr || r.stdout || 'fail')
  return r.stdout || ''
}

function d1(cmd) {
  const out = run(['d1', 'execute', 'thefastestsector-staging', '--remote', '--json', `--command=${cmd}`])
  return JSON.parse(out.slice(out.indexOf('[')))[0].results || []
}

run([
  'd1',
  'execute',
  'thefastestsector-staging',
  '--remote',
  '--yes',
  '--command=CREATE TABLE IF NOT EXISTS standings_snapshot (series TEXT PRIMARY KEY, data_json TEXT NOT NULL, fetched_at INTEGER NOT NULL)',
])

const rows = d1("SELECT featured_image FROM articles WHERE featured_image != ''")
const keys = new Set()
for (const row of rows) {
  const v = String(row.featured_image || '')
  for (const m of v.matchAll(/\/media\/((?:images|videos)\/[^\s"'?]+)/gi)) {
    keys.add(decodeURIComponent(m[1]))
  }
  for (const m of v.matchAll(/https:\/\/pub-[a-z0-9]+\.r2\.dev\/((?:images|videos)\/[^\s"'?]+)/gi)) {
    keys.add(decodeURIComponent(m[1]))
  }
}

console.log(`featured keys ${keys.size}`)
let ok = 0
for (const key of keys) {
  const tmp = path.join(os.tmpdir(), `tfs-${createHash('sha1').update(key).digest('hex')}`)
  try {
    run(['r2', 'object', 'get', `tfs-images/${key}`, `--file=${tmp}`, '--remote'])
    run(['r2', 'object', 'put', `tfs-images-staging/${key}`, `--file=${tmp}`, '--remote'])
    ok += 1
    console.log('copied', key)
  } catch (e) {
    console.warn('skip', key, String(e.message).slice(0, 80))
  } finally {
    try {
      fs.unlinkSync(tmp)
    } catch {
      // ignore
    }
  }
}
console.log(`done ${ok}`)

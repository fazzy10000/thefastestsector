/**
 * Build the staging Cloudflare environment and deploy thefastestsector-staging.
 * CLOUDFLARE_ENV must be set at Vite build time for the flattened Worker config.
 */
import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const env = { ...process.env, CLOUDFLARE_ENV: 'staging' }

function run(command, args) {
  const result = spawnSync(command, args, { cwd: root, env, stdio: 'inherit', shell: true })
  if (result.status !== 0) process.exit(result.status ?? 1)
}

run('npx', ['tsc', '-b'])
run('npx', ['vite', 'build'])
run('npx', ['wrangler', 'deploy'])

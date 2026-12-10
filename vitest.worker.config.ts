import fs from 'node:fs'
import { cloudflareTest } from '@cloudflare/vitest-plugin'
import { defineConfig } from 'vitest/config'

const INDEX_HTML = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>The Fastest Sector</title>
    <meta name="description" content="Home of quick, quirky and reliable motorsport content. Created by women, for everyone." />
    <meta name="robots" content="index, follow" />
    <meta property="og:title" content="The Fastest Sector" />
    <meta property="og:description" content="Home of quick, quirky and reliable motorsport content. Created by women, for everyone." />
    <meta property="og:type" content="website" />
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/src/main.tsx"></script>
  </body>
</html>`

const ROBOTS_TXT = `User-agent: *\nAllow: /\n\nSitemap: https://thefastestsector.com/sitemap.xml\n`

// Minimal 1x1 transparent PNG
const TINY_PNG = Uint8Array.from([
  137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0,
  0, 0, 31, 21, 196, 137, 0, 0, 0, 13, 73, 68, 65, 84, 120, 156, 99, 96, 0, 2, 0, 0, 5, 0, 1, 226,
  38, 5, 155, 0, 0, 0, 0, 73, 69, 78, 68, 174, 66, 96, 130,
])

export default defineConfig({
  plugins: [
    cloudflareTest({
      main: './worker/index.ts',
      miniflare: {
        compatibilityDate: '2026-04-12',
        d1Databases: {
          DB: 'test-thefastestsector-db',
        },
        r2Buckets: ['IMAGES'],
        bindings: {
          SESSION_SECRET: 'test-worker-session-secret',
          R2_PUBLIC_URL: 'https://example.r2.dev',
          NEWSLETTER_FROM: 'The Fastest Sector <noreply@thefastestsector.com>',
          TEST_SCHEMA_SQL: fs.readFileSync('./worker/schema.sql', 'utf8'),
        },
        serviceBindings: {
          async ASSETS(request) {
            const url = new URL(request.url)
            if (url.pathname === '/' || url.pathname === '/index.html') {
              return new Response(INDEX_HTML, {
                status: 200,
                headers: { 'Content-Type': 'text/html; charset=utf-8' },
              })
            }
            if (url.pathname === '/robots.txt') {
              return new Response(ROBOTS_TXT, {
                status: 200,
                headers: { 'Content-Type': 'text/plain; charset=utf-8' },
              })
            }
            if (url.pathname === '/tfs-logo.png') {
              return new Response(TINY_PNG, {
                status: 200,
                headers: { 'Content-Type': 'image/png' },
              })
            }
            return new Response('Not found', {
              status: 404,
              headers: { 'Content-Type': 'text/plain; charset=utf-8' },
            })
          },
        },
      },
    }),
  ],
  test: {
    include: ['worker/__integration__/**/*.test.ts'],
    setupFiles: ['./worker/__integration__/setup.ts'],
  },
})

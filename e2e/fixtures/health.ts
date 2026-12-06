import { test as base, expect, type Page } from '@playwright/test'

export type LayoutSanityMode = 'public' | 'admin' | 'admin-auth'

export interface VisualSanityOptions {
  mode?: LayoutSanityMode
  /** Skip checking <h1> when testing transient fragments if ever needed (default false). */
  skipHeadingCheck?: boolean
}

const JOLPICA_DRIVERS_FIXTURE = {
  MRData: {
    StandingsTable: {
      season: '2026',
      round: '8',
      StandingsLists: [
        {
          DriverStandings: [
            {
              position: '1',
              points: '169',
              wins: '5',
              Driver: {
                givenName: 'Max',
                familyName: 'Verstappen',
                nationality: 'Dutch',
                code: 'VER',
              },
              Constructors: [{ name: 'Red Bull' }],
            },
            {
              position: '2',
              points: '158',
              wins: '2',
              Driver: {
                givenName: 'Lando',
                familyName: 'Norris',
                nationality: 'British',
                code: 'NOR',
              },
              Constructors: [{ name: 'McLaren' }],
            },
            {
              position: '3',
              points: '146',
              wins: '1',
              Driver: {
                givenName: 'Charles',
                familyName: 'Leclerc',
                nationality: 'Monegasque',
                code: 'LEC',
              },
              Constructors: [{ name: 'Ferrari' }],
            },
          ],
        },
      ],
    },
  },
}

const JOLPICA_CONSTRUCTORS_FIXTURE = {
  MRData: {
    StandingsTable: {
      season: '2026',
      round: '8',
      StandingsLists: [
        {
          ConstructorStandings: [
            {
              position: '1',
              points: '284',
              wins: '3',
              Constructor: { name: 'McLaren', nationality: 'British' },
            },
            {
              position: '2',
              points: '268',
              wins: '5',
              Constructor: { name: 'Red Bull', nationality: 'Austrian' },
            },
            {
              position: '3',
              points: '252',
              wins: '1',
              Constructor: { name: 'Ferrari', nationality: 'Italian' },
            },
          ],
        },
      ],
    },
  },
}

const JOLPICA_LAST_RESULTS_FIXTURE = {
  MRData: {
    RaceTable: {
      Races: [
        {
          raceName: 'Monaco Grand Prix',
          date: '2026-05-24',
          Circuit: {
            circuitName: 'Circuit de Monaco',
            Location: { locality: 'Monte Carlo', country: 'Monaco' },
          },
          Results: [
            {
              position: '1',
              status: 'Finished',
              Time: { time: '1:44:12.420' },
              Driver: { code: 'VER', givenName: 'Max', familyName: 'Verstappen' },
              Constructor: { name: 'Red Bull' },
            },
            {
              position: '2',
              status: 'Finished',
              Time: { time: '+2.314' },
              Driver: { code: 'NOR', givenName: 'Lando', familyName: 'Norris' },
              Constructor: { name: 'McLaren' },
            },
            {
              position: '3',
              status: 'Finished',
              Time: { time: '+7.891' },
              Driver: { code: 'LEC', givenName: 'Charles', familyName: 'Leclerc' },
              Constructor: { name: 'Ferrari' },
            },
          ],
        },
      ],
    },
  },
}

function isIgnorableConsoleError(text: string): boolean {
  // Chromium emits console.error for intentional 4xx HTTP responses (e.g. 404/401 route tests);
  // HTTP >= 500 responses are already trapped strictly by the response listener below.
  if (/^Failed to load resource: the server responded with a status of 4\d\d\b/i.test(text)) {
    return true
  }
  return false
}

export const test = base.extend<{
  healthMonitor: { allowConsoleError: (pattern: RegExp) => void }
}>({
  healthMonitor: [
    async ({ page, baseURL }, use) => {
      const pageErrors: string[] = []
      const consoleErrors: string[] = []
      const server5xxResponses: string[] = []
      const allowedPatterns: RegExp[] = []

      const isLocalTarget =
        Boolean(baseURL) &&
        (baseURL!.includes('localhost') || baseURL!.includes('127.0.0.1')) &&
        process.env.PW_LIVE_SUITE !== '1'

      // Prevent GA4 telemetry beacons from polluting real production analytics during automated runs
      await page.route(
        /^https:\/\/(?:www\.googletagmanager\.com|(?:www\.|region\d+\.)?google-analytics\.com)\//,
        async (route) => {
          await route.fulfill({ status: 204, body: '' })
        },
      )

      // Make local E2E 100% deterministic & offline-safe against external Jolpica F1 endpoints
      if (isLocalTarget) {
        await page.route('https://api.jolpi.ca/ergast/f1/**', async (route) => {
          const reqUrl = route.request().url()
          const payload = reqUrl.includes('driverstandings')
            ? JOLPICA_DRIVERS_FIXTURE
            : reqUrl.includes('constructorstandings')
              ? JOLPICA_CONSTRUCTORS_FIXTURE
              : JOLPICA_LAST_RESULTS_FIXTURE
          await route.fulfill({
            status: 200,
            contentType: 'application/json; charset=utf-8',
            body: JSON.stringify(payload),
          })
        })
      }

      const targetOrigin = baseURL ? new URL(baseURL).origin : null

      page.on('pageerror', (err) => {
        pageErrors.push(err.stack || err.message || String(err))
      })

      page.on('console', (msg) => {
        if (msg.type() !== 'error') return
        const text = msg.text()
        if (isIgnorableConsoleError(text)) return
        if (allowedPatterns.some((pattern) => pattern.test(text))) return
        consoleErrors.push(text)
      })

      page.on('response', (res) => {
        if (res.status() < 500) return
        try {
          const resOrigin = new URL(res.url()).origin
          if (!targetOrigin || resOrigin === targetOrigin) {
            server5xxResponses.push(`${res.status()} ${res.request().method()} ${res.url()}`)
          }
        } catch {
          // Ignore malformed data:/blob: URLs
        }
      })

      await use({
        allowConsoleError: (pattern: RegExp) => {
          allowedPatterns.push(pattern)
        },
      })

      expect(pageErrors, `Uncaught pageerror(s):\n${pageErrors.join('\n')}`).toEqual([])
      expect(consoleErrors, `Unexpected console.error(s):\n${consoleErrors.join('\n')}`).toEqual([])
      expect(
        server5xxResponses,
        `Unexpected >= 500 same-origin response(s):\n${server5xxResponses.join('\n')}`,
      ).toEqual([])
    },
    { auto: true },
  ],
})

/**
 * Verifies visual & structural DOM sanity on the active page:
 * 1. All rendered `<img>` elements finish loading with `complete && naturalWidth > 0`.
 * 2. Zero horizontal viewport overflow (`documentElement.scrollWidth <= innerWidth + 1`).
 * 3. Non-collapsed layout landmarks (`header`/`nav`/`main`/`footer` or admin shell + `h1`).
 */
export async function assertVisualSanity(
  page: Page,
  options: VisualSanityOptions = {},
): Promise<void> {
  const mode = options.mode ?? 'public'

  await page.evaluate(async () => {
    if (document.fonts?.ready) {
      await document.fonts.ready
    }
    // Trigger eager decode on rendered lazy images so broken offscreen assets are caught too
    const imgs = Array.from(document.querySelectorAll('img'))
    await Promise.all(
      imgs.map(async (img) => {
        const style = window.getComputedStyle(img)
        const rect = img.getBoundingClientRect()
        if (
          style.display === 'none' ||
          style.visibility === 'hidden' ||
          rect.width === 0 ||
          rect.height === 0
        ) {
          return
        }
        if (img.loading === 'lazy') {
          img.loading = 'eager'
        }
        if (!img.complete) {
          await new Promise<void>((resolve) => {
            const done = () => resolve()
            img.addEventListener('load', done, { once: true })
            img.addEventListener('error', done, { once: true })
            window.setTimeout(done, 5_000)
          })
        }
      }),
    )
  })

  const report = await page.evaluate(
    ({ layoutMode, skipHeading }) => {
      const brokenImages: string[] = []
      for (const img of Array.from(document.querySelectorAll('img'))) {
        const style = window.getComputedStyle(img)
        const rect = img.getBoundingClientRect()
        if (
          style.display === 'none' ||
          style.visibility === 'hidden' ||
          rect.width === 0 ||
          rect.height === 0
        ) {
          continue
        }
        if (!img.complete || img.naturalWidth === 0) {
          brokenImages.push(img.currentSrc || img.getAttribute('src') || '<img without src>')
        }
      }

      const scrollWidth = document.documentElement.scrollWidth
      const innerWidth = window.innerWidth
      const horizontalOverflowPx = Math.max(0, scrollWidth - (innerWidth + 1))

      const collapsedLandmarks: string[] = []
      const checkBox = (selector: string, minWidth: number, minHeight: number, label = selector) => {
        const el = document.querySelector(selector)
        if (!el) {
          collapsedLandmarks.push(`missing ${label}`)
          return
        }
        const rect = el.getBoundingClientRect()
        if (rect.width < minWidth || rect.height < minHeight) {
          collapsedLandmarks.push(
            `collapsed ${label} (${Math.round(rect.width)}x${Math.round(rect.height)})`,
          )
        }
      }

      if (layoutMode === 'public') {
        checkBox('header', 200, 36, '<header>')
        checkBox('main', 200, 80, '<main>')
        checkBox('footer', 200, 36, '<footer>')
        const visibleNav = Array.from(document.querySelectorAll('nav')).some((nav) => {
          const r = nav.getBoundingClientRect()
          return r.width >= 50 && r.height >= 14
        })
        if (!visibleNav) {
          collapsedLandmarks.push('missing visible <nav>')
        }
      } else if (layoutMode === 'admin') {
        checkBox('.admin-content', 200, 80, '.admin-content')
        if (innerWidth >= 768) {
          checkBox('aside', 180, 100, '<aside>')
          checkBox('aside nav', 150, 80, '<aside> <nav>')
        }
      }

      if (!skipHeading) {
        const h1 = document.querySelector('h1')
        if (!h1) {
          collapsedLandmarks.push('missing <h1>')
        } else {
          const text = (h1.textContent || '').trim()
          if (!text) {
            collapsedLandmarks.push('empty <h1>')
          }
          const isSrOnly = h1.classList.contains('sr-only')
          if (!isSrOnly) {
            const r = h1.getBoundingClientRect()
            if (r.width < 10 || r.height < 12) {
              collapsedLandmarks.push(
                `collapsed <h1> (${Math.round(r.width)}x${Math.round(r.height)})`,
              )
            }
          } else {
            const visibleH2 = Array.from(document.querySelectorAll('main h2')).some((h2) => {
              const r = h2.getBoundingClientRect()
              return r.width >= 20 && r.height >= 12
            })
            if (!visibleH2) {
              collapsedLandmarks.push('sr-only <h1> without visible <main> <h2>')
            }
          }
        }
      }

      return {
        url: window.location.href,
        brokenImages,
        horizontalOverflowPx,
        scrollWidth,
        innerWidth,
        collapsedLandmarks,
      }
    },
    { layoutMode: mode, skipHeading: Boolean(options.skipHeadingCheck) },
  )

  expect(
    report.brokenImages,
    `Broken visible <img> elements on ${report.url}: ${report.brokenImages.join(', ')}`,
  ).toEqual([])
  expect(
    report.horizontalOverflowPx,
    `Horizontal overflow on ${report.url}: scrollWidth=${report.scrollWidth} > innerWidth=${report.innerWidth}`,
  ).toBe(0)
  expect(
    report.collapsedLandmarks,
    `Collapsed or missing landmarks on ${report.url}: ${report.collapsedLandmarks.join(', ')}`,
  ).toEqual([])
}

export { expect }

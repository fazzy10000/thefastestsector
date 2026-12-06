import { defineConfig, devices } from '@playwright/test'

process.env.PW_LIVE_SUITE = '1'

const LIVE_BASE_URL = process.env.LIVE_BASE_URL || 'https://thefastestsector.com'
const DESKTOP_BOT_UA =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 TFS-SyntheticMonitorBot/1.0'
const MOBILE_BOT_UA =
  'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36 TFS-SyntheticMonitorBot/1.0'

export default defineConfig({
  testDir: './e2e/live',
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: 1,
  timeout: 60_000,
  outputDir: 'test-results-live/artifacts',
  expect: {
    timeout: 15_000,
  },
  reporter: [
    ['list'],
    ['html', { open: 'never', outputFolder: 'playwright-report-live' }],
    ['json', { outputFile: 'test-results-live/results.json' }],
  ],
  use: {
    baseURL: LIVE_BASE_URL,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
  },
  projects: [
    {
      name: 'live-desktop',
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1440, height: 900 },
        userAgent: DESKTOP_BOT_UA,
      },
    },
    {
      name: 'live-mobile',
      use: {
        ...devices['Pixel 7'],
        viewport: { width: 390, height: 844 },
        userAgent: MOBILE_BOT_UA,
      },
    },
  ],
})

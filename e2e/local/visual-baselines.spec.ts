import { E2E_SEED_TARGETS } from '../route-manifest'
import { assertVisualSanity, expect, test } from '../fixtures/health'

const FIXED_VISUAL_TIME = new Date('2026-06-01T12:00:00.000Z')

test.describe('ARIA structural baselines and pixel visual regression suite', () => {
  test.beforeEach(async ({ page }) => {
    // Freeze Date.now() so countdowns, relative timestamps, and copyright years never drift
    await page.clock.setFixedTime(FIXED_VISUAL_TIME)
    await page.addInitScript(() => {
      localStorage.setItem('tfs-theme', 'light')
    })
  })

  test('matches cross-OS ARIA structural snapshots across core public & auth pages', async ({
    page,
  }) => {
    test.setTimeout(120_000)

    // 1. Home
    await page.goto('/')
    await expect(page.getByText(/Monaco Grand Prix Strategy Breakdown/i).first()).toBeVisible()
    await assertVisualSanity(page, { mode: 'public' })
    await expect(page.locator('main')).toMatchAriaSnapshot(`
      - main:
        - heading "The Fastest Sector — Motorsport news and analysis" [level=1]
        - link /Top Story.*Monaco Grand Prix Strategy Breakdown/
        - heading "Latest News" [level=2]
        - heading /SECTOR SWEEP/ [level=3]
        - heading "Monaco Grand Prix Trivia" [level=3]
        - heading "Latest Results" [level=2]
        - heading "Featured Stories" [level=2]
    `)

    // 2. Article detail
    await page.goto(E2E_SEED_TARGETS.articlePath)
    await assertVisualSanity(page, { mode: 'public' })
    await expect(page.locator('main')).toMatchAriaSnapshot(`
      - main:
        - navigation:
          - link "Home"
          - link "Formula 1"
        - article:
          - heading /Monaco Grand Prix Strategy Breakdown.*Monte Carlo/ [level=1]
          - heading "Undercut Window" [level=2]
          - heading "Comments" [level=2]
          - heading "Read Next" [level=3]
        - complementary:
          - heading "Latest Results" [level=4]
    `)

    // 3. Standings
    await page.goto('/standings')
    await expect(page.getByText('Max Verstappen')).toBeVisible()
    await assertVisualSanity(page, { mode: 'public' })
    await expect(page.locator('main')).toMatchAriaSnapshot(`
      - main:
        - heading "Championship Standings" [level=1]
        - button /F1/
        - button /F2/
        - button /F3/
        - button /F1 Academy/
        - button /FE/
        - button /IndyCar/
        - button /Drivers/
        - button /Constructors/
    `)

    // 4. Schedule
    await page.goto('/schedule')
    await expect(page.getByText('Australian Grand Prix')).toBeVisible()
    await assertVisualSanity(page, { mode: 'public' })
    await expect(page.locator('main')).toMatchAriaSnapshot(`
      - main:
        - heading "Race Schedule" [level=1]
        - button "All"
        - button "Formula 1"
        - button "Formula 2"
        - button "Formula 3"
        - button "Formula E"
        - button "IndyCar"
        - button "F1 Academy"
        - heading "Australian Grand Prix" [level=2]
    `)

    // 5. Games hub & Lights Out
    await page.goto('/games')
    await assertVisualSanity(page, { mode: 'public' })
    await expect(page.locator('main')).toMatchAriaSnapshot(`
      - main:
        - heading "Games" [level=1]
        - link /Lights Out/
    `)

    // 6. Quizzes hub
    await page.goto('/quizzes')
    await expect(page.getByText('Monaco Grand Prix Trivia')).toBeVisible()
    await assertVisualSanity(page, { mode: 'public' })
    await expect(page.locator('main')).toMatchAriaSnapshot(`
      - main:
        - heading "Quizzes" [level=1]
        - article:
          - heading "Monaco Grand Prix Trivia" [level=2]
          - link "Start quiz"
    `)

    // 7. Admin Login
    await page.goto('/admin/login')
    await assertVisualSanity(page, { mode: 'admin-auth' })
    await expect(page.locator('body')).toMatchAriaSnapshot(`
      - heading "TFS Admin" [level=1]
      - textbox "admin@example.com"
      - textbox "Your password"
      - button "Sign In"
    `)
  })

  test('matches pixel visual baselines for header, footer, games, login, and home (light & dark)', async ({
    page,
  }) => {
    test.setTimeout(120_000)

    await page.goto('/')
    await expect(page.getByText(/Monaco Grand Prix Strategy Breakdown/i).first()).toBeVisible()
    await assertVisualSanity(page, { mode: 'public' })

    await expect(page.locator('header')).toHaveScreenshot('navbar.png')
    await page.evaluate(() => window.scrollTo(0, 0))
    await expect(page).toHaveScreenshot('home-light-viewport.png')

    // Dark mode home viewport baseline (above the fold)
    await page.evaluate(() => {
      localStorage.setItem('tfs-theme', 'dark')
      document.documentElement.classList.add('dark')
      window.scrollTo(0, 0)
    })
    await expect(page).toHaveScreenshot('home-dark-viewport.png')

    await expect(page.locator('footer')).toHaveScreenshot('footer.png')

    // Lights Out game shell
    await page.goto('/games/lights-out')
    await expect(page.getByRole('button', { name: /Start sequence/i })).toBeVisible()
    await assertVisualSanity(page, { mode: 'public' })
    await expect(page.locator('main')).toHaveScreenshot('lights-out-game.png')

    // Admin login card
    await page.goto('/admin/login')
    await expect(page.getByRole('button', { name: /^Sign In$/i })).toBeVisible()
    await assertVisualSanity(page, { mode: 'admin-auth' })
    await expect(page).toHaveScreenshot('admin-login.png')
  })
})

/**
 * Deterministic local D1 + R2 seeder for Playwright E2E and visual regression suites.
 *
 * - Creates `.dev.vars` with a local `SESSION_SECRET` ONLY when `.dev.vars` is absent.
 * - Initializes disposable D1 state (`.wrangler/e2e-state` by default, or `CF_PERSIST_PATH`)
 *   via `npx wrangler d1 execute thefastestsector --local --file=worker/schema.sql`.
 * - Connects via `node:sqlite` (`DatabaseSync`) and deterministically upserts all
 *   `E2E_SEED_TARGETS` (admin user, invites/resets, authors, team members, published
 *   articles across every category using `/tfs-logo.png`, published quiz, newsletter,
 *   ads, page views, site settings, fresh `schedule_snapshot`, and fresh
 *   `standings_snapshot` for f1, f2, f3, f1-academy, formula-e, and indycar).
 */
import { spawnSync } from 'node:child_process'
import { pbkdf2Sync, randomBytes } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(__dirname, '..')

const ADMIN_ID = 'e2e-admin-user-1'
const ADMIN_EMAIL = 'e2e-admin@tfs.local'
const ADMIN_PASSWORD = 'E2eAdminPass1!'
const ADMIN_NAME = 'E2E Admin'

const persistPathArgIdx = process.argv.indexOf('--persist-to')
const persistRelOrAbs =
  persistPathArgIdx !== -1 && process.argv[persistPathArgIdx + 1]
    ? process.argv[persistPathArgIdx + 1]
    : process.env.CF_PERSIST_PATH || '.wrangler/e2e-state'
const persistDir = path.resolve(root, persistRelOrAbs)

function ensureDevVars() {
  const devVarsPath = path.join(root, '.dev.vars')
  if (fs.existsSync(devVarsPath)) {
    console.log('Preserving existing .dev.vars')
    return
  }
  fs.writeFileSync(
    devVarsPath,
    'SESSION_SECRET=e2e-local-dev-session-secret-do-not-use-in-production\n',
    'utf8',
  )
  console.log('Created local .dev.vars with test SESSION_SECRET')
}

function b64url(buf) {
  return Buffer.from(buf)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '')
}

function hashPassword(password) {
  const salt = randomBytes(16)
  const hash = pbkdf2Sync(password, salt, 100_000, 32, 'sha256')
  return `pbkdf2$${b64url(salt)}$${b64url(hash)}`
}

function runWranglerSchema() {
  // Start from a clean disposable state directory when seeding .wrangler/e2e-state
  if (path.basename(persistDir) === 'e2e-state' && fs.existsSync(persistDir)) {
    fs.rmSync(persistDir, { recursive: true, force: true })
  }

  const wranglerBin = path.join(root, 'node_modules', 'wrangler', 'bin', 'wrangler.js')
  const args = [
    wranglerBin,
    'd1',
    'execute',
    'thefastestsector',
    '--local',
    '--persist-to',
    persistDir,
    '--file=worker/schema.sql',
  ]
  const result = spawnSync(process.execPath, args, {
    cwd: root,
    encoding: 'utf8',
  })
  if (result.status !== 0) {
    console.error(result.stdout)
    console.error(result.stderr)
    throw new Error(`wrangler d1 execute failed with exit code ${result.status}`)
  }
}

function findSqliteDbPath(baseDir) {
  const d1Dir = path.join(baseDir, 'v3', 'd1')
  if (!fs.existsSync(d1Dir)) {
    throw new Error(`D1 state directory not found at ${d1Dir}`)
  }
  const matches = []
  function walk(dir) {
    for (const entry of fs.readdirSync(dir)) {
      const full = path.join(dir, entry)
      const stat = fs.statSync(full)
      if (stat.isDirectory()) {
        walk(full)
      } else if (entry.endsWith('.sqlite') && !entry.startsWith('metadata')) {
        matches.push(full)
      }
    }
  }
  walk(d1Dir)
  matches.sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)
  if (matches.length === 0) {
    throw new Error(`No local D1 .sqlite database found inside ${d1Dir}`)
  }
  return matches[0]
}

function clearEdgeCache(baseDir) {
  const cacheDir = path.join(baseDir, 'v3', 'cache')
  if (fs.existsSync(cacheDir)) {
    fs.rmSync(cacheDir, { recursive: true, force: true })
  }
}

ensureDevVars()
runWranglerSchema()
clearEdgeCache(persistDir)

const sqlitePath = findSqliteDbPath(persistDir)
const db = new DatabaseSync(sqlitePath)
const now = Date.now()
// Fixed May 2026 publication anchor so archive/2026 and card ordering are deterministic
const basePubTs = Date.UTC(2026, 4, 24, 16, 0, 0)

db.exec(`
  CREATE TABLE IF NOT EXISTS standings_snapshot (
    series TEXT PRIMARY KEY,
    data_json TEXT NOT NULL,
    fetched_at INTEGER NOT NULL
  );
`)

db.exec('BEGIN')
try {
  // 1. Admin user + invite + password reset tokens
  const passwordHash = hashPassword(ADMIN_PASSWORD)
  db.prepare(
    `INSERT INTO users (id, email, password_hash, display_name, role, created_at)
     VALUES (?, ?, ?, ?, 'admin', ?)
     ON CONFLICT(email) DO UPDATE SET
       id = excluded.id,
       password_hash = excluded.password_hash,
       display_name = excluded.display_name,
       role = 'admin'`,
  ).run(ADMIN_ID, ADMIN_EMAIL, passwordHash, ADMIN_NAME, basePubTs)

  db.prepare(
    `INSERT OR REPLACE INTO invites (id, email, role, created_by, created_at, used)
     VALUES (?, ?, 'author', ?, ?, 0)`,
  ).run('e2e-invite-1', 'e2e-invited@tfs.local', ADMIN_ID, now)

  db.prepare(
    `INSERT OR REPLACE INTO password_resets (id, user_id, email, expires_at, used, created_at)
     VALUES (?, ?, ?, ?, 0, ?)`,
  ).run('e2e-reset-1', ADMIN_ID, ADMIN_EMAIL, now + 24 * 60 * 60 * 1000, now)

  // 2. Authors & Meet-the-Team profiles
  const authors = [
    {
      id: 'e2e-author-1',
      name: 'Alex Mercer',
      bio: 'Senior Formula 1 correspondent covering race strategy, aerodynamics, and paddock politics.',
      avatar: '/tfs-logo.png',
      twitter: 'https://x.com/thefastestsector',
      instagram: 'https://instagram.com/thefastestsector',
      linkedin: '',
    },
    {
      id: 'e2e-author-2',
      name: 'Maya Lin',
      bio: 'Single-seater analyst covering Formula 2, Formula 3, IndyCar, Formula E, and F1 Academy.',
      avatar: '/tfs-logo.png',
      twitter: '',
      instagram: '',
      linkedin: '',
    },
  ]
  const upsertAuthor = db.prepare(
    `INSERT OR REPLACE INTO authors (id, name, bio, avatar, twitter, instagram, linkedin)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  )
  for (const author of authors) {
    upsertAuthor.run(
      author.id,
      author.name,
      author.bio,
      author.avatar,
      author.twitter,
      author.instagram,
      author.linkedin,
    )
  }

  db.prepare('DELETE FROM team_page_members').run()
  const insertTeamMember = db.prepare(
    `INSERT INTO team_page_members
     (id, author_id, user_id, name, role_title, bio, avatar, twitter, instagram, linkedin, sort_order, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
  insertTeamMember.run(
    'e2e-team-1',
    'e2e-author-1',
    ADMIN_ID,
    'Alex Mercer',
    'Managing Editor',
    'Leads Formula 1 technical and strategic coverage at The Fastest Sector.',
    '/tfs-logo.png',
    'https://x.com/thefastestsector',
    '',
    '',
    0,
    basePubTs,
    basePubTs,
  )
  insertTeamMember.run(
    'e2e-team-2',
    'e2e-author-2',
    '',
    'Maya Lin',
    'Feeder Series Correspondent',
    'Covers Formula 2, Formula 3, F1 Academy, Formula E, and IndyCar.',
    '/tfs-logo.png',
    '',
    '',
    '',
    1,
    basePubTs,
    basePubTs,
  )

  // 3. Published articles across every category (all using local /tfs-logo.png)
  const seededArticles = [
    {
      id: 'e2e-article-f1',
      title: 'Monaco Grand Prix Strategy Breakdown: How McLaren and Max Verstappen Battled in Monte Carlo',
      slug: 'e2e-seeded-f1-story',
      excerpt: 'Track position, tyre warm-up, and pit wall nerve shaped every stint around Monaco.',
      content:
        '<p>Around the streets of Monaco, track position remains king. Max Verstappen and McLaren traded fastest sectors across a tense Sunday afternoon.</p><h2>Undercut Window</h2><p>Early pit stops forced rival strategists to cover the overcut through Sainte Devote and Casino Square.</p>',
      category: 'formula-1',
      contentType: 'news',
      tags: ['formula-1', 'monaco', 'strategy', 'max-verstappen', 'mclaren'],
      author: 'Alex Mercer',
      authorId: 'e2e-author-1',
      featured: 1,
    },
    {
      id: 'e2e-article-feeder',
      title: 'Formula 2 Feature Race Analysis: Tyre Degradation Shapes the Podium',
      slug: 'e2e-seeded-feeder-story',
      excerpt: 'Managing rear thermal degradation proved decisive in the Formula 2 feature race.',
      content:
        '<p>Formula 2 contenders faced steep supersoft degradation before the mandatory pit window opened.</p>',
      category: 'feeder-series',
      contentType: 'news',
      tags: ['f2', 'feeder-series'],
      author: 'Maya Lin',
      authorId: 'e2e-author-2',
      featured: 1,
    },
    {
      id: 'e2e-article-fe',
      title: 'Formula E Energy Management Guide: Attack Mode Timing Explained',
      slug: 'e2e-seeded-fe-story',
      excerpt: 'Why peloton pack racing rewards late Attack Mode activations in Formula E.',
      content:
        '<p>Regeneration targets and tow efficiency have transformed Formula E racecraft across street and permanent venues.</p>',
      category: 'formula-e',
      contentType: 'opinion',
      tags: ['formula-e', 'analysis'],
      author: 'Maya Lin',
      authorId: 'e2e-author-2',
      featured: 1,
    },
    {
      id: 'e2e-article-indycar',
      title: 'IndyCar Road Course Setup Secrets Ahead of the Mid-Season Run',
      slug: 'e2e-seeded-indycar-story',
      excerpt: 'Damper philosophy and alternate compound crossover define the IndyCar title fight.',
      content:
        '<p>IndyCar teams continue refining kerb compliance and hybrid deployment strategies.</p>',
      category: 'indycar',
      contentType: 'news',
      tags: ['indycar', 'tech'],
      author: 'Maya Lin',
      authorId: 'e2e-author-2',
      featured: 1,
    },
    {
      id: 'e2e-article-academy',
      title: 'F1 Academy Qualifying Review: Rookies Shine Under Pressure',
      slug: 'e2e-seeded-academy-story',
      excerpt: 'Close margins across the top ten set up an unmissable F1 Academy weekend.',
      content:
        '<p>Less than three tenths separated the top eight drivers in F1 Academy qualifying.</p>',
      category: 'f1-academy',
      contentType: 'results',
      tags: ['f1-academy', 'qualifying'],
      author: 'Maya Lin',
      authorId: 'e2e-author-2',
      featured: 0,
    },
    {
      id: 'e2e-article-exclusive',
      title: 'Inside the Simulator: How Modern Race Engineers Prepare for Street Circuits',
      slug: 'e2e-seeded-exclusive-story',
      excerpt: 'An exclusive look inside driver-in-the-loop correlation runs before Friday practice.',
      content:
        '<p>Correlation work starts weeks before haulers arrive in the paddock, blending LiDAR scans with tyre thermal models.</p>',
      category: 'exclusive',
      contentType: 'opinion',
      tags: ['exclusive', 'engineering'],
      author: 'Alex Mercer',
      authorId: 'e2e-author-1',
      featured: 1,
    },
    {
      id: 'e2e-article-f1-2',
      title: 'Silverstone Front Wing Flex Rules: What Technical Directives Mean for Qualifying',
      slug: 'e2e-seeded-f1-tech-wing',
      excerpt: 'Aero elasticity under high-speed load remains a prime development battleground.',
      content:
        '<p>High-speed corners at Silverstone test aero balance against low-speed rotation.</p>',
      category: 'formula-1',
      contentType: 'opinion',
      tags: ['formula-1', 'technical'],
      author: 'Alex Mercer',
      authorId: 'e2e-author-1',
      featured: 1,
    },
    {
      id: 'e2e-article-f1-3',
      title: 'Championship Mid-Season Report: Pit Stop Consistency Across Every F1 Team',
      slug: 'e2e-seeded-f1-pit-stops',
      excerpt: 'Sub-two-second stops grab headlines, but avoiding four-second outliers wins titles.',
      content:
        '<p>Median pit lane stationary times reveal which crews execute cleanly under pressure.</p>',
      category: 'formula-1',
      contentType: 'news',
      tags: ['formula-1', 'data'],
      author: 'Alex Mercer',
      authorId: 'e2e-author-1',
      featured: 0,
    },
  ]

  const upsertArticle = db.prepare(
    `INSERT OR REPLACE INTO articles (
       id, title, slug, excerpt, content, featured_image, category, content_type, tags_json,
       author, author_id, editor, editor_id, reviewed_by, reviewed_by_id, reviewed_at,
       status, featured, scheduled_at, created_at, updated_at, published_at
     ) VALUES (?, ?, ?, ?, ?, '/tfs-logo.png', ?, ?, ?, ?, ?, '', '', '', '', NULL, 'published', ?, NULL, ?, ?, ?)`,
  )

  seededArticles.forEach((article, idx) => {
    const ts = basePubTs - idx * 3_600_000
    upsertArticle.run(
      article.id,
      article.title,
      article.slug,
      article.excerpt,
      article.content,
      article.category,
      article.contentType,
      JSON.stringify(article.tags),
      article.author,
      article.authorId,
      article.featured,
      ts,
      ts,
      ts,
    )
  })

  // 4. Published quiz
  const quizQuestions = [
    {
      id: 'e2e-q1',
      question: 'Which corner is the slowest hairpin on the Monaco Grand Prix circuit?',
      options: ['Fairmont Hairpin', 'Sainte Devote', 'Tabac', 'Rascasse'],
      correctIndex: 0,
      explanation: 'Fairmont Hairpin (formerly Loews) is taken at roughly 48 km/h.',
    },
    {
      id: 'e2e-q2',
      question: 'How many laps make up a standard dry Monaco Grand Prix?',
      options: ['78 laps', '58 laps', '66 laps', '71 laps'],
      correctIndex: 0,
      explanation: 'Monaco runs 78 laps to cross the 260 km race distance exception.',
    },
  ]
  db.prepare(
    `INSERT OR REPLACE INTO quizzes
     (id, title, slug, description, category, featured_image, questions_json, status, created_at, updated_at)
     VALUES (?, ?, ?, ?, 'formula-1', '/tfs-logo.png', ?, 'published', ?, ?)`,
  ).run(
    'e2e-quiz-f1',
    'Monaco Grand Prix Trivia',
    'e2e-seeded-f1-quiz',
    'Test your knowledge of Formula 1 history around the streets of Monte Carlo.',
    JSON.stringify(quizQuestions),
    basePubTs,
    basePubTs,
  )

  const predictionQuestions = [
    {
      id: 'winner',
      prompt: 'Who wins the Monaco Grand Prix?',
      options: [
        { id: 'verstappen', label: 'Max Verstappen' },
        { id: 'leclerc', label: 'Charles Leclerc' },
        { id: 'norris', label: 'Lando Norris' },
      ],
    },
  ]
  db.prepare(
    `INSERT OR REPLACE INTO polls
     (id, title, slug, description, category, kind, featured_image, questions_json, status, closes_at, created_at, updated_at)
     VALUES (?, ?, ?, ?, 'formula-1', 'prediction', '', ?, 'published', NULL, ?, ?)`,
  ).run(
    'e2e-prediction-monaco',
    'Who wins the Monaco GP?',
    'e2e-monaco-winner',
    'Call the winner before lights out.',
    JSON.stringify(predictionQuestions),
    basePubTs,
    basePubTs,
  )

  // 5. Newsletter & subscribers
  db.prepare(
    `INSERT OR REPLACE INTO newsletters
     (id, subject, preview_text, content, edition, status, recipient_count, created_at, updated_at, sent_at, created_by)
     VALUES (?, ?, ?, ?, 'all', 'draft', 2, ?, ?, NULL, ?)`,
  ).run(
    'e2e-newsletter-1',
    'Sector Sweep: Monaco Debrief',
    'Key takeaways from Monte Carlo.',
    '<p>Welcome to this week’s edition of Sector Sweep.</p>',
    basePubTs,
    basePubTs,
    ADMIN_ID,
  )

  db.prepare(
    `INSERT OR REPLACE INTO newsletters
     (id, subject, preview_text, content, edition, status, recipient_count, created_at, updated_at, sent_at, created_by)
     VALUES (?, ?, ?, ?, 'all', 'sent', 2, ?, ?, ?, ?)`,
  ).run(
    'e2e-newsletter-sent',
    'Sector Sweep: Sent Edition',
    'Already in the inbox.',
    '<p>This sent edition is on the web.</p>',
    basePubTs,
    basePubTs,
    basePubTs,
    ADMIN_ID,
  )

  db.prepare(
    `INSERT OR REPLACE INTO newsletter_subscribers (id, email, source, edition, status, created_at)
     VALUES (?, ?, 'footer', 'all', 'active', ?)`,
  ).run('e2e-sub-1', 'reader1@tfs.local', basePubTs)

  // 6. Media library asset + Ads (using /tfs-logo.png so naturalWidth > 0 offline)
  db.prepare(
    `INSERT OR REPLACE INTO media (id, url, name, alt, tags_json, created_at, updated_at, created_by)
     VALUES ('e2e-media-1', '/tfs-logo.png', 'TFS Brand Crest', 'The Fastest Sector logo', '["brand"]', ?, ?, ?)`,
  ).run(basePubTs, basePubTs, ADMIN_ID)

  db.prepare('DELETE FROM ads').run()
  const insertAd = db.prepare(
    `INSERT INTO ads
     (id, name, placement, image_url, target_url, html, active, starts_at, ends_at, impressions, clicks, created_at, updated_at)
     VALUES (?, ?, ?, '/tfs-logo.png', 'https://thefastestsector.com/sector-sweep', '', 1, NULL, NULL, 24, 3, ?, ?)`,
  )
  insertAd.run('e2e-ad-home', 'Sector Sweep Promo Banner', 'home', basePubTs, basePubTs)
  insertAd.run('e2e-ad-sidebar', 'Sector Sweep Sidebar Ad', 'article-sidebar', basePubTs, basePubTs)

  // 7. Page views for /admin/stats
  db.prepare('DELETE FROM page_views').run()
  const insertPv = db.prepare(
    `INSERT INTO page_views
     (id, path, article_slug, referrer, visitor_id, session_id, source, country, device, day, hour, created_at)
     VALUES (?, ?, ?, '', ?, ?, ?, ?, ?, ?, 14, ?)`,
  )
  for (let i = 0; i < 12; i += 1) {
    const ts = now - (i % 5) * 86_400_000 - i * 1_800_000
    const day = new Date(ts).toISOString().slice(0, 10)
    const isArticle = i % 2 === 0
    insertPv.run(
      `e2e-pv-${i + 1}`,
      isArticle ? '/formula-1/e2e-seeded-f1-story' : '/',
      isArticle ? 'e2e-seeded-f1-story' : '',
      `e2e-visitor-${(i % 4) + 1}`,
      `e2e-session-${(i % 4) + 1}`,
      i % 3 === 0 ? 'google' : '(direct)',
      ['IE', 'GB', 'US', 'MC'][i % 4],
      i % 3 === 0 ? 'mobile' : 'desktop',
      day,
      ts,
    )
  }

  // 8. Site settings
  const siteSettings = {
    siteName: 'The Fastest Sector',
    siteTagline: 'Home of quick, quirky and reliable motorsport content.',
    contactEmail: 'hello@thefastestsector.com',
    legalLocation: 'Dublin, Ireland',
    ourStory:
      'The Fastest Sector delivers sharp, independent motorsport reporting across Formula 1, feeder series, IndyCar, Formula E, and F1 Academy.',
    socialLinks: {
      twitter: 'https://x.com/thefastestsector',
      instagram: 'https://instagram.com/thefastestsector',
      linkedin: '',
      tiktok: '',
      discord: '',
      email: 'mailto:hello@thefastestsector.com',
    },
  }
  db.prepare(
    `INSERT INTO settings (id, data_json) VALUES ('site', ?)
     ON CONFLICT(id) DO UPDATE SET data_json = excluded.data_json`,
  ).run(JSON.stringify(siteSettings))

  // 9. Fresh schedule_snapshot (covers all 6 series + Monaco circuit + upcoming 2027 round)
  const scheduleEvents = [
    {
      id: 'f1-2026-monaco',
      name: 'Monaco Grand Prix',
      circuit: 'Monaco',
      location: 'Monte Carlo',
      country: 'Monaco',
      countryCode: 'MC',
      date: '2026-05-22',
      endDate: '2026-05-24',
      series: 'f1',
      round: 8,
      status: 'completed',
    },
    {
      id: 'f1-2027-australia',
      name: 'Australian Grand Prix',
      circuit: 'Albert Park',
      location: 'Melbourne',
      country: 'Australia',
      countryCode: 'AU',
      date: '2027-03-12',
      endDate: '2027-03-14',
      series: 'f1',
      round: 1,
      status: 'upcoming',
    },
    {
      id: 'f2-2027-australia',
      name: 'Formula 2 Melbourne Round',
      circuit: 'Albert Park',
      location: 'Melbourne',
      country: 'Australia',
      countryCode: 'AU',
      date: '2027-03-12',
      endDate: '2027-03-14',
      series: 'f2',
      round: 1,
      status: 'upcoming',
    },
    {
      id: 'f3-2027-australia',
      name: 'Formula 3 Melbourne Round',
      circuit: 'Albert Park',
      location: 'Melbourne',
      country: 'Australia',
      countryCode: 'AU',
      date: '2027-03-12',
      endDate: '2027-03-14',
      series: 'f3',
      round: 1,
      status: 'upcoming',
    },
    {
      id: 'fe-2027-tokyo',
      name: 'Tokyo E-Prix',
      circuit: 'Tokyo Street Circuit',
      location: 'Tokyo',
      country: 'Japan',
      countryCode: 'JP',
      date: '2027-05-15',
      endDate: '2027-05-16',
      series: 'fe',
      round: 7,
      status: 'upcoming',
    },
    {
      id: 'indycar-2027-indy500',
      name: 'Indianapolis 500',
      circuit: 'Indianapolis Motor Speedway',
      location: 'Speedway, IN',
      country: 'United States',
      countryCode: 'US',
      date: '2027-05-30',
      endDate: '2027-05-30',
      series: 'indycar',
      round: 6,
      status: 'upcoming',
    },
    {
      id: 'f1-academy-2027-silverstone',
      name: 'F1 Academy Silverstone',
      circuit: 'Silverstone',
      location: 'Silverstone',
      country: 'United Kingdom',
      countryCode: 'GB',
      date: '2027-07-02',
      endDate: '2027-07-04',
      series: 'f1-academy',
      round: 4,
      status: 'upcoming',
    },
  ]

  const scheduleSources = {
    f1: { ok: true, source: 'seed:e2e', count: 2, syncedAt: now },
    f2: { ok: true, source: 'seed:e2e', count: 1, syncedAt: now },
    f3: { ok: true, source: 'seed:e2e', count: 1, syncedAt: now },
    fe: { ok: true, source: 'seed:e2e', count: 1, syncedAt: now },
    indycar: { ok: true, source: 'seed:e2e', count: 1, syncedAt: now },
    'f1-academy': { ok: true, source: 'seed:e2e', count: 1, syncedAt: now },
  }

  db.prepare(
    `INSERT INTO schedule_snapshot (id, events_json, sources_json, synced_at)
     VALUES ('live', ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       events_json = excluded.events_json,
       sources_json = excluded.sources_json,
       synced_at = excluded.synced_at`,
  ).run(JSON.stringify(scheduleEvents), JSON.stringify(scheduleSources), now)

  // 10. Fresh standings_snapshot for all 6 series so /api/standings never scrapes 3rd-party sites
  const standingsBySeries = {
    f1: {
      season: '2026',
      round: '8',
      drivers: [
        {
          position: 1,
          name: 'Max Verstappen',
          team: 'Red Bull',
          nationality: 'Dutch',
          points: 169,
          wins: 5,
          code: 'VER',
        },
        {
          position: 2,
          name: 'Lando Norris',
          team: 'McLaren',
          nationality: 'British',
          points: 158,
          wins: 2,
          code: 'NOR',
        },
        {
          position: 3,
          name: 'Charles Leclerc',
          team: 'Ferrari',
          nationality: 'Monegasque',
          points: 146,
          wins: 1,
          code: 'LEC',
        },
      ],
      constructors: [
        { position: 1, name: 'McLaren', nationality: 'British', points: 284, wins: 3 },
        { position: 2, name: 'Red Bull', nationality: 'Austrian', points: 268, wins: 5 },
        { position: 3, name: 'Ferrari', nationality: 'Italian', points: 252, wins: 1 },
      ],
      fetchedAt: now,
      source: 'seed:e2e-f1',
    },
    f2: {
      season: '2026',
      round: '5',
      drivers: [
        {
          position: 1,
          name: 'Leonardo Fornaroli',
          team: 'Invicta Racing',
          nationality: 'Italian',
          points: 94,
          wins: 2,
          code: 'FOR',
        },
      ],
      constructors: [
        { position: 1, name: 'Invicta Racing', nationality: 'British', points: 142, wins: 2 },
      ],
      fetchedAt: now,
      source: 'seed:e2e-f2',
    },
    f3: {
      season: '2026',
      round: '4',
      drivers: [
        {
          position: 1,
          name: 'Rafael Camara',
          team: 'Trident',
          nationality: 'Brazilian',
          points: 88,
          wins: 2,
          code: 'CAM',
        },
      ],
      constructors: [
        { position: 1, name: 'Trident', nationality: 'Italian', points: 130, wins: 2 },
      ],
      fetchedAt: now,
      source: 'seed:e2e-f3',
    },
    'f1-academy': {
      season: '2026',
      round: '3',
      drivers: [
        {
          position: 1,
          name: 'Doriane Pin',
          team: 'PREMA Racing',
          nationality: 'French',
          points: 79,
          wins: 2,
          code: 'PIN',
        },
      ],
      constructors: [
        { position: 1, name: 'PREMA Racing', nationality: 'Italian', points: 121, wins: 2 },
      ],
      fetchedAt: now,
      source: 'seed:e2e-academy',
    },
    'formula-e': {
      season: '2026',
      round: '9',
      drivers: [
        {
          position: 1,
          name: 'Pascal Wehrlein',
          team: 'Porsche',
          nationality: 'German',
          points: 112,
          wins: 2,
          code: 'WEH',
        },
      ],
      constructors: [
        { position: 1, name: 'Porsche', nationality: 'German', points: 180, wins: 3 },
      ],
      fetchedAt: now,
      source: 'seed:e2e-fe',
    },
    indycar: {
      season: '2026',
      round: '6',
      drivers: [
        {
          position: 1,
          name: 'Alex Palou',
          team: 'Chip Ganassi Racing',
          nationality: 'Spanish',
          points: 215,
          wins: 2,
          code: 'PAL',
        },
      ],
      constructors: [],
      fetchedAt: now,
      source: 'seed:e2e-indycar',
    },
  }

  const upsertStandings = db.prepare(
    `INSERT INTO standings_snapshot (series, data_json, fetched_at)
     VALUES (?, ?, ?)
     ON CONFLICT(series) DO UPDATE SET
       data_json = excluded.data_json,
       fetched_at = excluded.fetched_at`,
  )
  for (const [series, payload] of Object.entries(standingsBySeries)) {
    upsertStandings.run(series, JSON.stringify(payload), now)
  }

  db.exec('COMMIT')
} catch (err) {
  db.exec('ROLLBACK')
  throw err
} finally {
  db.close()
}

console.log(`Seeded deterministic E2E D1 state at ${persistDir} (${ADMIN_EMAIL})`)

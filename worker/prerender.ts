import { GAMES } from '../src/data/gameContent'
import { prepareContentHtml } from '../src/lib/contentHtml'
import { interactiveSection } from '../src/lib/interactiveSections'
import { isPillarPath, isSeriesPillar, type PillarView } from '../src/lib/pillars'
import { documentTitle, metaDescription } from '../src/lib/seoText'
import { wordpressDisplayUrl } from '../src/lib/wordpressImage'
import type { Env } from './env'
import { cachedResolvePillar } from './pillarPages'
import { ARTICLE_PRERENDER_BY_SLUG } from './articleSql'
import { ensurePollTables } from './polls'
import { articlePublicPath, CANONICAL_ORIGIN, normalizePath, shellDecision } from './routing'

const NAV: { href: string; label: string }[] = [
  { href: '/', label: 'Home' },
  { href: '/formula-1', label: 'Formula 1' },
  { href: '/feeder-series', label: 'Feeder Series' },
  { href: '/f1-academy', label: 'F1 Academy' },
  { href: '/indycar', label: 'IndyCar' },
  { href: '/formula-e', label: 'Formula E' },
  { href: '/schedule', label: 'Schedule' },
  { href: '/standings', label: 'Standings' },
  { href: '/interactive', label: 'Interactive' },
  { href: '/about', label: 'About' },
]

const CATEGORY_LABELS: Record<string, string> = {
  news: 'News',
  'formula-1': 'Formula 1',
  'feeder-series': 'Feeder Series',
  'formula-e': 'Formula E',
  'indycar': 'IndyCar',
  exclusive: 'Exclusive',
  'f1-academy': 'F1 Academy',
  other: 'Other',
}

const CATEGORY_TAGLINES: Record<string, string> = {
  news: 'The latest motorsport news from Formula 1, IndyCar, Formula E, feeder series and more.',
  'formula-1': 'The latest news, results and features from Formula 1.',
  'formula-e': 'The latest Formula E news, results and features.',
  indycar: 'The latest IndyCar news, results, features and interviews.',
  'feeder-series': 'News from Formula 2 and Formula 3.',
  exclusive: 'Exclusive interviews and behind-the-scenes motorsport coverage.',
  'f1-academy': 'News from F1 Academy.',
  other: 'More motorsport coverage from The Fastest Sector.',
}

const STATIC_PAGES: Record<string, { title: string; description: string }> = {
  '/': {
    title: 'The Fastest Sector',
    description: 'Home of quick, quirky and reliable motorsport content. Created by women, for everyone.',
  },
  '/about': {
    title: 'About',
    description: 'Meet the team behind The Fastest Sector.',
  },
  '/contact': {
    title: 'Contact',
    description: 'Contact The Fastest Sector.',
  },
  '/join': {
    title: 'Join the team',
    description: 'Write for The Fastest Sector.',
  },
  '/schedule': {
    title: 'Race schedule',
    description: 'Upcoming Formula 1, Formula 2, Formula 3, IndyCar, Formula E and F1 Academy races.',
  },
  '/standings': {
    title: 'Standings',
    description: 'Championship standings across the series we cover.',
  },
  '/quizzes': {
    title: 'Quizzes',
    description: 'Motorsport quizzes from The Fastest Sector.',
  },
  '/games': {
    title: 'Games',
    description: 'Motorsport games from The Fastest Sector.',
  },
  '/interactive': {
    title: 'Interactive',
    description: 'Quizzes, games and the fan poll.',
  },
  '/search': {
    title: 'Search',
    description: 'Search The Fastest Sector.',
  },
  '/privacy': {
    title: 'Privacy policy',
    description: 'How The Fastest Sector handles personal information.',
  },
  '/policies': {
    title: 'Policies',
    description: 'Editorial standards, corrections and privacy.',
  },
  '/editorial-policy': {
    title: 'Editorial policy',
    description: 'How The Fastest Sector reports motorsport.',
  },
  '/corrections-policy': {
    title: 'Corrections policy',
    description: 'How to ask The Fastest Sector for a correction.',
  },
  '/terms': {
    title: 'Terms',
    description: 'Terms of use for The Fastest Sector.',
  },
  '/sector-sweep': {
    title: 'Sector Sweep',
    description: 'The Fastest Sector newsletter.',
  },
  '/unsubscribe': {
    title: 'Unsubscribe',
    description: 'Unsubscribe from The Fastest Sector newsletter.',
  },
}

export interface PrerenderDoc {
  documentTitle: string
  heading: string
  description: string
  canonicalUrl: string
  markup: string
  type: 'website' | 'article'
  robots?: string
  image?: string
  httpStatus?: number
  breadcrumbs?: { name: string; href: string }[]
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

export function sanitizeArticleHtml(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/\son\w+\s*=\s*(['"])[\s\S]*?\1/gi, '')
    .replace(/\son\w+\s*=\s*[^\s>]+/gi, '')
    .replace(/\s(href|src)\s*=\s*(['"])\s*javascript:[\s\S]*?\2/gi, '')
    .replace(/<(\/?)h1\b/gi, '<$1h2')
}

function absoluteUrl(origin: string, src: string): string {
  const value = src.trim()
  if (!value) return ''
  if (value.startsWith('https://') || value.startsWith('http://')) return value
  return `${origin}${value.startsWith('/') ? '' : '/'}${value}`
}

function pageOriginFromCanonical(canonicalUrl: string): string {
  try {
    return new URL(canonicalUrl).origin
  } catch {
    return CANONICAL_ORIGIN
  }
}

function pageOrigin(url: URL): string {
  const host = url.hostname.toLowerCase()
  if (host === 'localhost' || host === '127.0.0.1') return url.origin
  return CANONICAL_ORIGIN
}

function navHtml(): string {
  const links = NAV.map(
    (item) => `<a href="${escapeHtml(item.href)}">${escapeHtml(item.label)}</a>`,
  ).join(' ')
  return `<nav aria-label="Primary">${links}</nav>`
}

function pageMarkup(heading: string, inner: string): string {
  return `${navHtml()}<main><h1>${escapeHtml(heading)}</h1>${inner}</main>`
}

function articleList(rows: { title: string; category: string; slug: string }[]): string {
  if (rows.length === 0) return '<p>No stories published yet.</p>'
  const items = rows
    .map((row) => {
      const href = articlePublicPath(row.category, row.slug)
      return `<li><a href="${escapeHtml(href)}">${escapeHtml(row.title)}</a></li>`
    })
    .join('')
  return `<ul>${items}</ul>`
}

function replaceMeta(html: string, attr: 'name' | 'property', key: string, content: string): string {
  const tag = `<meta ${attr}="${key}" content="${escapeHtml(content)}" />`
  const pattern = new RegExp(`<meta\\s+${attr}="${key}"\\s+content="[^"]*"\\s*/?>`, 'i')
  if (pattern.test(html)) return html.replace(pattern, tag)
  return html.replace('</head>', `${tag}\n</head>`)
}

export function applyPrerender(html: string, doc: PrerenderDoc): string {
  let next = html.replace(/<title>[\s\S]*?<\/title>/i, `<title>${escapeHtml(doc.documentTitle)}</title>`)
  next = replaceMeta(next, 'name', 'description', doc.description)
  next = replaceMeta(next, 'property', 'og:title', doc.documentTitle)
  next = replaceMeta(next, 'property', 'og:description', doc.description)
  next = replaceMeta(next, 'property', 'og:url', doc.canonicalUrl)
  next = replaceMeta(next, 'property', 'og:type', doc.type)
  next = replaceMeta(next, 'name', 'twitter:title', doc.documentTitle)
  next = replaceMeta(next, 'name', 'twitter:description', doc.description)
  if (doc.image) {
    next = replaceMeta(next, 'property', 'og:image', doc.image)
    next = replaceMeta(next, 'name', 'twitter:image', doc.image)
    next = replaceMeta(next, 'name', 'twitter:card', 'summary_large_image')
    const preload = `<link rel="preload" as="image" href="${escapeHtml(doc.image)}" fetchpriority="high" />`
    if (!next.includes('rel="preload" as="image"')) next = next.replace('</head>', `${preload}\n</head>`)
  }
  if (doc.robots) next = replaceMeta(next, 'name', 'robots', doc.robots)
  if (doc.breadcrumbs && doc.breadcrumbs.length > 0) {
    const data = {
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: doc.breadcrumbs.map((crumb, index) => ({
        '@type': 'ListItem',
        position: index + 1,
        name: crumb.name,
        item: crumb.href.startsWith('http') ? crumb.href : `${pageOriginFromCanonical(doc.canonicalUrl)}${crumb.href}`,
      })),
    }
    const payload = JSON.stringify(data).replace(/</g, '\\u003c')
    next = next.replace('</head>', `<script type="application/ld+json">${payload}</script>\n</head>`)
  }
  const canonical = `<link rel="canonical" href="${escapeHtml(doc.canonicalUrl)}" />`
  if (/<link[^>]*rel="canonical"[^>]*>/i.test(next)) {
    next = next.replace(/<link[^>]*rel="canonical"[^>]*>/i, canonical)
  } else {
    next = next.replace('</head>', `${canonical}\n</head>`)
  }
  // Visitors with JavaScript see the React app. Crawlers that skip JavaScript still get this HTML.
  const boot = `<style>.tfs-static{font-family:Georgia,serif;max-width:42rem;margin:2rem auto;padding:0 1rem;line-height:1.55}.tfs-static nav{display:flex;flex-wrap:wrap;gap:.75rem;margin-bottom:1.5rem}.tfs-static img{max-width:100%;height:auto}.js .tfs-static{display:none}</style><script>document.documentElement.classList.add('js')</script>`
  if (!next.includes('tfs-static{')) next = next.replace('</head>', `${boot}\n</head>`)
  const root = `<div id="root"><div class="tfs-static">${doc.markup}</div></div>`
  if (/<div id="root">\s*<\/div>/.test(next)) {
    return next.replace(/<div id="root">\s*<\/div>/, root)
  }
  return next.replace('<div id="root"></div>', root)
}

async function latestArticles(env: Env, category?: string) {
  const sql = category
    ? `SELECT title, category, slug FROM articles WHERE status = 'published' AND category = ? ORDER BY published_at DESC LIMIT 20`
    : `SELECT title, category, slug FROM articles WHERE status = 'published' ORDER BY published_at DESC LIMIT 20`
  const stmt = env.DB.prepare(sql)
  const bound = category ? stmt.bind(category) : stmt
  const rows = await bound.all<{ title: string; category: string; slug: string }>()
  return rows.results ?? []
}

function pillarDocument(view: PillarView, canonicalUrl: string): PrerenderDoc {
  const links = (view.links ?? []).map((link) => `<a href="${escapeHtml(link.href)}">${escapeHtml(link.label)}</a>`).join(' ')
  const stories = (view.stories ?? [])
    .map((story) => `<li><a href="${escapeHtml(story.href)}">${escapeHtml(story.title)}</a></li>`)
    .join('')
  const items = (view.items ?? [])
    .map((item) => `<li><a href="${escapeHtml(item.href)}">${escapeHtml(item.label)}</a> ${escapeHtml(item.detail)}</li>`)
    .join('')
  const events = (view.events ?? [])
    .map((event) => `<li>${event.href ? `<a href="${escapeHtml(event.href)}">${escapeHtml(event.name)}</a>` : escapeHtml(event.name)} ${escapeHtml(event.detail)}</li>`)
    .join('')
  const tables = (view.tables ?? [])
    .map((table) => {
      const rows = table.rows
        .map((row) => `<li>${row.href ? `<a href="${escapeHtml(row.href)}">${escapeHtml(row.name)}</a>` : escapeHtml(row.name)} ${escapeHtml(row.detail)} ${escapeHtml(row.points)}</li>`)
        .join('')
      return `<section><h2>${escapeHtml(table.heading)}</h2><ol>${rows}</ol></section>`
    })
    .join('')
  const inner = `${view.intro ? `<p>${escapeHtml(view.intro)}</p>` : ''}${links ? `<p>${links}</p>` : ''}${stories ? `<ul>${stories}</ul>` : ''}${items ? `<ul>${items}</ul>` : ''}${events ? `<ul>${events}</ul>` : ''}${tables}`
  return {
    documentTitle: documentTitle(view.title),
    heading: view.title,
    description: metaDescription(view.description),
    canonicalUrl,
    markup: pageMarkup(view.title, inner),
    type: 'website',
    breadcrumbs: view.crumbs,
  }
}

export async function buildDocument(
  env: Env,
  url: URL,
  status: number,
  ctx?: Pick<ExecutionContext, 'waitUntil'>,
): Promise<PrerenderDoc> {
  const path = normalizePath(url.pathname)
  const canonicalUrl = `${pageOrigin(url)}${path === '/' ? '/' : path}`
  const preview = url.searchParams.get('preview') === 'true'

  if (status === 404) {
    return {
      documentTitle: documentTitle('Page not found'),
      heading: 'Page not found',
      description: metaDescription('This page is not on The Fastest Sector.'),
      canonicalUrl,
      markup: pageMarkup('Page not found', '<p>The page you requested is not here.</p>'),
      type: 'website',
      robots: 'noindex',
    }
  }

  if (path === '/admin' || path.startsWith('/admin/')) {
    return {
      documentTitle: documentTitle('Admin'),
      heading: 'Admin',
      description: metaDescription('Sign in to The Fastest Sector.'),
      canonicalUrl,
      markup: pageMarkup('Admin', '<p>Sign in to manage The Fastest Sector.</p>'),
      type: 'website',
      robots: 'noindex, nofollow',
    }
  }

  const route = shellDecision(path)
  if (route.type === 'article') {
    const row = await env.DB.prepare(ARTICLE_PRERENDER_BY_SLUG)
      .bind(route.slug.toLowerCase())
      .first<{
        title: string
        excerpt: string
        content: string
        category: string
        slug: string
        author: string
        published_at: number | null
        status: string
        featured_image: string
      }>()
    if (row && (row.status === 'published' || preview)) {
      const origin = pageOrigin(url)
      const image = absoluteUrl(origin, wordpressDisplayUrl(row.featured_image || ''))
      const description = metaDescription(row.excerpt || row.title)
      const published = row.published_at ? new Date(row.published_at).toISOString() : ''
      const byline = [row.author, published ? published.slice(0, 10) : ''].filter(Boolean).join(' · ')
      const hero = image
        ? `<img src="${escapeHtml(image)}" alt="${escapeHtml(row.title)}" width="1280" height="720" fetchpriority="high" decoding="async" />`
        : ''
      const inner = `${hero}${byline ? `<p>${escapeHtml(byline)}</p>` : ''}${
        row.excerpt ? `<p>${escapeHtml(row.excerpt)}</p>` : ''
      }<article>${prepareContentHtml(sanitizeArticleHtml(row.content || ''), row.title)}</article>`
      return {
        documentTitle: documentTitle(row.title),
        heading: row.title,
        description,
        canonicalUrl: `${origin}${articlePublicPath(row.category, row.slug)}`,
        markup: pageMarkup(row.title, inner),
        type: 'article',
        image: image || undefined,
        breadcrumbs: [
          { name: 'Home', href: '/' },
          {
            name: CATEGORY_LABELS[row.category] || row.category,
            href: isSeriesPillar(row.category) ? `/${row.category}` : `/category/${row.category}`,
          },
          { name: row.title, href: articlePublicPath(row.category, row.slug) },
        ],
        robots: preview ? 'noindex, nofollow' : undefined,
      }
    }
  }

  if (path === '/' || path === '/category/news') {
    const copy = path === '/' ? STATIC_PAGES['/'] : { title: 'News', description: CATEGORY_TAGLINES.news }
    const stories = await latestArticles(env)
    return {
      documentTitle: documentTitle(copy.title),
      heading: copy.title,
      description: metaDescription(copy.description),
      canonicalUrl,
      markup: pageMarkup(copy.title, `<p>${escapeHtml(copy.description)}</p>${articleList(stories)}`),
      type: 'website',
    }
  }

  const category = path.match(/^\/category\/([^/]+)$/)
  if (category) {
    const key = category[1].toLowerCase()
    const title = CATEGORY_LABELS[key] || 'Category'
    const blurb = CATEGORY_TAGLINES[key] || `Stories filed under ${title}.`
    const stories = await latestArticles(env, key === 'news' ? undefined : key)
    return {
      documentTitle: documentTitle(title),
      heading: title,
      description: metaDescription(blurb),
      canonicalUrl,
      markup: pageMarkup(title, `<p>${escapeHtml(blurb)}</p>${articleList(stories)}`),
      type: 'website',
    }
  }

  const author = path.match(/^\/author\/([^/]+)$/)
  if (author) {
    const row = await env.DB.prepare(`SELECT name, bio FROM authors WHERE id = ? LIMIT 1`)
      .bind(decodeURIComponent(author[1]))
      .first<{ name: string; bio: string }>()
    const title = row?.name || 'Author'
    return {
      documentTitle: documentTitle(title),
      heading: title,
      description: metaDescription(row?.bio || `Articles by ${title}.`),
      canonicalUrl,
      markup: pageMarkup(title, row?.bio ? `<p>${escapeHtml(row.bio)}</p>` : '<p>Articles by this author.</p>'),
      type: 'website',
    }
  }

  const team = path.match(/^\/team\/([^/]+)$/)
  if (team) {
    const row = await env.DB.prepare(
      `SELECT name, role_title, bio FROM team_page_members WHERE id = ? LIMIT 1`,
    )
      .bind(decodeURIComponent(team[1]))
      .first<{ name: string; role_title: string; bio: string }>()
    const title = row?.name || 'Team'
    const description = metaDescription(row?.role_title || row?.bio || 'The Fastest Sector team.')
    return {
      documentTitle: documentTitle(title),
      heading: title,
      description,
      canonicalUrl,
      markup: pageMarkup(
        title,
        `${row?.role_title ? `<p>${escapeHtml(row.role_title)}</p>` : ''}${row?.bio ? `<p>${escapeHtml(row.bio)}</p>` : ''}`,
      ),
      type: 'website',
    }
  }

  const quiz = path.match(/^\/quiz\/([^/]+)$/)
  if (quiz) {
    const row = await env.DB.prepare(
      `SELECT title, description FROM quizzes WHERE slug = ? COLLATE NOCASE LIMIT 1`,
    )
      .bind(decodeURIComponent(quiz[1]))
      .first<{ title: string; description: string }>()
    const title = row?.title || 'Quiz'
    const description = row?.description || 'A motorsport quiz from The Fastest Sector.'
    return {
      documentTitle: documentTitle(title),
      heading: title,
      description: metaDescription(description),
      canonicalUrl,
      markup: pageMarkup(title, `<p>${escapeHtml(description)}</p>`),
      type: 'website',
    }
  }

  const game = path.match(/^\/games\/([^/]+)$/)
  if (game) {
    const found = GAMES.find((item) => item.id === game[1])
    if (found) {
      return {
        documentTitle: documentTitle(found.title),
        heading: found.title,
        description: metaDescription(found.description),
        canonicalUrl,
        markup: pageMarkup(found.title, `<p>${escapeHtml(found.description)}</p>`),
        type: 'website',
      }
    }
  }

  const pollPage = path.match(/^\/interactive\/(polls|predictions)\/([^/]+)$/)
  if (pollPage) {
    await ensurePollTables(env)
    const row = await env.DB.prepare(
      `SELECT title, description FROM polls WHERE slug = ? AND status = 'published' LIMIT 1`,
    )
      .bind(decodeURIComponent(pollPage[2]))
      .first<{ title: string; description: string }>()
    const fallback = pollPage[1] === 'predictions' ? 'Prediction' : 'Fan poll'
    const title = row?.title || fallback
    const description = row?.description || 'Cast your vote and see what other fans think.'
    return {
      documentTitle: documentTitle(title),
      heading: title,
      description: metaDescription(description),
      canonicalUrl,
      markup: pageMarkup(title, `<p>${escapeHtml(description)}</p>`),
      type: 'website',
    }
  }

  const interactive = path.match(/^\/interactive\/([^/]+)$/)
  if (interactive) {
    const found = interactiveSection(interactive[1])
    if (found) {
      return {
        documentTitle: documentTitle(found.title),
        heading: found.title,
        description: metaDescription(found.description),
        canonicalUrl,
        markup: pageMarkup(found.title, `<p>${escapeHtml(found.description)}</p>`),
        type: 'website',
      }
    }
  }

  if (isPillarPath(path) || /^\/circuits\/[^/]+$/.test(path)) {
    const view = await cachedResolvePillar(env, path, ctx)
    if (!view) {
      return {
        documentTitle: documentTitle('Page not found'),
        heading: 'Page not found',
        description: metaDescription('This page is not on The Fastest Sector.'),
        canonicalUrl,
        markup: pageMarkup('Page not found', '<p>The page you requested is not here.</p>'),
        type: 'website',
        robots: 'noindex',
        httpStatus: 404,
      }
    }
    return pillarDocument(view, canonicalUrl)
  }

  const known = STATIC_PAGES[path]
  const title = known?.title || 'The Fastest Sector'
  const blurb = known?.description || 'Home of quick, quirky and reliable motorsport content. Created by women, for everyone.'
  return {
    documentTitle: documentTitle(title),
    heading: title,
    description: metaDescription(blurb),
    canonicalUrl,
    markup: pageMarkup(title, `<p>${escapeHtml(blurb)}</p>`),
    type: 'website',
  }
}

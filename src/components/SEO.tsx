import { useEffect } from 'react'
import { useLocation } from 'react-router-dom'
import { documentTitle, metaDescription } from '../lib/seoText'

interface SEOProps {
  title?: string
  description?: string
  image?: string
  type?: 'website' | 'article'
  article?: {
    author?: string
    publishedTime?: string
    tags?: string[]
  }
  breadcrumbs?: { name: string; href: string }[]
}

const SITE_NAME = 'The Fastest Sector'
const DEFAULT_DESC = 'Home of quick, quirky and reliable motorsport content. Created by women, for everyone.'
const PRODUCTION_BASE = 'https://thefastestsector.com'

function resolveBaseUrl(): string {
  if (typeof window === 'undefined') return PRODUCTION_BASE
  const host = window.location.hostname
  if (host === 'thefastestsector.com' || host === 'www.thefastestsector.com' || host === 'localhost') {
    return host === 'localhost' ? window.location.origin : PRODUCTION_BASE
  }
  // Preview / workers.dev: use the live origin so shares and canonical match the page
  return window.location.origin
}

function setMeta(property: string, content: string) {
  let el = document.querySelector(`meta[property="${property}"], meta[name="${property}"]`) as HTMLMetaElement | null
  if (!el) {
    el = document.createElement('meta')
    if (property.startsWith('og:') || property.startsWith('article:')) {
      el.setAttribute('property', property)
    } else {
      el.setAttribute('name', property)
    }
    document.head.appendChild(el)
  }
  el.setAttribute('content', content)
}

function setJsonLd(data: object) {
  const id = 'jsonld-seo'
  let el = document.getElementById(id) as HTMLScriptElement | null
  if (!el) {
    el = document.createElement('script')
    el.id = id
    el.type = 'application/ld+json'
    document.head.appendChild(el)
  }
  el.textContent = JSON.stringify(data)
}

function setBreadcrumbJsonLd(crumbs: { name: string; href: string }[] | undefined, baseUrl: string) {
  const id = 'jsonld-breadcrumb'
  const existing = document.getElementById(id)
  if (!crumbs || crumbs.length === 0) {
    existing?.remove()
    return
  }
  let el = existing as HTMLScriptElement | null
  if (!el) {
    el = document.createElement('script')
    el.id = id
    el.type = 'application/ld+json'
    document.head.appendChild(el)
  }
  el.textContent = JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: crumbs.map((crumb, index) => ({
      '@type': 'ListItem',
      position: index + 1,
      name: crumb.name,
      item: crumb.href.startsWith('http') ? crumb.href : `${baseUrl}${crumb.href}`,
    })),
  })
}

function setCanonical(url: string) {
  let el = document.querySelector('link[rel="canonical"]') as HTMLLinkElement | null
  if (!el) {
    el = document.createElement('link')
    el.rel = 'canonical'
    document.head.appendChild(el)
  }
  el.href = url
}

export default function SEO({ title, description, image, type = 'website', article, breadcrumbs }: SEOProps) {
  const location = useLocation()

  useEffect(() => {
    const baseUrl = resolveBaseUrl()
    const pageTitle = documentTitle(title)
    const pageDesc = metaDescription(description, DEFAULT_DESC)
    const pageUrl = `${baseUrl}${location.pathname}`
    const pageImage = image
      ? image.startsWith('http')
        ? image
        : `${baseUrl}${image.startsWith('/') ? '' : '/'}${image}`
      : `${PRODUCTION_BASE}/og-default.jpg`

    document.title = pageTitle

    setMeta('description', pageDesc)
    setMeta('robots', 'index, follow')

    setMeta('og:title', pageTitle)
    setMeta('og:description', pageDesc)
    setMeta('og:url', pageUrl)
    setMeta('og:image', pageImage)
    setMeta('og:type', type === 'article' ? 'article' : 'website')
    setMeta('og:site_name', SITE_NAME)
    setMeta('og:locale', 'en_US')

    setMeta('twitter:card', image ? 'summary_large_image' : 'summary')
    setMeta('twitter:title', pageTitle)
    setMeta('twitter:description', pageDesc)
    setMeta('twitter:image', pageImage)

    setCanonical(pageUrl)

    if (article) {
      if (article.author) setMeta('article:author', article.author)
      if (article.publishedTime) setMeta('article:published_time', article.publishedTime)
      article.tags?.forEach((tag, i) => setMeta(`article:tag:${i}`, tag))
    }

    const jsonLd: Record<string, unknown> = type === 'article'
      ? {
          '@context': 'https://schema.org',
          '@type': 'NewsArticle',
          headline: pageTitle,
          description: pageDesc,
          image: pageImage,
          url: pageUrl,
          datePublished: article?.publishedTime,
          author: article?.author ? { '@type': 'Person', name: article.author } : undefined,
          publisher: {
            '@type': 'Organization',
            name: SITE_NAME,
            url: PRODUCTION_BASE,
          },
        }
      : {
          '@context': 'https://schema.org',
          '@type': 'WebSite',
          name: SITE_NAME,
          description: pageDesc,
          url: baseUrl,
        }

    setJsonLd(jsonLd)
    setBreadcrumbJsonLd(breadcrumbs, baseUrl)
  }, [title, description, image, type, article, location.pathname, breadcrumbs])

  return null
}

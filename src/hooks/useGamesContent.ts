import { useEffect, useState } from 'react'
import { api } from '../lib/api'
import {
  defaultGamesContent,
  sanitizeGamesContent,
  type GamesContent,
} from '../data/gameContent'

let cached: GamesContent | null = null
let pending: Promise<GamesContent> | null = null

export function loadGamesContent(): Promise<GamesContent> {
  if (cached) return Promise.resolve(cached)
  if (!pending) {
    pending = api<{ content: unknown }>('/api/games')
      .then((data) => {
        cached = sanitizeGamesContent(data.content)
        return cached
      })
      .catch(() => defaultGamesContent())
      .finally(() => {
        pending = null
      })
  }
  return pending
}

export async function saveGamesContent(content: GamesContent): Promise<GamesContent> {
  const data = await api<{ content: unknown }>('/api/games', {
    method: 'PUT',
    body: JSON.stringify(content),
  })
  cached = sanitizeGamesContent(data.content)
  return cached
}

export function useGamesContent() {
  const [content, setContent] = useState<GamesContent>(() => cached ?? defaultGamesContent())
  const [loading, setLoading] = useState(!cached)

  useEffect(() => {
    let cancelled = false
    void loadGamesContent().then((next) => {
      if (cancelled) return
      setContent(next)
      setLoading(false)
    })
    return () => {
      cancelled = true
    }
  }, [])

  return { content, loading }
}

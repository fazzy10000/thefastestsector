import { useEffect, useMemo, useState } from 'react'
import { format, formatDistanceToNow } from 'date-fns'
import { Check, ExternalLink, Inbox, Mail, Shield, Trash2 } from 'lucide-react'
import { api } from '../../lib/api'
import { useAuth } from '../../hooks/useAuth'

type Application = {
  id: string
  firstName: string
  lastName: string
  email: string
  instagram: string
  role: string
  why: string
  portfolioUrl: string
  status: string
  createdAt: number
}

type Filter = 'all' | 'new' | 'reviewed'

function roleLabel(role: string): string {
  if (role === 'writer') return 'Writer'
  if (role === 'creator') return 'Creator'
  if (role.startsWith('suggest:')) return role.slice('suggest:'.length).trim() || 'Suggested role'
  return role
}

function roleTone(role: string): string {
  if (role === 'writer') return 'bg-primary/10 text-primary'
  if (role === 'creator') return 'bg-sky-500/10 text-sky-700 dark:text-sky-300'
  return 'bg-amber-500/10 text-amber-800 dark:text-amber-200'
}

function initials(first: string, last: string): string {
  return `${first.charAt(0)}${last.charAt(0)}`.toUpperCase()
}

function portfolioLinks(raw: string): string[] {
  return raw
    .split(/[\s,]+/)
    .map((part) => part.trim())
    .filter((part) => /^https?:\/\//i.test(part))
}

type Brand = 'instagram' | 'linkedin' | 'medium' | 'canva' | 'youtube' | 'x' | 'github' | 'tiktok' | 'web'

function destination(href: string): { name: string; brand: Brand } {
  try {
    const host = new URL(href).hostname.replace(/^www\./, '')
    if (host.includes('instagram')) return { name: 'Instagram', brand: 'instagram' }
    if (host.includes('linkedin')) return { name: 'LinkedIn', brand: 'linkedin' }
    if (host.includes('medium')) return { name: 'Medium', brand: 'medium' }
    if (host.includes('canva')) return { name: 'Canva', brand: 'canva' }
    if (host.includes('youtu')) return { name: 'YouTube', brand: 'youtube' }
    if (host === 'x.com' || host.includes('twitter')) return { name: 'X', brand: 'x' }
    if (host.includes('github')) return { name: 'GitHub', brand: 'github' }
    if (host.includes('tiktok')) return { name: 'TikTok', brand: 'tiktok' }
    return { name: host, brand: 'web' }
  } catch {
    return { name: 'Link', brand: 'web' }
  }
}

function BrandMark({ brand }: { brand: Brand }) {
  const glyph = 'w-3.5 h-3.5'
  if (brand === 'instagram') {
    return (
      <span className="w-5 h-5 rounded-md bg-gradient-to-br from-[#f9ce34] via-[#ee2a7b] to-[#6228d7] text-white flex items-center justify-center shrink-0" aria-hidden>
        <svg viewBox="0 0 24 24" className={glyph} fill="none" stroke="currentColor" strokeWidth="2">
          <rect x="3" y="3" width="18" height="18" rx="5" />
          <circle cx="12" cy="12" r="4" />
          <circle cx="17.5" cy="6.5" r="1" fill="currentColor" stroke="none" />
        </svg>
      </span>
    )
  }
  if (brand === 'linkedin') {
    return (
      <span className="w-5 h-5 rounded-md bg-[#0a66c2] text-white flex items-center justify-center shrink-0" aria-hidden>
        <svg viewBox="0 0 24 24" className={glyph} fill="currentColor">
          <path d="M6.5 9H4V20h2.5V9zM5.2 4A1.6 1.6 0 1 0 5.2 7.2 1.6 1.6 0 0 0 5.2 4zM20 20h-2.5v-5.6c0-1.6-.6-2.6-2-2.6-1 0-1.6.7-1.9 1.4-.1.2-.1.6-.1.9V20H11V9h2.4v1.5c.4-.7 1.3-1.8 3.2-1.8 2.3 0 4 1.5 4 4.8V20z" />
        </svg>
      </span>
    )
  }
  if (brand === 'medium') {
    return (
      <span className="w-5 h-5 rounded-md bg-black text-white flex items-center justify-center shrink-0" aria-hidden>
        <svg viewBox="0 0 24 24" className={glyph} fill="currentColor">
          <ellipse cx="6" cy="12" rx="4" ry="5.5" />
          <ellipse cx="14" cy="12" rx="2.2" ry="5" />
          <ellipse cx="19.2" cy="12" rx="1" ry="4.4" />
        </svg>
      </span>
    )
  }
  if (brand === 'canva') {
    return (
      <span className="w-5 h-5 rounded-md bg-[#7d2ae8] text-white text-[11px] font-black flex items-center justify-center shrink-0" aria-hidden>
        C
      </span>
    )
  }
  if (brand === 'youtube') {
    return (
      <span className="w-5 h-5 rounded-md bg-[#ff0033] text-white flex items-center justify-center shrink-0" aria-hidden>
        <svg viewBox="0 0 24 24" className={glyph} fill="currentColor">
          <path d="M22 12.2s0-3.2-.4-4.6c-.2-.9-.9-1.6-1.8-1.8C18.2 5.4 12 5.4 12 5.4s-6.2 0-7.8.4c-.9.2-1.6.9-1.8 1.8C2 9 2 12.2 2 12.2s0 3.2.4 4.6c.2.9.9 1.6 1.8 1.8 1.6.4 7.8.4 7.8.4s6.2 0 7.8-.4c.9-.2 1.6-.9 1.8-1.8.4-1.4.4-4.6.4-4.6zM10 15.5v-6.6l5.2 3.3-5.2 3.3z" />
        </svg>
      </span>
    )
  }
  if (brand === 'x') {
    return (
      <span className="w-5 h-5 rounded-md bg-black text-white flex items-center justify-center shrink-0" aria-hidden>
        <svg viewBox="0 0 24 24" className="w-3 h-3" fill="currentColor">
          <path d="M14.7 10.3 21.4 3h-1.6l-5.8 6.4L9.2 3H3.4l7 9.7L3.4 21h1.6l6.2-6.8 4.9 6.8h5.8l-7.2-10.7zm-2.2 2.4-.7-1-5.7-7.7h2.4l4.6 6.2.7 1 6 8.1h-2.4l-4.9-6.6z" />
        </svg>
      </span>
    )
  }
  if (brand === 'github') {
    return (
      <span className="w-5 h-5 rounded-md bg-[#24292f] text-white flex items-center justify-center shrink-0" aria-hidden>
        <svg viewBox="0 0 24 24" className={glyph} fill="currentColor">
          <path d="M12 2a10 10 0 0 0-3.2 19.5c.5.1.7-.2.7-.5v-1.7c-2.8.6-3.4-1.2-3.4-1.2-.4-1.1-1.1-1.4-1.1-1.4-.9-.6.1-.6.1-.6 1 .1 1.5 1 1.5 1 .9 1.5 2.3 1.1 2.9.8.1-.6.4-1.1.6-1.3-2.2-.3-4.6-1.1-4.6-5a3.9 3.9 0 0 1 1-2.7 3.6 3.6 0 0 1 .1-2.6s.8-.3 2.8 1a9.6 9.6 0 0 1 5 0c2-1.3 2.8-1 2.8-1a3.6 3.6 0 0 1 .1 2.6 3.9 3.9 0 0 1 1 2.7c0 3.9-2.3 4.7-4.6 5 .4.3.7.9.7 1.9v2.8c0 .3.2.6.7.5A10 10 0 0 0 12 2z" />
        </svg>
      </span>
    )
  }
  if (brand === 'tiktok') {
    return (
      <span className="w-5 h-5 rounded-md bg-black text-white flex items-center justify-center shrink-0" aria-hidden>
        <svg viewBox="0 0 24 24" className={glyph} fill="currentColor">
          <path d="M14 4c.4 2.4 1.8 4 4.2 4.3v2.2c-1.5 0-2.8-.5-4-1.3v5.6a5.8 5.8 0 1 1-5-5.7v2.4a3.4 3.4 0 1 0 2.6 3.3V4H14z" />
        </svg>
      </span>
    )
  }
  return (
    <span className="w-5 h-5 rounded-md bg-gray-200 dark:bg-white/10 text-gray-600 dark:text-white flex items-center justify-center shrink-0" aria-hidden>
      <ExternalLink className="w-3 h-3" />
    </span>
  )
}

function instagramHref(handle: string): string | null {
  const name = handle.replace(/^@/, '').trim()
  if (!name || /\s/.test(name)) return null
  return `https://instagram.com/${encodeURIComponent(name)}`
}

export default function ApplicationsPage() {
  const { can } = useAuth()
  const [applications, setApplications] = useState<Application[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [filter, setFilter] = useState<Filter>('all')
  const [selectedId, setSelectedId] = useState('')
  const [savingId, setSavingId] = useState('')

  useEffect(() => {
    if (!can('manage_users')) {
      setLoading(false)
      return
    }
    let cancelled = false
    api<{ applications: Application[] }>('/api/join')
      .then((data) => {
        if (cancelled) return
        setApplications(data.applications)
        const firstNew = data.applications.find((row) => row.status === 'new')
        setSelectedId((firstNew ?? data.applications[0])?.id || '')
      })
      .catch(() => {
        if (!cancelled) setError('Could not load applications.')
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [can])

  const counts = useMemo(
    () => ({
      all: applications.length,
      fresh: applications.filter((row) => row.status === 'new').length,
      reviewed: applications.filter((row) => row.status !== 'new').length,
    }),
    [applications],
  )

  const visible = applications.filter((row) => {
    if (filter === 'new') return row.status === 'new'
    if (filter === 'reviewed') return row.status !== 'new'
    return true
  })

  const selected = visible.find((row) => row.id === selectedId) ?? visible[0] ?? null

  const mark = async (id: string, status: 'new' | 'reviewed') => {
    const previous = applications
    setSavingId(id)
    setError('')
    setApplications((rows) => rows.map((row) => (row.id === id ? { ...row, status } : row)))
    try {
      await api(`/api/join/${id}`, { method: 'PATCH', body: JSON.stringify({ status }) })
    } catch {
      setApplications(previous)
      setError('Could not update that application.')
    } finally {
      setSavingId('')
    }
  }

  const remove = async (row: Application) => {
    if (row.status !== 'reviewed') return
    const name = `${row.firstName} ${row.lastName}`.trim()
    if (!confirm(`Delete ${name}'s application? This cannot be undone.`)) return
    const previous = applications
    setSavingId(row.id)
    setError('')
    setApplications((rows) => rows.filter((item) => item.id !== row.id))
    try {
      await api(`/api/join/${row.id}`, { method: 'DELETE' })
    } catch {
      setApplications(previous)
      setSelectedId(row.id)
      setError('Could not delete that application.')
    } finally {
      setSavingId('')
    }
  }

  if (!can('manage_users')) {
    return (
      <div className="text-center py-16">
        <Shield className="w-12 h-12 text-gray-300 mx-auto mb-4" />
        <h2 className="text-lg font-semibold text-gray-700 dark:text-white">Access Restricted</h2>
        <p className="text-sm text-gray-400 mt-1">Only admins can read join applications.</p>
      </div>
    )
  }

  return (
    <div className="max-w-6xl">
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-gray-900 dark:text-white">Applications</h1>
        <p className="text-gray-500 dark:text-white/60 text-sm mt-1">
          People who asked to join through the public Join page.
        </p>
      </div>

      <div className="grid grid-cols-3 gap-3 mb-5">
        <Stat label="New" value={counts.fresh} accent />
        <Stat label="Reviewed" value={counts.reviewed} />
        <Stat label="Total" value={counts.all} />
      </div>

      {error ? (
        <p className="mb-4 text-sm text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-500/10 border border-red-100 dark:border-red-500/20 rounded-lg px-3 py-2">
          {error}
        </p>
      ) : null}

      {loading ? (
        <div className="grid lg:grid-cols-[300px_1fr] gap-4">
          <div className="h-80 rounded-2xl bg-white dark:bg-white/5 border border-gray-200 dark:border-white/10 animate-pulse" />
          <div className="h-80 rounded-2xl bg-white dark:bg-white/5 border border-gray-200 dark:border-white/10 animate-pulse" />
        </div>
      ) : applications.length === 0 ? (
        <div className="bg-white dark:bg-white/5 rounded-2xl border border-gray-200 dark:border-white/10 p-14 text-center">
          <div className="w-12 h-12 rounded-2xl bg-primary/10 text-primary flex items-center justify-center mx-auto mb-4">
            <Inbox className="w-6 h-6" />
          </div>
          <p className="font-semibold text-gray-900 dark:text-white">No applications yet</p>
          <p className="text-sm text-gray-500 dark:text-white/50 mt-1">New Join form submissions will show up here.</p>
        </div>
      ) : (
        <div className="grid lg:grid-cols-[300px_1fr] gap-4 items-start">
          <aside className="bg-white dark:bg-white/5 rounded-2xl border border-gray-200 dark:border-white/10 overflow-hidden">
            <div className="flex gap-1 p-2 border-b border-gray-100 dark:border-white/10">
              {(
                [
                  ['all', 'All', counts.all],
                  ['new', 'New', counts.fresh],
                  ['reviewed', 'Reviewed', counts.reviewed],
                ] as const
              ).map(([key, label, count]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setFilter(key)}
                  className={`flex-1 rounded-lg px-2 py-1.5 text-xs font-semibold transition-colors ${
                    filter === key
                      ? 'bg-gray-900 text-white dark:bg-white dark:text-gray-900'
                      : 'text-gray-500 hover:bg-gray-50 dark:text-white/50 dark:hover:bg-white/5'
                  }`}
                >
                  {label}
                  <span className="ml-1 opacity-70">{count}</span>
                </button>
              ))}
            </div>
            {visible.length === 0 ? (
              <p className="px-4 py-10 text-center text-sm text-gray-400">Nothing in this filter.</p>
            ) : (
              <ul className="max-h-[32rem] overflow-y-auto">
                {visible.map((row) => {
                  const active = selected?.id === row.id
                  return (
                    <li key={row.id}>
                      <button
                        type="button"
                        onClick={() => setSelectedId(row.id)}
                        className={`w-full text-left px-3 py-3 flex gap-3 border-l-2 transition-colors ${
                          active
                            ? 'border-primary bg-primary/5'
                            : 'border-transparent hover:bg-gray-50 dark:hover:bg-white/5'
                        }`}
                      >
                        <span className="w-9 h-9 rounded-full bg-gray-900 text-white dark:bg-white dark:text-gray-900 text-xs font-bold flex items-center justify-center shrink-0">
                          {initials(row.firstName, row.lastName)}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="flex items-center gap-2">
                            <span className="font-semibold text-sm text-gray-900 dark:text-white truncate">
                              {row.firstName} {row.lastName}
                            </span>
                            {row.status === 'new' ? (
                              <span className="w-1.5 h-1.5 rounded-full bg-primary shrink-0" />
                            ) : null}
                          </span>
                          <span className="block text-xs text-gray-400 truncate mt-0.5">
                            {roleLabel(row.role)} · {formatDistanceToNow(new Date(row.createdAt), { addSuffix: true })}
                          </span>
                        </span>
                      </button>
                    </li>
                  )
                })}
              </ul>
            )}
          </aside>

          {selected ? (
            <ApplicationDetail
              row={selected}
              saving={savingId === selected.id}
              onMark={mark}
              onDelete={remove}
              onReviewed={(id) =>
                setApplications((rows) =>
                  rows.map((item) => (item.id === id ? { ...item, status: 'reviewed' } : item)),
                )
              }
            />
          ) : null}
        </div>
      )}
    </div>
  )
}

function Stat({ label, value, accent = false }: { label: string; value: number; accent?: boolean }) {
  return (
    <div className="bg-white dark:bg-white/5 rounded-2xl border border-gray-200 dark:border-white/10 px-4 py-3">
      <p className={`text-2xl font-black ${accent ? 'text-primary' : 'text-gray-900 dark:text-white'}`}>{value}</p>
      <p className="text-xs font-medium uppercase tracking-wide text-gray-400 mt-0.5">{label}</p>
    </div>
  )
}

function ApplicationDetail({
  row,
  saving,
  onMark,
  onDelete,
  onReviewed,
}: {
  row: Application
  saving: boolean
  onMark: (id: string, status: 'new' | 'reviewed') => void
  onDelete: (row: Application) => void
  onReviewed: (id: string) => void
}) {
  const links = portfolioLinks(row.portfolioUrl)
  const instagram = instagramHref(row.instagram)
  const nextStatus = row.status === 'new' ? 'reviewed' : 'new'

  return (
    <article className="bg-white dark:bg-white/5 rounded-2xl border border-gray-200 dark:border-white/10 overflow-hidden">
      <div className="p-5 sm:p-6 border-b border-gray-100 dark:border-white/10">
        <div className="flex flex-col sm:flex-row sm:items-start gap-4">
          <span className="w-14 h-14 rounded-2xl bg-gray-900 text-white dark:bg-white dark:text-gray-900 text-lg font-black flex items-center justify-center shrink-0">
            {initials(row.firstName, row.lastName)}
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-xl font-black text-gray-900 dark:text-white">
                {row.firstName} {row.lastName}
              </h2>
              <span className={`text-[11px] font-bold uppercase tracking-wide px-2 py-0.5 rounded-full ${roleTone(row.role)}`}>
                {roleLabel(row.role)}
              </span>
              {row.status === 'new' ? (
                <span className="text-[11px] font-bold uppercase tracking-wide px-2 py-0.5 rounded-full bg-primary text-white">
                  New
                </span>
              ) : (
                <span className="text-[11px] font-bold uppercase tracking-wide px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-700 dark:text-emerald-300">
                  Reviewed
                </span>
              )}
            </div>
            <p className="text-sm text-gray-400 mt-1">
              {format(new Date(row.createdAt), 'd MMM yyyy, HH:mm')}
              <span className="mx-1.5">·</span>
              {formatDistanceToNow(new Date(row.createdAt), { addSuffix: true })}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap gap-2 mt-5">
          <a
            href={`mailto:${row.email}`}
            className="inline-flex items-center gap-2 px-3 py-2 rounded-lg bg-primary text-white text-sm font-semibold hover:bg-primary-dark"
          >
            <Mail className="w-4 h-4" />
            Email
          </a>
          {instagram ? (
            <a
              href={instagram}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-2 px-3 py-2 rounded-lg border border-gray-200 dark:border-white/15 text-sm font-semibold text-gray-700 dark:text-white/80 hover:bg-gray-50 dark:hover:bg-white/10"
            >
              <BrandMark brand="instagram" />
              <span className="leading-tight text-left">
                <span className="block">Instagram</span>
                <span className="block text-[10px] font-medium text-gray-400">
                  {row.instagram.startsWith('@') ? row.instagram : `@${row.instagram}`}
                </span>
              </span>
            </a>
          ) : null}
          <button
            type="button"
            disabled={saving}
            onClick={() => onMark(row.id, nextStatus)}
            className="inline-flex items-center gap-2 px-3 py-2 rounded-lg border border-gray-200 dark:border-white/15 text-sm font-semibold text-gray-700 dark:text-white/80 hover:bg-gray-50 dark:hover:bg-white/10 disabled:opacity-50"
          >
            <Check className="w-4 h-4" />
            {saving ? 'Saving…' : row.status === 'new' ? 'Mark reviewed' : 'Mark new'}
          </button>
          {row.status === 'reviewed' ? (
            <button
              type="button"
              disabled={saving}
              onClick={() => onDelete(row)}
              className="inline-flex items-center gap-2 px-3 py-2 rounded-lg border border-red-200 dark:border-red-500/30 text-sm font-semibold text-red-700 dark:text-red-300 hover:bg-red-50 dark:hover:bg-red-500/10 disabled:opacity-50"
            >
              <Trash2 className="w-4 h-4" />
              Delete
            </button>
          ) : null}
        </div>
        <p className="text-xs text-gray-400 mt-3">{row.email}</p>
      </div>

      <div className="p-5 sm:p-6">
        <h3 className="text-xs font-bold uppercase tracking-wider text-gray-400 mb-3">Why they want to join</h3>
        <p className="text-sm leading-7 text-gray-800 dark:text-white/85 whitespace-pre-wrap">{row.why}</p>

        {links.length > 0 ? (
          <div className="mt-6">
            <h3 className="text-xs font-bold uppercase tracking-wider text-gray-400 mb-3">Portfolio</h3>
            <div className="flex flex-wrap gap-2">
              {links.map((href) => {
                const place = destination(href)
                return (
                  <a
                    key={href}
                    href={href}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-2 px-3 py-2 rounded-lg bg-gray-50 dark:bg-white/5 border border-gray-200 dark:border-white/10 text-sm font-semibold text-gray-800 dark:text-white hover:border-primary/40"
                  >
                    <BrandMark brand={place.brand} />
                    {place.name}
                  </a>
                )
              })}
            </div>
          </div>
        ) : null}

        <ReplyForm row={row} onReviewed={onReviewed} />
      </div>
    </article>
  )
}

function ReplyForm({ row, onReviewed }: { row: Application; onReviewed: (id: string) => void }) {
  const [subject, setSubject] = useState('Your application to The Fastest Sector')
  const [message, setMessage] = useState('')
  const [sending, setSending] = useState<'mail' | 'review' | ''>('')
  const [notice, setNotice] = useState('')
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    setSubject('Your application to The Fastest Sector')
    setMessage('')
    setNotice('')
    setFailed(false)
  }, [row.id])

  const send = async (markReviewed: boolean) => {
    if (!subject.trim() || !message.trim() || sending) return
    setSending(markReviewed ? 'review' : 'mail')
    setNotice('')
    setFailed(false)
    try {
      await api(`/api/join/${row.id}/reply`, {
        method: 'POST',
        body: JSON.stringify({
          subject: subject.trim(),
          message: message.trim(),
          markReviewed,
        }),
      })
      setMessage('')
      if (markReviewed) onReviewed(row.id)
      setNotice(
        markReviewed
          ? `Sent to ${row.email} and marked reviewed`
          : `Sent from The Fastest Sector to ${row.email}`,
      )
    } catch (err) {
      setFailed(true)
      setNotice(err instanceof Error ? err.message : 'Could not send the email.')
    } finally {
      setSending('')
    }
  }

  const busy = sending !== ''
  const empty = !subject.trim() || !message.trim()

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        void send(true)
      }}
      className="mt-8 pt-6 border-t border-gray-100 dark:border-white/10"
    >
      <h3 className="text-xs font-bold uppercase tracking-wider text-gray-400 mb-1">Reply by email</h3>
      <p className="text-sm text-gray-500 dark:text-white/50 mb-4">
        Sends from The Fastest Sector to {row.email}.
      </p>
      <label className="block text-xs font-semibold text-gray-500 mb-1.5" htmlFor="reply-subject">
        Subject
      </label>
      <input
        id="reply-subject"
        value={subject}
        onChange={(event) => setSubject(event.target.value)}
        className="w-full mb-3 px-3 py-2 rounded-lg border border-gray-200 dark:border-white/15 bg-white dark:bg-white/5 text-sm text-gray-900 dark:text-white"
      />
      <label className="block text-xs font-semibold text-gray-500 mb-1.5" htmlFor="reply-message">
        Message
      </label>
      <textarea
        id="reply-message"
        value={message}
        onChange={(event) => setMessage(event.target.value)}
        rows={6}
        placeholder={`Hi ${row.firstName},`}
        className="w-full px-3 py-2 rounded-lg border border-gray-200 dark:border-white/15 bg-white dark:bg-white/5 text-sm text-gray-900 dark:text-white"
      />
      <div className="flex flex-wrap items-center gap-3 mt-3">
        <button
          type="submit"
          disabled={busy || empty}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-primary text-white text-sm font-semibold hover:bg-primary-dark disabled:opacity-50"
        >
          <Mail className="w-4 h-4" />
          {sending === 'review' ? 'Sending…' : 'Send and mark reviewed'}
        </button>
        <button
          type="button"
          disabled={busy || empty}
          onClick={() => void send(false)}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-gray-200 dark:border-white/15 text-sm font-semibold text-gray-700 dark:text-white/80 hover:bg-gray-50 dark:hover:bg-white/10 disabled:opacity-50"
        >
          {sending === 'mail' ? 'Sending…' : 'Send email'}
        </button>
        {notice ? (
          <p className={`text-sm ${failed ? 'text-red-600' : 'text-emerald-700 dark:text-emerald-300'}`}>{notice}</p>
        ) : null}
      </div>
    </form>
  )
}

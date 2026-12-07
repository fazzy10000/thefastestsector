import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { formatDistanceToNow } from 'date-fns'
import { BarChart2, Eye, FileEdit, Pencil, PlusCircle, Trash2 } from 'lucide-react'
import { api } from '../../lib/api'
import { CATEGORY_LABELS, type PollSummary } from '../../lib/types'

export default function PollList() {
  const [list, setList] = useState<PollSummary[]>([])
  const [loading, setLoading] = useState(true)

  const load = async () => {
    setLoading(true)
    try {
      const data = await api<{ polls: PollSummary[] }>('/api/polls')
      setList(data.polls)
    } catch {
      setList([])
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        const data = await api<{ polls: PollSummary[] }>('/api/polls')
        if (!cancelled) setList(data.polls)
      } catch {
        if (!cancelled) setList([])
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [])

  const toggleStatus = async (poll: PollSummary) => {
    const next = poll.status === 'published' ? 'draft' : 'published'
    await api(`/api/polls/${poll.id}`, { method: 'PATCH', body: JSON.stringify({ status: next }) })
    await load()
  }

  const remove = async (poll: PollSummary) => {
    if (!confirm(`Delete “${poll.title}” and its votes?`)) return
    await api(`/api/polls/${poll.id}`, { method: 'DELETE' })
    await load()
  }

  return (
    <div>
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-8">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Polls</h1>
          <p className="text-gray-500 text-sm mt-1">Race-week polls and predictions for fans</p>
        </div>
        <Link
          to="/admin/poll/new"
          className="flex items-center justify-center gap-2 px-4 py-2.5 bg-primary text-white rounded-lg hover:bg-primary-dark transition-colors text-sm font-medium"
        >
          <PlusCircle className="w-4 h-4" />
          New poll
        </Link>
      </div>

      {loading ? (
        <p className="text-gray-500 text-sm">Loading…</p>
      ) : list.length === 0 ? (
        <div className="bg-white rounded-xl border border-gray-200 p-12 text-center">
          <BarChart2 className="w-12 h-12 text-gray-300 mx-auto mb-4" />
          <p className="text-gray-600 mb-4">No polls yet.</p>
          <Link
            to="/admin/poll/new"
            className="inline-flex items-center gap-2 px-4 py-2 bg-primary text-white rounded-lg text-sm font-medium hover:bg-primary-dark"
          >
            <PlusCircle className="w-4 h-4" />
            Create your first poll
          </Link>
        </div>
      ) : (
        <div className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-gray-100 bg-gray-50/80">
                  <th className="text-left py-3 px-4 font-semibold text-gray-700">Title</th>
                  <th className="text-left py-3 px-4 font-semibold text-gray-700 hidden md:table-cell">Kind</th>
                  <th className="text-left py-3 px-4 font-semibold text-gray-700">Status</th>
                  <th className="text-left py-3 px-4 font-semibold text-gray-700 hidden sm:table-cell">Fans</th>
                  <th className="text-left py-3 px-4 font-semibold text-gray-700 hidden lg:table-cell">Updated</th>
                  <th className="text-right py-3 px-4 font-semibold text-gray-700">Actions</th>
                </tr>
              </thead>
              <tbody>
                {list.map((poll) => (
                  <tr key={poll.id} className="border-b border-gray-50 hover:bg-gray-50/50">
                    <td className="py-3 px-4">
                      <div className="font-medium text-gray-900 max-w-[220px] truncate">{poll.title}</div>
                      <div className="text-xs text-gray-400 truncate">
                        {CATEGORY_LABELS[poll.category]} · {poll.slug}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-gray-600 hidden md:table-cell capitalize">{poll.kind}</td>
                    <td className="py-3 px-4">
                      <button
                        type="button"
                        onClick={() => void toggleStatus(poll)}
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-semibold ${
                          poll.status === 'published' ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-900'
                        }`}
                      >
                        {poll.status === 'published' ? <Eye className="w-3 h-3" /> : <FileEdit className="w-3 h-3" />}
                        {poll.isOpen ? 'Open' : poll.status === 'published' ? 'Closed' : 'Draft'}
                      </button>
                    </td>
                    <td className="py-3 px-4 text-gray-600 hidden sm:table-cell">{poll.voterCount}</td>
                    <td className="py-3 px-4 text-gray-500 hidden lg:table-cell">
                      {formatDistanceToNow(poll.updatedAt, { addSuffix: true })}
                    </td>
                    <td className="py-3 px-4">
                      <div className="flex justify-end gap-1">
                        <Link to={`/admin/poll/edit/${poll.id}`} className="p-2 text-gray-400 hover:text-gray-800" aria-label={`Edit ${poll.title}`}>
                          <Pencil className="w-4 h-4" />
                        </Link>
                        <button type="button" onClick={() => void remove(poll)} className="p-2 text-gray-400 hover:text-red-600" aria-label={`Delete ${poll.title}`}>
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  )
}

import { useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../../lib/api'
import { KeyRound, Loader2, CheckCircle } from 'lucide-react'

export default function ForgotPassword() {
  const [email, setEmail] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [sent, setSent] = useState(false)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')
    setLoading(true)
    try {
      await api('/api/auth/forgot', {
        method: 'POST',
        body: JSON.stringify({ email: email.trim() }),
      })
      setSent(true)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not send reset email')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-surface-dark">
      <div className="w-full max-w-md p-8">
        <div className="text-center mb-8">
          <img src="/tfs-logo.png" alt="TFS" className="w-16 h-16 rounded-full mx-auto mb-4" />
          <h1 className="text-3xl font-black text-white">
            <span className="text-primary">TFS</span> Admin
          </h1>
          <p className="text-white/60 mt-2 text-sm">Reset your password</p>
        </div>

        {sent ? (
          <div className="bg-white/5 backdrop-blur rounded-xl p-6 text-center space-y-4">
            <CheckCircle className="w-10 h-10 text-green-400 mx-auto" />
            <h2 className="text-lg font-bold text-white">Check your email</h2>
            <p className="text-sm text-white/60 leading-relaxed">
              If an account exists for that address, we&apos;ve sent a password reset link. It expires in 1 hour.
            </p>
            <Link
              to="/admin/login"
              className="inline-block text-sm font-medium text-primary hover:underline"
            >
              Back to sign in
            </Link>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="bg-white/5 backdrop-blur rounded-xl p-6 space-y-5">
            <p className="text-sm text-white/55 leading-relaxed">
              Enter the email for your admin account and we&apos;ll send you a reset link.
            </p>

            {error && (
              <div className="bg-red-500/10 border border-red-500/30 text-red-400 px-4 py-2.5 rounded-lg text-sm">
                {error}
              </div>
            )}

            <div>
              <label className="block text-white/70 text-sm font-medium mb-1.5">Email</label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full px-4 py-2.5 bg-white/10 border border-white/20 rounded-lg text-white placeholder:text-white/40 focus:outline-none focus:border-primary"
                placeholder="admin@example.com"
                required
              />
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full flex items-center justify-center gap-2 px-4 py-2.5 bg-primary text-white rounded-lg hover:bg-primary-dark transition-colors font-medium disabled:opacity-50"
            >
              {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <KeyRound className="w-4 h-4" />}
              {loading ? 'Sending...' : 'Send reset link'}
            </button>

            <p className="text-center text-white/30 text-xs">
              Remembered it?{' '}
              <Link to="/admin/login" className="text-primary hover:underline">
                Sign in
              </Link>
            </p>
          </form>
        )}
      </div>
    </div>
  )
}

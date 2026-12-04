import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { KeyRound } from 'lucide-react'
import toast from 'react-hot-toast'
import { forgotPassword, resetPassword } from '@/services/api'
import useDocumentMeta from '@/utils/useDocumentMeta'

// /reset-password            → ask for a reset link by email
// /reset-password?token=…    → choose a new password (link from that email)
// Used by customers and staff; staff are sent back to the admin sign-in.
export default function ResetPasswordPage() {
  const [params] = useSearchParams()
  const token = params.get('token')
  const forStaff = params.get('staff') === '1'
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(null) // { kind: 'sent' } | { kind: 'reset', staff }

  useDocumentMeta('Reset your password · FoldX', null, { noindex: true })

  const request = async (e) => {
    e.preventDefault()
    setBusy(true)
    try {
      await forgotPassword(email)
      setDone({ kind: 'sent' })
    } catch (err) {
      toast.error(err.message)
    } finally {
      setBusy(false)
    }
  }

  const reset = async (e) => {
    e.preventDefault()
    if (password !== confirm) { toast.error('The two passwords don’t match'); return }
    setBusy(true)
    try {
      const r = await resetPassword(token, password)
      setDone({ kind: 'reset', staff: r.staff })
    } catch (err) {
      toast.error(err.message)
    } finally {
      setBusy(false)
    }
  }

  const signInHref = done?.staff || forStaff ? '/admin/login' : '/account'

  return (
    <div className="max-w-md mx-auto px-6 py-20">
      <div className="panel-brand p-8">
        <div className="text-center mb-8">
          <div className="w-12 h-12 border border-border flex items-center justify-center mx-auto mb-4">
            <KeyRound size={20} strokeWidth={1.5} className="text-brown" />
          </div>
          <h1 className="font-serif text-2xl text-brown font-light">{token ? 'Choose a New Password' : 'Forgot Your Password?'}</h1>
        </div>

        {done?.kind === 'sent' && (
          <div className="text-center space-y-4" role="status">
            <p className="text-sm font-sans font-light text-brown-mid">
              If there’s an account for <span className="text-brown">{email}</span>, we’ve emailed a link to reset the password. It works for one hour.
            </p>
            <p className="text-xs font-sans text-brown-mid">No email? Check your spam folder, or try again in a few minutes.</p>
            <Link to={signInHref} className="inline-block text-[11px] tracking-luxury font-sans uppercase text-brown border-b border-brown pb-0.5">Back to sign in</Link>
          </div>
        )}

        {done?.kind === 'reset' && (
          <div className="text-center space-y-4" role="status">
            <p className="text-sm font-sans font-light text-brown-mid">Your password has been changed. You’ve been signed out on other devices.</p>
            <Link to={signInHref} className="inline-block btn-brand-primary">Sign in</Link>
          </div>
        )}

        {!done && !token && (
          <form onSubmit={request} className="space-y-4">
            <p className="text-xs font-sans font-light text-brown-mid text-center -mt-4 mb-2">Enter the email you use to sign in and we’ll send you a link.</p>
            <div>
              <label className="label-brand" htmlFor="reset-email">Email</label>
              <input id="reset-email" required type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} className="input-brand" />
            </div>
            <button type="submit" disabled={busy} className="w-full btn-brand-primary">{busy ? 'Sending…' : 'Email me a reset link'}</button>
            <Link to={signInHref} className="block text-center text-xs font-sans font-light text-brown-mid hover:text-brown">Back to sign in</Link>
          </form>
        )}

        {!done && token && (
          <form onSubmit={reset} className="space-y-4">
            <div>
              <label className="label-brand" htmlFor="new-pass">New password</label>
              <input id="new-pass" required type="password" minLength={8} autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} className="input-brand" />
              <p className="mt-1 text-[11px] font-sans text-brown-mid">At least 8 characters.</p>
            </div>
            <div>
              <label className="label-brand" htmlFor="new-pass2">Confirm new password</label>
              <input id="new-pass2" required type="password" minLength={8} autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} className="input-brand" />
            </div>
            <button type="submit" disabled={busy} className="w-full btn-brand-primary">{busy ? 'Saving…' : 'Save new password'}</button>
          </form>
        )}
      </div>
    </div>
  )
}

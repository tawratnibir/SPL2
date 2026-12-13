import { useState, type FormEvent } from 'react'
import { api, type User } from '../api'

const params = new URLSearchParams(window.location.search)

export default function VerifyEmailPage() {
  const [email, setEmail] = useState(params.get('email') ?? '')
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const token = params.get('token')

  async function verify() {
    if (!token) return
    setBusy(true); setError('')
    try {
      const user = await api<User>('/api/verify-email', {
        method: 'POST', body: JSON.stringify({ token }),
      })
      window.location.href = user.username ? '/' : '/complete-profile'
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not verify email.') }
    finally { setBusy(false) }
  }

  async function resend(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError(''); setMessage('')
    try {
      const result = await api<{ message: string }>('/api/verify-email/resend', {
        method: 'POST', body: JSON.stringify({ email }),
      })
      setMessage(result.message)
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not send verification email.') }
    finally { setBusy(false) }
  }

  return <main className="auth-page">
    <header><a className="brand" href="/">TaskCraft</a><h1>Verify your email</h1></header>
    {token && <><p>Use the secure link from your email to verify your TaskCraft account.</p><button disabled={busy} onClick={() => void verify()}>Verify email</button></>}
    <form onSubmit={resend}>
      <label htmlFor="verify-email">Email address</label>
      <input id="verify-email" type="email" value={email} onChange={(event) => setEmail(event.target.value)} required />
      <button className="secondary" disabled={busy}>Resend verification email</button>
    </form>
    {error && <p role="alert" className="notice error-notice">{error}</p>}
    {message && <p role="status" className="notice">{message}</p>}
    <p><a href="/login">Return to log in</a></p>
  </main>
}

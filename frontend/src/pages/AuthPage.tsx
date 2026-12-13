import { useCallback, useState, type FormEvent } from 'react'
import { api, type User } from '../api'
import GoogleSignInButton from '../components/GoogleSignInButton'

export default function AuthPage({ registering }: { registering: boolean }) {
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const [resendEmail, setResendEmail] = useState('')

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true); setError(''); setMessage(''); setResendEmail('')
    const fields = new FormData(event.currentTarget)
    const email = String(fields.get('email') ?? '')
    try {
      if (registering) {
        await api<{ email: string }>('/api/register', {
          method: 'POST',
          body: JSON.stringify({
            name: fields.get('name'), username: fields.get('username'), email,
            password: fields.get('password'),
          }),
        })
        setResendEmail(email)
        setMessage('Account created. Verify your email using the link we sent before logging in.')
      } else {
        const user = await api<User>('/api/login', {
          method: 'POST', body: JSON.stringify({ email, password: fields.get('password') }),
        })
        window.location.href = user.username ? '/' : '/complete-profile'
      }
    } catch (reason) {
      const text = reason instanceof Error ? reason.message : 'Could not sign in.'
      setError(text)
      if (!registering && /verify your email/i.test(text)) setResendEmail(email)
      if (registering && /email is not configured|could not send email/i.test(text)) setResendEmail(email)
    } finally { setBusy(false) }
  }

  const googleSignIn = useCallback(async (credential: string) => {
    setBusy(true); setError(''); setMessage('')
    try {
      const user = await api<User>('/api/auth/google', {
        method: 'POST', body: JSON.stringify({ credential }),
      })
      window.location.href = user.username ? '/' : '/complete-profile'
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Google sign-in failed.')
    } finally { setBusy(false) }
  }, [])

  async function resendVerification() {
    try {
      const result = await api<{ message: string }>('/api/verify-email/resend', {
        method: 'POST', body: JSON.stringify({ email: resendEmail }),
      })
      setMessage(result.message)
      setError('')
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not send verification email.') }
  }

  return (
    <main className="auth-page">
      <header><a className="brand" href="/">TaskCraft</a><h1>{registering ? 'Create account' : 'Log in'}</h1></header>
      <form onSubmit={submit}>
        {registering && <>
          <label htmlFor="name">Name</label><input id="name" name="name" required maxLength={80} />
          <label htmlFor="username">Unique username</label><input id="username" name="username" required minLength={3} maxLength={30} pattern="[A-Za-z0-9_]+" autoComplete="username" />
          <small>Use 3–30 letters, numbers, or underscores. People can find you by username.</small>
        </>}
        <label htmlFor="email">Email</label><input id="email" name="email" type="email" required autoComplete="email" />
        <label htmlFor="password">Password</label><input id="password" name="password" type="password" minLength={8} required autoComplete={registering ? 'new-password' : 'current-password'} />
        <button disabled={busy}>{registering ? 'Create account' : 'Log in'}</button>
      </form>
      {error && <p role="alert" className="notice error-notice">{error}</p>}
      {message && <p role="status" className="notice">{message}</p>}
      {resendEmail && <div className="auth-resend"><button className="secondary" disabled={busy} onClick={() => void resendVerification()}>Resend verification email</button></div>}
      <div className="auth-divider"><span>or</span></div>
      <GoogleSignInButton onCredential={googleSignIn} />
      {busy && <p className="auth-helper">Signing you in…</p>}
      <p><a href={registering ? '/login' : '/register'}>{registering ? 'I already have an account' : 'Create an account'}</a></p>
    </main>
  )
}

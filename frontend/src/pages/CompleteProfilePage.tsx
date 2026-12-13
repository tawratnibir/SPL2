import { useEffect, useState, type FormEvent } from 'react'
import { api, type User } from '../api'

export default function CompleteProfilePage() {
  const [user, setUser] = useState<User | null>(null)
  const [username, setUsername] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    api<User>('/api/me').then((profile) => {
      if (profile.username) window.location.href = '/'
      else setUser(profile)
    }).catch(() => { window.location.href = '/login' })
  }, [])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError('')
    try {
      await api<User>('/api/complete-profile', {
        method: 'POST', body: JSON.stringify({ username }),
      })
      window.location.href = '/'
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not save username.') }
    finally { setBusy(false) }
  }

  return <main className="auth-page">
    <header><a className="brand" href="/">TaskCraft</a><h1>Choose your username</h1></header>
    <p>{user ? `Welcome, ${user.name}. Choose a unique username so teammates can find you.` : 'Loading account…'}</p>
    <form onSubmit={submit}>
      <label htmlFor="username">Unique username</label>
      <input id="username" value={username} onChange={(event) => setUsername(event.target.value)}
        minLength={3} maxLength={30} pattern="[A-Za-z0-9_]+" autoComplete="username" required />
      <small>Use 3–30 letters, numbers, or underscores.</small>
      <button disabled={busy || !user}>Save username</button>
    </form>
    {error && <p role="alert" className="notice error-notice">{error}</p>}
  </main>
}

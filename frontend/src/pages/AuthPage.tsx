import { useState, type FormEvent } from 'react'
import { api, type User } from '../api'

export default function AuthPage({ registering }: { registering: boolean }) {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    setError('')
    const fields = new FormData(event.currentTarget)
    try {
      await api<User>(registering ? '/api/register' : '/api/login', {
        method: 'POST',
        body: JSON.stringify({
          name: fields.get('name'),
          email: fields.get('email'),
          password: fields.get('password'),
        }),
      })
      window.location.href = '/'
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not sign in.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="auth-page">
      <header><a className="brand" href="/">TaskCraft</a><h1>{registering ? 'Create account' : 'Log in'}</h1></header>
      <form onSubmit={submit}>
        {registering && <><label htmlFor="name">Name</label><input id="name" name="name" required /></>}
        <label htmlFor="email">Email</label><input id="email" name="email" type="email" required />
        <label htmlFor="password">Password</label><input id="password" name="password" type="password" minLength={8} required />
        <button disabled={busy}>{registering ? 'Create account' : 'Log in'}</button>
      </form>
      {error && <p role="alert">{error}</p>}
      <p><a href={registering ? '/login' : '/register'}>{registering ? 'I already have an account' : 'Create an account'}</a></p>
    </main>
  )
}

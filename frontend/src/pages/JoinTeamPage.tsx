import { useState, type FormEvent } from 'react'
import { api } from '../api'

export default function JoinTeamPage() {
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')

  async function join(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')
    const form = event.currentTarget
    const fields = new FormData(form)
    try {
      await api('/api/invitations/accept', {
        method: 'POST',
        body: JSON.stringify({ code: fields.get('code') }),
      })
      form.reset()
      setMessage('You joined the team. Your team projects now appear on the Projects page.')
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not accept invitation.')
    }
  }

  return (
    <>
      <h1>Join a team</h1>
      <p>Use the invitation code shared with the email address on your account.</p>
      <form onSubmit={join}>
        <label htmlFor="code">Invitation code</label><input id="code" name="code" required />
        <button>Accept invitation</button>
      </form>
      {message && <p role="status">{message}</p>}
      {error && <p role="alert">{error}</p>}
    </>
  )
}

import { useState, type FormEvent } from 'react'
import { api } from '../api'

export default function NewOrganizationPage() {
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [invite, setInvite] = useState<{ email: string; code: string } | null>(null)

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')
    const form = event.currentTarget
    const fields = new FormData(form)
    try {
      const organization = await api<{ team_id: number }>('/api/organizations', {
        method: 'POST',
        body: JSON.stringify({ name: fields.get('organization'), team_name: fields.get('team') }),
      })
      const invitation = await api<{ email: string; code: string }>(
        `/api/teams/${organization.team_id}/invitations`,
        { method: 'POST', body: JSON.stringify({ email: fields.get('email') }) },
      )
      form.reset()
      setMessage('Organization and team created. You are the team lead.')
      setInvite(invitation)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not create organization.')
    }
  }

  return (
    <>
      <h1>New organization</h1>
      <p>Creating an organization also creates its first team.</p>
      <form onSubmit={create}>
        <label htmlFor="organization">Organization name</label><input id="organization" name="organization" required />
        <label htmlFor="team">First team name</label><input id="team" name="team" required />
        <label htmlFor="email">Invite a teammate by email</label><input id="email" name="email" type="email" required />
        <button>Create organization and invitation</button>
      </form>
      {message && <p role="status">{message}</p>}
      {invite && (
        <section>
          <h2>Invitation code</h2>
          <p>Share this code with {invite.email}. They must register or log in with that email, then enter the code on the Join a team page.</p>
          <code className="invitation-code">{invite.code}</code>
          <p><a href="/teams">View your teams</a></p>
        </section>
      )}
      {error && <p role="alert">{error}</p>}
    </>
  )
}

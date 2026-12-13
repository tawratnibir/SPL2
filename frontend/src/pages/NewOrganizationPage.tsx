import { useState, type FormEvent } from 'react'
import { api } from '../api'

export default function NewOrganizationPage() {
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [invite, setInvite] = useState<{ email: string } | null>(null)

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')
    const form = event.currentTarget
    const fields = new FormData(form)
    const firstTeamName = String(fields.get('team') ?? '').trim() || null
    try {
      const organization = await api<{ team_id: number | null }>('/api/organizations', {
        method: 'POST',
        body: JSON.stringify({ name: fields.get('organization'), team_name: firstTeamName }),
      })
      form.reset()
      setMessage(organization.team_id ? 'Organization and team created. You are the team lead.' : 'Organization created. You can add teams later.')
      setInvite(null)
      const inviteEmail = String(fields.get('email') ?? '').trim()
      if (organization.team_id && inviteEmail) {
        try {
          const invitation = await api<{ email: string }>(
            `/api/teams/${organization.team_id}/invitations`,
            { method: 'POST', body: JSON.stringify({ email: inviteEmail }) },
          )
          setInvite(invitation)
        } catch (reason) {
          setError(`Organization and team were created, but the invitation email failed: ${reason instanceof Error ? reason.message : 'check SMTP settings.'}`)
        }
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not create organization.')
    }
  }

  return (
    <>
      <h1>New organization</h1>
      <p>A team is optional; you can add one later.</p>
      <form onSubmit={create}>
        <label htmlFor="organization">Organization name</label><input id="organization" name="organization" required />
        <label htmlFor="team">First team name (optional)</label><input id="team" name="team" />
        <label htmlFor="email">Invite a teammate by email (requires a team)</label><input id="email" name="email" type="email" />
        <button>Create organization</button>
      </form>
      {message && <p role="status">{message}</p>}
      {invite && (
        <section>
          <h2>Invitation sent</h2>
          <p>An invitation email was sent to {invite.email}. After signing in with that email, they can accept it from Notifications.</p>
          <p><a href="/teams">View your teams</a></p>
        </section>
      )}
      {error && <p role="alert">{error}</p>}
    </>
  )
}

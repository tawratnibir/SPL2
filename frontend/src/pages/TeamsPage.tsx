import { useEffect, useState, type FormEvent } from 'react'
import { api, type Team } from '../api'

type Context = { organizations: { id: number; name: string; can_create_team: boolean }[] }

export default function TeamsPage() {
  const [teams, setTeams] = useState<Team[]>([])
  const [organizations, setOrganizations] = useState<Context['organizations']>([])
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')

  async function refresh() {
    const [nextTeams, context] = await Promise.all([api<Team[]>('/api/teams'), api<Context>('/api/workspace-context')])
    setTeams(nextTeams); setOrganizations(context.organizations)
  }

  useEffect(() => { refresh().catch((reason: Error) => setError(reason.message)) }, [])

  async function createTeam(event: FormEvent<HTMLFormElement>, organizationId: number) {
    event.preventDefault(); const form = event.currentTarget; const fields = new FormData(form)
    try {
      await api(`/api/organizations/${organizationId}/teams`, { method: 'POST', body: JSON.stringify({ name: fields.get('name') }) })
      form.reset(); setMessage('Team created. You are its team lead.'); await refresh()
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not create team.') }
  }

  return <>
    <h1>Your teams</h1>
    {error && <p role="alert" className="notice error-notice">{error}</p>}
    {message && <p role="status" className="notice">{message}</p>}
    {teams.length === 0 && <p>You are not a member of any teams yet.</p>}
    <ul>{teams.map((team) => <li key={team.id}>
      <a href={`/teams/${team.id}`}><strong>{team.name}</strong></a>
      <p>{team.organization} · {team.role.replace('_', ' ')}</p>
    </li>)}</ul>
    {organizations.filter((organization) => organization.can_create_team).map((organization) => <section className="panel" key={organization.id}>
      <h2>Add a team to {organization.name}</h2>
      <form className="workspace-form" onSubmit={(event) => createTeam(event, organization.id)}>
        <label>Team name<input name="name" required maxLength={100} /></label>
        <button type="submit">Create team</button>
      </form>
    </section>)}
  </>
}

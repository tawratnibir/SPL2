import { useEffect, useState, type FormEvent } from 'react'
import Modal from '../components/Modal'
import { api, type Team } from '../api'

type Context = { organizations: { id: number; name: string; can_create_team: boolean }[] }

export default function TeamsPage() {
  const [creating, setCreating] = useState(false)
  const [teams, setTeams] = useState<Team[]>([])
  const [organizations, setOrganizations] = useState<Context['organizations']>([])
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')

  async function refresh() {
    const [nextTeams, context] = await Promise.all([api<Team[]>('/api/teams'), api<Context>('/api/workspace-context')])
    setTeams(nextTeams); setOrganizations(context.organizations)
  }

  useEffect(() => { refresh().catch((reason: Error) => setError(reason.message)) }, [])

  async function createTeam(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); const form = event.currentTarget; const fields = new FormData(form)
    try {
      await api(`/api/organizations/${Number(fields.get('organization_id'))}/teams`, { method: 'POST', body: JSON.stringify({ name: fields.get('name') }) })
      form.reset(); setCreating(false); setMessage('Team created. You are its team lead.'); await refresh()
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not create team.') }
  }

  return <>
    <p className="repo-breadcrumb"><a href="/profile">Your profile</a><span>/</span><span>Teams</span></p>
    <header className="page-title-row"><div><h1>Your teams</h1><p>Manage your team memberships.</p></div>{organizations.some((organization) => organization.can_create_team) && <button onClick={() => setCreating(true)}>Create team</button>}</header>
    {error && <p role="alert" className="notice error-notice">{error}</p>}
    {message && <p role="status" className="notice">{message}</p>}
    {teams.length === 0 && <p>You are not a member of any teams yet.</p>}
    <ul className="project-directory">{teams.map((team) => <li key={team.id}>
      <a href={`/teams/${team.id}`}><strong>{team.name}</strong></a>
      <p>{team.organization} · {team.role.replace('_', ' ')}</p>
    </li>)}</ul>
    {creating && <Modal title="Create team" onClose={() => setCreating(false)}>
      {error && <p role="alert" className="notice error-notice">{error}</p>}
      <form className="workspace-form" onSubmit={createTeam}>
        <label>Organization<select name="organization_id" required>{organizations.filter((organization) => organization.can_create_team).map((organization) => <option key={organization.id} value={organization.id}>{organization.name}</option>)}</select></label>
        <label>Team name<input name="name" required maxLength={100} /></label>
        <button type="submit">Create team</button>
      </form>
    </Modal>}

  </>
}

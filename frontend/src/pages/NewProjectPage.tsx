import { useEffect, useState, type FormEvent } from 'react'
import { api, type Team } from '../api'

type Context = { teams: Team[]; organizations: { id: number; name: string }[] }

export default function NewProjectPage() {
  const [context, setContext] = useState<Context>({ teams: [], organizations: [] })
  const [organizationId, setOrganizationId] = useState('')
  const [teamIds, setTeamIds] = useState<number[]>([])
  const [error, setError] = useState('')

  useEffect(() => {
    api<Context>('/api/workspace-context').then((result) => {
      setContext(result)
      if (result.organizations[0]) setOrganizationId(String(result.organizations[0].id))
    }).catch((reason: Error) => setError(reason.message))
  }, [])

  const teams = context.teams.filter((team) => String(team.organization_id) === organizationId)

  async function createProject(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    try {
      const project = await api<{ id: number }>('/api/projects', {
        method: 'POST',
        body: JSON.stringify({ name: form.get('name'), organization_id: organizationId ? Number(organizationId) : null, team_ids: teamIds }),
      })
      window.location.href = `/projects/${project.id}`
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not create project.')
    }
  }

  return <>
    <p><a href="/">Your projects</a></p>
    <h1>Create a project</h1>
    <p>You’ll become the first project manager.</p>
    {error && <p role="alert">{error}</p>}
    <form className="workspace-form" onSubmit={createProject}>
      <label>Project name<input name="name" required maxLength={100} /></label>
      <label>Organization<select value={organizationId} onChange={(event) => { setOrganizationId(event.target.value); setTeamIds([]) }} required>
        <option value="">Choose an organization</option>
        {context.organizations.map((org) => <option key={org.id} value={org.id}>{org.name}</option>)}
      </select></label>
      <fieldset><legend>Teams with access</legend>
        {teams.length === 0 ? <p>No teams in this organization. You can add teams later.</p> : teams.map((team) => <label className="check-row" key={team.id}>
          <input type="checkbox" checked={teamIds.includes(team.id)} onChange={(event) => setTeamIds((current) => event.target.checked ? [...current, team.id] : current.filter((id) => id !== team.id))} />
          {team.name}
        </label>)}
      </fieldset>
      <button type="submit">Create project</button>
    </form>
  </>
}

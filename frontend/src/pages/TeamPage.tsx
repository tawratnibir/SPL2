import { useEffect, useState, type FormEvent } from 'react'
import { api, type Team } from '../api'

type UserMatch = { id: number; name: string; username: string }

export default function TeamPage({ teamId }: { teamId: number }) {
  const [team, setTeam] = useState<Team | null>(null)
  const [error, setError] = useState('')
  const [invite, setInvite] = useState('')
  const [usernameQuery, setUsernameQuery] = useState('')
  const [userMatches, setUserMatches] = useState<UserMatch[]>([])

  useEffect(() => {
    api<Team[]>('/api/teams')
      .then((teams) => {
        const found = teams.find((item) => item.id === teamId)
        if (!found) throw new Error('Team not found.')
        setTeam(found)
      })
      .catch((reason: Error) => setError(reason.message))
  }, [teamId])

  useEffect(() => {
    const query = usernameQuery.trim()
    if (query.replace(/^@/, '').length < 2) { setUserMatches([]); return }
    const timer = window.setTimeout(() => {
      api<UserMatch[]>(`/api/users/search?q=${encodeURIComponent(query)}`)
        .then(setUserMatches)
        .catch((reason: Error) => setError(reason.message))
    }, 250)
    return () => window.clearTimeout(timer)
  }, [usernameQuery])

  async function createProject(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const fields = new FormData(form)
    try {
      const project = await api<{ id: number }>('/api/teams/' + teamId + '/projects', {
        method: 'POST', body: JSON.stringify({ name: fields.get('name') }),
      })
      window.location.href = `/projects/${project.id}`
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not create project.')
    }
  }

  async function inviteMember(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError(''); setInvite('')
    const fields = new FormData(event.currentTarget)
    try {
      const result = await api<{ email: string }>(
        `/api/teams/${teamId}/invitations`,
        { method: 'POST', body: JSON.stringify({ email: fields.get('email') }) },
      )
      setInvite(`Invitation emailed to ${result.email}. It will appear in Notifications after they sign in.`)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not create invitation.')
    }
  }

  async function inviteUsername(username: string) {
    setError(''); setInvite('')
    try {
      const result = await api<{ email: string }>(`/api/teams/${teamId}/invitations`, {
        method: 'POST', body: JSON.stringify({ username }),
      })
      setInvite(`Invitation emailed to ${result.email}. It will appear in Notifications after they sign in.`)
      setUsernameQuery(''); setUserMatches([])
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not invite this user.') }
  }

  return (
    <>
      <p><a href="/teams">Your teams</a></p>
      <h1>{team?.name ?? 'Team'}</h1>
      {team && <p>{team.organization} · {team.role.replace('_', ' ')}</p>}
      {error && <p role="alert">{error}</p>}
      {team?.role === 'team_lead' && <>
        <section>
          <h2>Create project</h2>
          <form onSubmit={createProject}>
            <label htmlFor="project">Project name</label><input id="project" name="name" required />
            <button>Create project</button>
          </form>
        </section>
        <section>
          <h2>Invite a team member</h2>
          <form onSubmit={inviteMember}>
            <label htmlFor="email">Email</label><input id="email" name="email" type="email" required />
            <button>Send invitation email</button>
          </form>
          <label htmlFor="username-search">Find an existing account by username</label>
          <input id="username-search" value={usernameQuery} onChange={(event) => setUsernameQuery(event.target.value)} placeholder="Search usernames" />
          {userMatches.length > 0 && <ul className="user-search-results">{userMatches.map((person) => <li key={person.id}>
            <span>{person.name} <strong>@{person.username}</strong></span>
            <button type="button" onClick={() => void inviteUsername(person.username)}>Invite</button>
          </li>)}</ul>}
          {usernameQuery.replace(/^@/, '').length >= 2 && userMatches.length === 0 && <p>No matching usernames.</p>}
          {invite && <p role="status">{invite}</p>}
        </section>
      </>}
    </>
  )
}

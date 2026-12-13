import { useEffect, useState } from 'react'
import { api, type Project, type Team, type User } from '../api'

type Context = { teams: Team[]; organizations: { id: number; name: string }[] }

export default function ProfilePage() {
  const [user, setUser] = useState<User | null>(null)
  const [context, setContext] = useState<Context>({ teams: [], organizations: [] })
  const [projects, setProjects] = useState<Project[]>([])
  const [error, setError] = useState('')

  useEffect(() => {
    Promise.all([
      api<User>('/api/me'),
      api<Context>('/api/workspace-context'),
      api<Project[]>('/api/projects'),
    ]).then(([profile, memberships, accessibleProjects]) => {
      setUser(profile)
      setContext(memberships)
      setProjects(accessibleProjects)
    }).catch((reason: Error) => setError(reason.message))
  }, [])

  return <>
    <p><a href="/">Your projects</a></p>
    <h1>Your profile</h1>
    {error && <p role="alert" className="notice error-notice">{error}</p>}
    {user && <section className="panel profile-card"><h2>Account</h2><p><strong>{user.name}</strong></p><p>@{user.username}</p><p>{user.email}</p></section>}
    <section className="panel"><h2>Organizations</h2>
      {context.organizations.length === 0 ? <p>You are not part of an organization yet.</p> : <ul>{context.organizations.map((organization) =>
        <li key={organization.id}><strong>{organization.name}</strong></li>
      )}</ul>}
    </section>
    <section className="panel"><h2>Teams</h2>
      {context.teams.length === 0 ? <p>You are not in any teams yet.</p> : <ul>{context.teams.map((team) =>
        <li key={team.id}><a href={`/teams/${team.id}`}><strong>{team.name}</strong></a><p>{team.organization} · {team.role.replaceAll('_', ' ')}</p></li>
      )}</ul>}
      <p><a href="/teams">Manage teams</a></p>
    </section>
    <section className="panel"><h2>Projects</h2>
      {projects.length === 0 ? <p>You do not have access to any projects yet.</p> : <ul>{projects.map((project) =>
        <li key={project.id}><a href={`/projects/${project.id}`}><strong>{project.name}</strong></a>
          <p>{project.organization || 'No organization'} · {project.team || 'No teams'} · {project.role.replaceAll('_', ' ')}</p>
        </li>
      )}</ul>}
    </section>
  </>
}

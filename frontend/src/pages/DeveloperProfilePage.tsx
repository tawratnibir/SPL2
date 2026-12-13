import { useEffect, useState } from 'react'
import { api, type Person } from '../api'
import Avatar from '../components/Avatar'

type Profile = Person & { teams: { id: number; name: string; role: string; organization: string }[]; roles: { role: string; context: string }[] }
export default function DeveloperProfilePage({ projectId, personId }: { projectId: number; personId: number }) {
  const [profile, setProfile] = useState<Profile | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    let active = true
    api<Profile>(`/api/projects/${projectId}/people/${personId}`).then((result) => { if (active) setProfile(result) }).catch((reason: Error) => { if (active) setError(reason.message) })
    return () => { active = false }
  }, [projectId, personId])
  if (!profile) return <p role="status">{error || 'Loading developer profile…'}</p>
  return <div className="developer-profile"><p><a href={`/projects/${projectId}`}>Back to project</a></p><header className="developer-heading"><Avatar name={profile.name} photoUrl={profile.photo_url} className="developer-avatar" /><div><h1>{profile.name}</h1><p>{profile.username && `@${profile.username}`}</p><a href={`mailto:${profile.email}`}>{profile.email}</a></div></header>
    <section className="panel"><h2>Roles</h2>{profile.roles.length ? <ul className="developer-roles">{profile.roles.map((role, index) => <li key={index}><strong>{role.role}</strong><span>{role.context}</span></li>)}</ul> : <p>Developer · Project member</p>}</section>
    <section className="panel"><h2>Teams</h2>{profile.teams.length ? <ul className="developer-roles">{profile.teams.map((team) => <li key={team.id}><strong>{team.name}</strong><span>{team.organization} · {team.role.replaceAll('_', ' ')}</span></li>)}</ul> : <p>No team memberships. This developer has direct project access.</p>}</section>
  </div>
}

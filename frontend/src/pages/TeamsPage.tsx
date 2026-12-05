import { useEffect, useState } from 'react'
import { api, type Team } from '../api'

export default function TeamsPage() {
  const [teams, setTeams] = useState<Team[]>([])
  const [error, setError] = useState('')

  useEffect(() => {
    api<Team[]>('/api/teams').then(setTeams).catch((reason: Error) => setError(reason.message))
  }, [])

  return (
    <>
      <h1>Your teams</h1>
      {error && <p role="alert">{error}</p>}
      {teams.length === 0 && !error && <p>You are not a member of any teams yet.</p>}
      <ul>{teams.map((team) => (
        <li key={team.id}>
          <a href={`/teams/${team.id}`}><strong>{team.name}</strong></a>
          <p>{team.organization} · {team.role.replace('_', ' ')}</p>
        </li>
      ))}</ul>
    </>
  )
}

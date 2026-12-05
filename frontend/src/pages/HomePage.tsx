import { useEffect, useState } from 'react'
import { api, type Project } from '../api'

export default function HomePage() {
  const [projects, setProjects] = useState<Project[]>([])
  const [error, setError] = useState('')

  useEffect(() => {
    api<Project[]>('/api/projects').then(setProjects).catch((reason: Error) => setError(reason.message))
  }, [])

  return (
    <>
      <h1>Your projects</h1>
      {error && <p role="alert">{error}</p>}
      {projects.length === 0 && !error && <p>No projects yet. Join a team or create an organization.</p>}
      <ul>{projects.map((project) => (
        <li key={project.id}>
          <a href={`/projects/${project.id}`}><strong>{project.name}</strong></a>
          <p>{project.organization} / {project.team} · {project.role.replace('_', ' ')}</p>
        </li>
      ))}</ul>
    </>
  )
}

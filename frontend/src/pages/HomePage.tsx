import { useEffect, useState } from 'react'
import Icon from '../components/Icon'
import { api, type Project } from '../api'

export default function HomePage() {
  const [projects, setProjects] = useState<Project[]>([])
  const [error, setError] = useState('')

  useEffect(() => {
    api<Project[]>('/api/projects').then(setProjects).catch((reason: Error) => setError(reason.message))
  }, [])

  return (
    <>
      <header className="page-title-row"><div><h1>Your projects</h1><p>Choose a project to continue working.</p></div><a className="button-link" href="/projects/new">Create project</a></header>
      {error && <p role="alert">{error}</p>}
      {projects.length === 0 && !error && <p>No projects yet. Create a project, or visit your profile to join a team.</p>}
      <ul className="project-directory">{projects.map((project) => (
        <li key={project.id}>
          <div className="project-card-heading"><a href={`/projects/${project.id}`}><Icon name="project" /><strong>{project.name}</strong></a><span className="project-badge">Project</span></div>
          <p>{project.organization || 'Personal workspace'}{project.team ? ` · ${project.team}` : ''}</p><div className="project-card-footer"><span className="directory-role">{project.role.replaceAll('_', ' ')}</span><a href={`/projects/${project.id}`} className="project-card-open">Open project</a></div>
        </li>
      ))}</ul>
    </>
  )
}

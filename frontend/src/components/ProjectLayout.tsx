import { useEffect, useState, type ReactNode } from 'react'
import { api, type Project } from '../api'
import Icon from './Icon'

export default function ProjectLayout({ projectId, children }: { projectId: number; children: ReactNode }) {
  const [project, setProject] = useState<Project | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    let active = true
    api<Project>(`/api/projects/${projectId}`).then((result) => {
      if (active) setProject(result)
    }).catch((reason: Error) => { if (active) setError(reason.message) })
    return () => { active = false }
  }, [projectId])
  const path = window.location.pathname
  const active = path.endsWith('/settings') ? 'settings' : path.endsWith('/analytics') || path.includes('/sprints/') ? 'analytics'
    : path.includes('/changes/') || window.location.hash.startsWith('#change') ? 'changes' : 'items'
  const tabs = [
    { id: 'items', label: 'Work items', href: `/projects/${projectId}` },
    { id: 'changes', label: 'Requirement changes', href: `/projects/${projectId}#changes` },
    { id: 'analytics', label: 'Analytics', href: `/projects/${projectId}/analytics` },
    ...(project?.is_manager ? [{ id: 'settings', label: 'Settings', href: `/projects/${projectId}/settings` }] : []),
  ]
  return <div className="project-layout">
    <div className="project-masthead">
      <div className="repo-breadcrumb"><a href="/">Projects</a><span>/</span><span>{project?.organization || 'Workspace'}</span></div>
      <header className="repo-heading"><div className="repo-heading-title"><h1>{project?.name ?? 'Loading project…'}</h1><span className="project-badge">Project</span></div><p>{project?.team || 'No teams assigned'}</p></header>
      <nav className="repo-tabs project-navigation" aria-label="Project sections">{tabs.map((tab) => <a key={tab.id} className={active === tab.id ? 'selected' : ''} aria-current={active === tab.id ? 'page' : undefined} href={tab.href}><Icon name={tab.id as 'items' | 'changes' | 'analytics' | 'settings'} />{tab.label}</a>)}</nav>
    </div>
    {error && <p className="notice error-notice" role="alert">{error}</p>}
    <div className="project-tab-content">{children}</div>
  </div>
}

import { useEffect, useState, type FormEvent } from 'react'
import { api, type Project } from '../api'

type AccessOptions = { teams: { id: number; name: string }[] }
type UserSearchResult = { id: number; name: string; username: string }

export default function ProjectSettingsPage({ projectId }: { projectId: number }) {
  const [project, setProject] = useState<Project | null>(null)
  const [teams, setTeams] = useState<AccessOptions['teams']>([])
  const [calibrationProjects, setCalibrationProjects] = useState<string[]>([])
  const [selectedTeams, setSelectedTeams] = useState<number[]>([])
  const [usernameQuery, setUsernameQuery] = useState('')
  const [searchResults, setSearchResults] = useState<UserSearchResult[]>([])
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)

  async function refresh() {
    const nextProject = await api<Project>(`/api/projects/${projectId}`)
    setProject(nextProject)
    if (nextProject.is_manager) {
      const [access, calibrations] = await Promise.all([
        api<AccessOptions>(`/api/projects/${projectId}/access-options`),
        api<{ projects: string[] }>('/api/story-point-projects'),
      ])
      setTeams(access.teams)
      setCalibrationProjects(calibrations.projects)
    }
  }

  useEffect(() => {
    refresh().catch((reason: Error) => setError(reason.message))
  }, [projectId])

  async function saveOptions(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const fields = new FormData(event.currentTarget)
    setBusy(true)
    setError('')
    setMessage('')
    try {
      await api(`/api/projects/${projectId}/settings`, {
        method: 'PATCH',
        body: JSON.stringify({
          allow_work_item_creation: fields.get('work_policy'),
          change_request_route: fields.get('change_route'),
          estimator_project: fields.get('estimator_project'),
        }),
      })
      setMessage('Project options saved.')
      await refresh()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not save project options.')
    } finally {
      setBusy(false)
    }
  }

  async function addTeams(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!selectedTeams.length) return
    setBusy(true)
    setError('')
    setMessage('')
    try {
      await api(`/api/projects/${projectId}/memberships`, {
        method: 'POST',
        body: JSON.stringify({ team_ids: selectedTeams }),
      })
      setSelectedTeams([])
      setMessage('Teams added. All members of those teams now have project access.')
      await refresh()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not add teams.')
    } finally {
      setBusy(false)
    }
  }

  async function searchUsers(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')
    setMessage('')
    const query = usernameQuery.trim().replace(/^@/, '')
    if (query.length < 2) {
      setSearchResults([])
      setError('Enter at least two characters of a username.')
      return
    }
    try {
      const results = await api<UserSearchResult[]>(`/api/users/search?q=${encodeURIComponent(query)}`)
      setSearchResults(results)
      if (!results.length) setMessage('No verified account matched that username.')
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not search usernames.')
    }
  }

  async function addUser(user: UserSearchResult, role: 'member' | 'project_manager') {
    setBusy(true)
    setError('')
    setMessage('')
    try {
      await api(`/api/projects/${projectId}/memberships`, {
        method: 'POST',
        body: JSON.stringify(role === 'member'
          ? { member_ids: [user.id] }
          : { manager_ids: [user.id] }),
      })
      setMessage(role === 'member' ? `@${user.username} now has project access.` : `@${user.username} is now a project manager.`)
      await refresh()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not update project access.')
    } finally {
      setBusy(false)
    }
  }

  async function deleteProject() {
    if (!window.confirm('Delete this project and its work items? This cannot be undone.')) return
    setBusy(true)
    setError('')
    try {
      await api(`/api/projects/${projectId}`, { method: 'DELETE' })
      window.location.href = '/'
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not delete project.')
      setBusy(false)
    }
  }

  const projectManagers = project?.members?.filter((member) => member.role === 'project_manager') ?? []
  const directMembers = project?.members?.filter((member) => member.role === 'member') ?? []
  const availableTeams = teams.filter((team) => !project?.teams?.some((assigned) => assigned.id === team.id))

  return <div className="repo-view project-settings-page">
    <div className="repo-breadcrumb"><a href="/">Projects</a><span>/</span><a href={`/projects/${projectId}`}>{project?.name ?? 'Project'}</a><span>/</span><span>Settings</span></div>
    <header className="repo-heading">
      <div className="repo-heading-title"><h1>{project?.name ?? 'Project'}</h1><span className="repo-tag">Settings</span></div>
      <p>Manage project access and rules.</p>
    </header>
    <nav className="repo-tabs" aria-label="Project sections">
      <a href={`/projects/${projectId}`}>Work items</a>
      <a href={`/projects/${projectId}/changes/new`}>Requirement changes</a>
      <a href={`/projects/${projectId}/analytics`}>Analytics</a>
      {project?.is_manager && <a className="selected" href={`/projects/${projectId}/settings`}>Settings</a>}
    </nav>

    {error && <p role="alert" className="notice error-notice">{error}</p>}
    {message && <p role="status" className="notice">{message}</p>}
    {!project ? <p>Loading project settings…</p> : !project.is_manager ? <section className="settings-panel"><h2>Project manager access required</h2><p>Only project managers can view or change these settings.</p></section> : <>
      <section className="settings-panel">
        <div className="settings-panel-heading"><div><h2>Project options</h2><p>Choose who can add work items and how requirement changes are reviewed.</p></div></div>
        <form className="workspace-form settings-options-form" onSubmit={saveOptions} key={`${project.allow_work_item_creation}-${project.change_request_route}-${project.estimator_project}`}>
          <label>Who can add work items
            <select name="work_policy" defaultValue={project.allow_work_item_creation ?? 'team_members'}>
              <option value="team_members">Team members and project managers</option>
              <option value="team_leads">Team leads and project managers</option>
            </select>
          </label>
          <label>Requirement change review
            <select name="change_route" defaultValue={project.change_request_route ?? 'project_manager'}>
              <option value="project_manager">Send directly to a project manager</option>
              <option value="team_lead">Team lead reviews first, then project manager</option>
            </select>
          </label>
          <p className="settings-help">If no team lead is assigned to this project’s teams, requests go directly to a project manager.</p>
          <label>Story point calibration
            <select name="estimator_project" defaultValue={project.estimator_project ?? ''}>
              <option value="">Default calibration</option>
              {calibrationProjects.map((code) => <option key={code} value={code}>{code}</option>)}
            </select>
          </label>
          <div className="settings-form-actions"><button type="submit" disabled={busy}>Save options</button></div>
        </form>
      </section>

      <section className="settings-panel">
        <div className="settings-panel-heading"><div><h2>Teams with access</h2><p>Adding a team gives every member of that team access to this project.</p></div></div>
        {project.teams?.length ? <ul className="settings-access-list">{project.teams.map((team) => <li key={team.id}><span>{team.name}</span><small>{team.organization}</small></li>)}</ul> : <p className="settings-empty">No teams are connected to this project.</p>}
        {availableTeams.length > 0 ? <form className="workspace-form settings-access-form" onSubmit={addTeams}>
          <label>Add teams
            <select multiple value={selectedTeams.map(String)} onChange={(event) => setSelectedTeams(Array.from(event.currentTarget.selectedOptions, (option) => Number(option.value)))}>
              {availableTeams.map((team) => <option key={team.id} value={team.id}>{team.name}</option>)}
            </select>
          </label>
          <button type="submit" disabled={busy || selectedTeams.length === 0}>Add selected teams</button>
        </form> : <p className="settings-help">There are no other teams available in this project’s organization.</p>}
      </section>

      <section className="settings-panel">
        <div className="settings-panel-heading"><div><h2>Project managers</h2><p>Project managers can manage access and options, review requirement changes, and delete the project.</p></div></div>
        <ul className="settings-access-list">{projectManagers.map((manager) => <li key={manager.id}><span>{manager.name}</span><small>{manager.username ? `@${manager.username}` : manager.email}</small></li>)}</ul>
      </section>

      <section className="settings-panel">
        <div className="settings-panel-heading"><div><h2>People with direct access</h2><p>Find an existing account by username. Direct access works even if someone is outside the project’s organization.</p></div></div>
        {directMembers.length > 0 && <ul className="settings-access-list">{directMembers.map((member) => <li key={member.id}><span>{member.name}</span><small>{member.username ? `@${member.username}` : member.email}</small></li>)}</ul>}
        <form className="workspace-form settings-search-form" onSubmit={searchUsers}>
          <label>Search username<input value={usernameQuery} onChange={(event) => setUsernameQuery(event.target.value)} placeholder="Start with a username" autoComplete="off" /></label>
          <button type="submit" disabled={busy}>Search</button>
        </form>
        {searchResults.length > 0 && <ul className="settings-search-results">{searchResults.map((person) => {
          const existing = project.members?.find((member) => member.id === person.id)
          return <li key={person.id}>
            <div><strong>{person.name}</strong><span>@{person.username}</span></div>
            {existing?.role === 'project_manager' ? <span className="settings-role-label">Project manager</span> : <div className="settings-result-actions">
              {!existing && <button className="secondary" disabled={busy} onClick={() => addUser(person, 'member')}>Add to project</button>}
              <button disabled={busy} onClick={() => addUser(person, 'project_manager')}>{existing ? 'Make project manager' : 'Add as project manager'}</button>
            </div>}
          </li>
        })}</ul>}
      </section>

      <section className="settings-panel settings-danger-zone">
        <div><h2>Delete project</h2><p>Deletes this project and its work items. This cannot be undone.</p></div>
        <button className="danger-button" disabled={busy} onClick={deleteProject}>Delete project</button>
      </section>
    </>}
  </div>
}

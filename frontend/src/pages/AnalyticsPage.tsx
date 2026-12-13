// BEGIN SPRINT ANALYTICS (REMOVABLE)
import { useEffect, useState, type FormEvent } from 'react'
import Modal from '../components/Modal'
import { api, type Project } from '../api'

type Sprint = {
  id: number; name: string; team_id: number; team_name: string; goal: string;
  start_date: string; end_date: string; target_points: number; planned_points: number | null;
  status: string; planned_item_count: number; completed_item_count: number;
  current_committed_points: number; completed_points: number; remaining_committed_points: number; target_progress: number | null;
  scope_added_points: number; scope_removed_points: number
}
type Analytics = {
  teams: { id: number; name: string }[]
  sprints: Sprint[]
  velocity_by_team: { team_id: number; team_name: string; completed_sprints: number; average_velocity: number | null; recent_velocities: { sprint_id: number; sprint_name: string; points: number }[] }[]
  requirement_changes: { total: number; applied: number; pending: number; declined: number; affected_item_count: number; recent: {
    id: number; work_item_id: number; work_item_title: string; requester: string; rationale: string;
    proposed_description: string; status: string; created_at: string; affected_count: number
  }[] }
}

export default function AnalyticsPage({ projectId }: { projectId: number }) {
  const [creatingSprint, setCreatingSprint] = useState(false)
  const [project, setProject] = useState<Project | null>(null)
  const [analytics, setAnalytics] = useState<Analytics | null>(null)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')

  async function refresh() {
    const [nextProject, nextAnalytics] = await Promise.all([
      api<Project>(`/api/projects/${projectId}`),
      api<Analytics>(`/api/projects/${projectId}/analytics`),
    ])
    setProject(nextProject); setAnalytics(nextAnalytics)
  }

  useEffect(() => { refresh().catch((reason: Error) => setError(reason.message)) }, [projectId])

  async function createSprint(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const fields = new FormData(form)
    try {
      const sprint = await api<{ id: number }>(`/api/projects/${projectId}/sprints`, {
        method: 'POST',
        body: JSON.stringify({
          team_id: Number(fields.get('team_id')), name: fields.get('name'), goal: fields.get('goal'),
          start_date: fields.get('start_date'), end_date: fields.get('end_date'),
          target_points: Number(fields.get('target_points')),
        }),
      })
      form.reset(); setCreatingSprint(false); setMessage('Sprint created. Add work items and start it when planning is complete.')
      await refresh()
      window.location.hash = `sprint-${sprint.id}`
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not create sprint.') }
  }

  return <div className="analytics-page">
    <div className="work-list-toolbar"><div><h2>Analytics</h2><p>Sprint delivery, team velocity, and requirement changes.</p></div>{Boolean(project?.is_manager) && <button onClick={() => setCreatingSprint(true)}>Create sprint</button>}</div>
    {error && <p role="alert" className="notice error-notice">{error}</p>}
    {message && <p role="status" className="notice">{message}</p>}

    {!analytics && !error && <div className="page-loading" role="status">Loading analytics…</div>}
    {analytics && <>
    <section className="panel"><h2>Team velocity</h2>
      {!analytics?.velocity_by_team.length ? <p>Add a team to this project to start tracking team velocity.</p> :
        <div className="velocity-grid">{analytics.velocity_by_team.map((team) => <article className="velocity-card" key={team.team_id}>
          <p className="eyebrow">{team.team_name}</p>
          <p className="velocity-value">{team.average_velocity == null ? '—' : team.average_velocity.toFixed(1)}</p>
          <p>Average completed points across the last three completed sprints</p>
          {team.recent_velocities.length > 0 && <ul>{team.recent_velocities.map((sprint) =>
            <li key={sprint.sprint_id}><a href={`/projects/${projectId}/sprints/${sprint.sprint_id}`}>{sprint.sprint_name}</a><span>{sprint.points.toFixed(1)} points</span></li>
          )}</ul>}
        </article>)}</div>}
    </section>

    {creatingSprint && <Modal title="Create sprint" onClose={() => setCreatingSprint(false)}>{error && <p role="alert" className="notice error-notice">{error}</p>}
      {analytics?.teams.length === 0 ? <p>Assign a team to the project before creating a sprint.</p> : <form className="sprint-form" onSubmit={createSprint}>
        <label>Team<select name="team_id" required defaultValue=""><option value="" disabled>Choose a team</option>{analytics?.teams.map((team) => <option key={team.id} value={team.id}>{team.name}</option>)}</select></label>
        <label>Sprint name<input name="name" required maxLength={100} placeholder="Sprint 1" /></label>
        <label>Goal (optional)<textarea name="goal" maxLength={1000} rows={2} /></label>
        <label>Start date<input name="start_date" type="date" required /></label>
        <label>End date<input name="end_date" type="date" required /></label>
        <label>Target story points<input name="target_points" type="number" min="0" max="100000" step="0.5" required defaultValue="0" /></label>
        <button type="submit">Create sprint</button>
      </form>}
    </Modal>}

    <section className="panel"><h2>Sprints</h2>
      {!analytics?.sprints.length ? <p>No sprints created yet.</p> : <div className="sprint-list">{analytics.sprints.map((sprint) => <article className="sprint-card" id={`sprint-${sprint.id}`} key={sprint.id}>
        <div className="item-title-row"><div><p className="eyebrow">{sprint.team_name} · {sprint.start_date} to {sprint.end_date}</p><h3><a href={`/projects/${projectId}/sprints/${sprint.id}`}>{sprint.name}</a></h3></div><span className="status-label">{sprint.status}</span></div>
        {sprint.goal && <p>{sprint.goal}</p>}
        <div className="sprint-metrics"><span>Target <strong>{sprint.target_points.toFixed(1)} points</strong></span>
          {sprint.status === 'planned'
            ? <span>Planned <strong>{sprint.current_committed_points.toFixed(1)} points</strong></span>
            : <span>Committed at start <strong>{(sprint.planned_points ?? 0).toFixed(1)} points</strong></span>}
          {sprint.status !== 'planned' && <span>Delivered <strong>{sprint.completed_points.toFixed(1)} points</strong></span>}
          {sprint.status === 'active' && <><span>Current scope <strong>{sprint.current_committed_points.toFixed(1)} points</strong></span><span>Remaining <strong>{sprint.remaining_committed_points.toFixed(1)} points</strong></span></>}
          {sprint.target_progress != null && <span>Target progress <strong>{sprint.target_progress}%</strong></span>}
        </div>
        <p>{sprint.completed_item_count} completed of {sprint.planned_item_count} currently planned items</p>
        {sprint.status !== 'planned' && <p>Scope added {sprint.scope_added_points.toFixed(1)} points · Removed {sprint.scope_removed_points.toFixed(1)} points</p>}
      </article>)}</div>}
    </section>

    <section className="panel"><h2>Requirement changes</h2>
      <div className="analytics-summary">
        <p><strong>{analytics?.requirement_changes.total ?? 0}</strong><span> total requests</span></p>
        <p><strong>{analytics?.requirement_changes.applied ?? 0}</strong><span> applied</span></p>
        <p><strong>{analytics?.requirement_changes.pending ?? 0}</strong><span> awaiting review</span></p>
        <p><strong>{analytics?.requirement_changes.affected_item_count ?? 0}</strong><span> distinct affected items</span></p>
        <p><strong>{analytics?.requirement_changes.declined ?? 0}</strong><span> declined</span></p>
      </div>
      <details className="analytics-recent"><summary>Recent requirement changes</summary>
      {!analytics?.requirement_changes.recent.length ? <p>No requirement changes recorded.</p> : <div className="request-list">{analytics.requirement_changes.recent.map((change) =>
        <article className="request-card" key={change.id}>
          <div className="item-title-row"><h3><a href={`/projects/${projectId}/items/${change.work_item_id}`}>{change.work_item_title}</a></h3><span className="status-label">{change.status.replaceAll('_', ' ')}</span></div>
          <p>Requested by {change.requester} · {new Date(change.created_at + 'Z').toLocaleString()}</p>
          <p>{change.rationale}</p>
          <details><summary>Proposed requirement</summary><p className="item-description">{change.proposed_description}</p></details>
          <p>{change.affected_count} other work item{change.affected_count === 1 ? '' : 's'} flagged</p>
        </article>
      )}</div>}
      </details>
    </section>
    </>}
  </div>
}
// END SPRINT ANALYTICS (REMOVABLE)

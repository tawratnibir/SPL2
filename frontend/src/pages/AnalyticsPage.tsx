import { useEffect, useState } from 'react'
import { api, progressStates, type Project, type Sprint, type WorkItem } from '../api'
import SprintEditor from '../components/SprintEditor'

type SprintMetrics = Sprint & { current_committed_points: number; completed_points: number; completed_item_count: number; planned_item_count: number; scope_added_points: number; scope_removed_points: number; scope_estimate_change: number }
type Analytics = {
  summary: { work_item_count: number; team_estimated_points: number; awaiting_confirmation: number; finished_points: number; blocked_count: number; historical: boolean }
  progress: Record<WorkItem['status'], number>
  pending_items: WorkItem[]; blocked_items: WorkItem[]
  teams: { id: number; name: string }[]; sprints: SprintMetrics[]
  velocity_by_team: { team_id: number; team_name: string; completed_sprints: number; average_velocity: number | null; recent_velocities: { sprint_id: number; sprint_name: string; points: number }[] }[]
  requirement_changes: { total: number; applied: number; pending: number; declined: number; affected_item_count: number; recent: { id: number; work_item_id: number; work_item_title: string; requester: string; rationale: string; proposed_description: string; status: string; created_at: string; affected_count: number }[] }
}
export default function AnalyticsPage({ projectId }: { projectId: number }) {
  const [project, setProject] = useState<Project | null>(null)
  const [analytics, setAnalytics] = useState<Analytics | null>(null)
  const [teamFilter, setTeamFilter] = useState('')
  const [sprintFilter, setSprintFilter] = useState('')
  const [creating, setCreating] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  useEffect(() => {
    let active = true
    setLoading(true); setError('')
    const query = new URLSearchParams()
    if (teamFilter) query.set('team_id', teamFilter)
    if (sprintFilter) query.set('sprint_id', sprintFilter)
    Promise.all([api<Project>(`/api/projects/${projectId}`), api<Analytics>(`/api/projects/${projectId}/analytics?${query}`)])
      .then(([p, a]) => { if (active) { setProject(p); setAnalytics(a) } })
      .catch((reason: Error) => { if (active) setError(reason.message) })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [projectId, teamFilter, sprintFilter])
  const selectedSprint = analytics?.sprints.find((s) => String(s.id) === sprintFilter)
  const sprints = analytics?.sprints.filter((s) => (!teamFilter || s.teams.some((t) => String(t.id) === teamFilter)) && (!sprintFilter || String(s.id) === sprintFilter)) ?? []
  const metrics = analytics ? [
    { label: 'Work items', value: analytics.summary.work_item_count, help: 'In the selected scope' },
    { label: 'Team-estimated points', value: analytics.summary.team_estimated_points, help: analytics.summary.historical ? 'Saved sprint scope' : 'Current confirmed estimates' },
    { label: 'Awaiting confirmation', value: analytics.summary.awaiting_confirmation, help: 'Missing or outdated estimates' },
    { label: 'Completed points', value: analytics.summary.finished_points, help: analytics.summary.historical ? 'Saved sprint delivery' : 'Confirmed points in Done' },
  ] : []
  return <div className="analytics-page planning-analytics">
    <div className="work-list-toolbar"><div><h2>Project analytics</h2><p>Work, estimates, and sprint delivery in one place.</p></div>{Boolean(project?.is_manager) && <button onClick={() => setCreating(true)}>Create sprint</button>}</div>
    <div className="analytics-filters"><label>Team<select value={teamFilter} onChange={(e) => setTeamFilter(e.target.value)}><option value="">All teams</option>{analytics?.teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></label><label>Sprint<select value={sprintFilter} onChange={(e) => setSprintFilter(e.target.value)}><option value="">Entire project</option>{analytics?.sprints.map((s) => <option key={s.id} value={s.id}>{s.name} · {s.status}</option>)}</select></label><span role="status">{loading ? 'Updating analytics…' : selectedSprint ? `${selectedSprint.name} · ${selectedSprint.status}` : 'Current project progress'}</span></div>
    {error && <p role="alert" className="notice error-notice">{error}</p>}
    {!analytics && loading && <div className="page-loading">Loading analytics…</div>}
    {analytics && <div aria-busy={loading} className={loading ? 'analytics-updating' : ''}>
      {analytics.summary.historical && <p className="form-help">This is a closed sprint snapshot. Reopened items do not rewrite its delivered points.</p>}
      <div className="analytics-headlines">{metrics.map((m) => <article key={m.label}><p>{m.label}</p><strong>{Number.isInteger(m.value) ? m.value : m.value.toFixed(1)}</strong><span>{m.help}</span></article>)}</div>
      <section className="panel progress-distribution"><div className="section-heading"><h2>Work-item progress</h2><span>{analytics.summary.blocked_count} blocked</span></div>
        <div className="progress-track" aria-label="Work items by progress state">{progressStates.map((state) => analytics.progress[state.value] > 0 && <span key={state.value} className={`progress-segment state-${state.value}`} style={{ flexGrow: analytics.progress[state.value] }} title={`${state.label}: ${analytics.progress[state.value]}`} />)}</div>
        <div className="progress-legend">{progressStates.map((state) => <span key={state.value}><i className={`state-${state.value}`} />{state.label}<strong>{analytics.progress[state.value]}</strong></span>)}</div>
      </section>
      {(analytics.pending_items.length > 0 || analytics.blocked_items.length > 0) && <section className="panel analytics-attention"><h2>Needs attention</h2>
        {analytics.pending_items.length > 0 && <details open><summary>{analytics.pending_items.length} work item{analytics.pending_items.length === 1 ? '' : 's'} awaiting estimate confirmation</summary><ul className="analytics-action-list">{analytics.pending_items.map((item) => <li key={item.id}><a href={`/projects/${projectId}/items/${item.id}`}>#{item.id} {item.title}</a><span>{item.accepted_points == null ? 'No team estimate' : `${item.accepted_points} points · Needs reconfirmation`}</span></li>)}</ul></details>}
        {analytics.blocked_items.length > 0 && <details><summary>{analytics.blocked_items.length} blocked work item{analytics.blocked_items.length === 1 ? '' : 's'}</summary><ul className="analytics-action-list">{analytics.blocked_items.map((item) => <li key={item.id}><a href={`/projects/${projectId}/items/${item.id}`}>#{item.id} {item.title}</a><span>{item.blocked_reason}</span></li>)}</ul></details>}
      </section>}
      <section className="panel"><div className="section-heading"><h2>Sprints</h2><span>{sprints.length}</span></div>{!sprints.length ? <p>No sprints in this scope.</p> : <div className="sprint-summary-list">{sprints.map((sprint) => <article key={sprint.id}><div className="item-title-row"><div><h3><a href={`/projects/${projectId}/sprints/${sprint.id}`}>{sprint.name}</a></h3><p>{sprint.team_name} · {sprint.start_date} – {sprint.end_date}</p></div><span className="status-label">{sprint.status === 'planned' ? 'Planning' : sprint.status}</span></div>
        {sprint.goal && <p>{sprint.goal}</p>}<div className="sprint-summary-footer"><span>Scrum master {sprint.scrum_master ? <a href={`/projects/${projectId}/people/${sprint.scrum_master.id}`}>{sprint.scrum_master.name}</a> : 'Not assigned'}</span><span>{sprint.completed_item_count}/{sprint.planned_item_count} items finished</span><strong>{sprint.completed_points.toFixed(1)} delivered points</strong></div>
        {sprint.status === 'planned' && sprint.start_blockers.length > 0 && <p className="form-help">{sprint.start_blockers.length} planning check{sprint.start_blockers.length === 1 ? '' : 's'} to resolve before starting. <a href={`/projects/${projectId}/sprints/${sprint.id}`}>Review sprint plan</a></p>}
      </article>)}</div>}</section>
      <section className="panel"><h2>Team velocity</h2><p className="form-help">Average delivered points from each team’s last three completed sprints. Every work item is credited to one reporting team.</p><div className="velocity-grid">{analytics.velocity_by_team.filter((t) => !teamFilter || String(t.team_id) === teamFilter).map((team) => <article className="velocity-card" key={team.team_id}><h3>{team.team_name}</h3><p className="velocity-value">{team.average_velocity == null ? '—' : team.average_velocity.toFixed(1)}</p><p>{team.completed_sprints ? `${team.completed_sprints} completed sprints` : 'No completed sprints yet'}</p>{team.recent_velocities.length > 0 && <ul>{team.recent_velocities.map((sprint) => <li key={sprint.sprint_id}><a href={`/projects/${projectId}/sprints/${sprint.sprint_id}`}>{sprint.sprint_name}</a><span>{sprint.points.toFixed(1)} points</span></li>)}</ul>}</article>)}</div>{analytics.teams.length === 0 && <p>Add project teams to track velocity.</p>}</section>
      <section className="panel"><h2>Requirement changes</h2><div className="change-total-row"><span><strong>{analytics.requirement_changes.total}</strong> requests</span><span><strong>{analytics.requirement_changes.applied}</strong> accepted</span><span><strong>{analytics.requirement_changes.pending}</strong> awaiting review</span><span><strong>{analytics.requirement_changes.affected_item_count}</strong> affected items</span><span><strong>{analytics.requirement_changes.declined}</strong> declined</span></div><details className="analytics-recent"><summary>Recent changes</summary>{!analytics.requirement_changes.recent.length ? <p>No requirement changes in this scope.</p> : <ul className="analytics-action-list">{analytics.requirement_changes.recent.map((change) => <li key={change.id}><div><a href={`/projects/${projectId}/items/${change.work_item_id}`}>{change.work_item_title}</a><p>{change.rationale}</p><small>{change.requester} · {change.affected_count} other items flagged</small></div><span className="status-label">{change.status.replaceAll('_', ' ')}</span></li>)}</ul>}</details></section>
    </div>}
    {creating && <SprintEditor projectId={projectId} onClose={() => setCreating(false)} onSaved={(sprint) => { setCreating(false); window.history.pushState({}, '', `/projects/${projectId}/sprints/${sprint.id}`); window.dispatchEvent(new Event('app:navigate')); window.scrollTo(0, 0) }} />}
  </div>
}

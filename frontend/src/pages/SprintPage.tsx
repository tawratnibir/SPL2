// BEGIN SPRINT ANALYTICS (REMOVABLE)
import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { api, type Project, type WorkItem } from '../api'

type SprintItem = WorkItem & {
  committed_points: number
  completed_points: number | null
  added_at: string
  removed_at: string | null
  completed_at: string | null
}
type Sprint = {
  id: number
  name: string
  team_id: number
  team_name: string
  goal: string
  start_date: string
  end_date: string
  target_points: number
  planned_points: number | null
  status: 'planned' | 'active' | 'completed'
  items: SprintItem[]
}

export default function SprintPage({ projectId, sprintId }: { projectId: number; sprintId: number }) {
  const [project, setProject] = useState<Project | null>(null)
  const [sprint, setSprint] = useState<Sprint | null>(null)
  const [workItems, setWorkItems] = useState<WorkItem[]>([])
  const [selected, setSelected] = useState<number[]>([])
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')

  async function refresh() {
    const [nextProject, nextSprint, nextItems] = await Promise.all([
      api<Project>(`/api/projects/${projectId}`),
      api<Sprint>(`/api/projects/${projectId}/sprints/${sprintId}`),
      api<WorkItem[]>(`/api/projects/${projectId}/items`),
    ])
    setProject(nextProject)
    setSprint(nextSprint)
    setWorkItems(nextItems)
    setSelected([])
  }

  useEffect(() => { refresh().catch((reason: Error) => setError(reason.message)) }, [projectId, sprintId])

  const activeItemIds = useMemo(() => new Set(
    sprint?.items.filter((item) => item.removed_at === null).map((item) => item.id) ?? [],
  ), [sprint])
  const availableItems = workItems.filter((item) =>
    item.accepted_points !== null && item.status !== 'done' && !activeItemIds.has(item.id),
  )
  const liveItems = sprint?.items.filter((item) => item.removed_at === null) ?? []
  const completedPoints = sprint?.items.reduce((total, item) => total + (item.completed_points ?? 0), 0) ?? 0
  const committedAtStart = sprint?.planned_points ?? liveItems.reduce((total, item) => total + item.committed_points, 0)
  const currentCommitted = liveItems.reduce((total, item) => total + item.committed_points, 0)
  const remaining = liveItems.reduce((total, item) => total + (item.completed_points == null ? item.committed_points : 0), 0)
  const targetProgress = sprint?.target_points ? Math.round(completedPoints / sprint.target_points * 100) : null

  async function addItems(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError(''); setMessage('')
    try {
      await api(`/api/projects/${projectId}/sprints/${sprintId}/items`, {
        method: 'POST', body: JSON.stringify({ work_item_ids: selected }),
      })
      setMessage(`${selected.length} work item${selected.length === 1 ? '' : 's'} added to the sprint.`)
      await refresh()
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not plan these items.') }
  }

  async function changeStatus(item: SprintItem, status: WorkItem['status']) {
    setError(''); setMessage('')
    try {
      await api(`/api/projects/${projectId}/items/${item.id}/status`, {
        method: 'PATCH', body: JSON.stringify({ status }),
      })
      await refresh()
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not update work item status.') }
  }

  async function updateSprint(action: 'start' | 'complete') {
    setError(''); setMessage('')
    try {
      await api(`/api/projects/${projectId}/sprints/${sprintId}/${action}`, { method: 'POST' })
      setMessage(action === 'start' ? 'Sprint started.' : 'Sprint completed.')
      await refresh()
    } catch (reason) { setError(reason instanceof Error ? reason.message : `Could not ${action} the sprint.`) }
  }

  async function removeItem(item: SprintItem) {
    setError(''); setMessage('')
    try {
      await api(`/api/projects/${projectId}/sprints/${sprintId}/items/${item.id}`, { method: 'DELETE' })
      setMessage(`Removed “${item.title}” from the sprint.`)
      await refresh()
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not remove the work item.') }
  }

  if (!sprint) return <><p><a href={`/projects/${projectId}/analytics`}>Back to analytics</a></p><p>{error || 'Loading sprint…'}</p></>

  return <>
    <p><a href={`/projects/${projectId}/analytics`}>Project analytics</a> · <a href={`/projects/${projectId}`}>{project?.name ?? 'Project'}</a></p>
    <p className="eyebrow">{sprint.team_name} · {sprint.start_date} to {sprint.end_date}</p>
    <div className="sprint-page-heading"><div><h1>{sprint.name}</h1>{sprint.goal && <p>{sprint.goal}</p>}</div><span className="status-label">{sprint.status}</span></div>
    {error && <p role="alert" className="notice error-notice">{error}</p>}
    {message && <p role="status" className="notice">{message}</p>}

    <section className="panel"><h2>Sprint progress</h2>
      <div className="sprint-metrics">
        <span>Target <strong>{sprint.target_points.toFixed(1)} points</strong></span>
        <span>{sprint.status === 'planned' ? 'Planned' : 'Committed at start'} <strong>{committedAtStart.toFixed(1)} points</strong></span>
        {sprint.status !== 'planned' && <span>Current scope <strong>{currentCommitted.toFixed(1)} points</strong></span>}
        <span>Completed <strong>{completedPoints.toFixed(1)} points</strong></span>
        {sprint.status === 'active' && <span>Remaining <strong>{remaining.toFixed(1)} points</strong></span>}
        {targetProgress !== null && <span>Target progress <strong>{targetProgress}%</strong></span>}
        <span>Work items <strong>{liveItems.length}</strong></span>
      </div>
      {Boolean(project?.is_manager) && <div className="button-row sprint-controls">
        {sprint.status === 'planned' && <button onClick={() => void updateSprint('start')}>Start sprint</button>}
        {sprint.status === 'active' && <button onClick={() => void updateSprint('complete')}>Complete sprint</button>}
      </div>}
    </section>

    {Boolean(project?.is_manager) && sprint.status !== 'completed' && <section className="panel"><h2>Plan work items</h2>
      <p>Only items with team-decided story points can be planned.</p>
      {availableItems.length === 0 ? <p>No eligible work items are available.</p> : <form className="sprint-planner" onSubmit={addItems}>
        <fieldset className="sprint-select-list"><legend>Choose work items</legend>
          {availableItems.map((item) => <label className="sprint-item-option" key={item.id}>
            <input type="checkbox" checked={selected.includes(item.id)} onChange={(event) => setSelected((current) => event.target.checked
              ? [...current, item.id] : current.filter((id) => id !== item.id))} />
            <span><strong>{item.title}</strong><small>{item.accepted_points?.toFixed(1)} team-decided points</small></span>
          </label>)}
        </fieldset>
        <button type="submit" disabled={selected.length === 0}>Add selected items</button>
      </form>}
    </section>}

    <section className="panel"><h2>Work items</h2>
      {sprint.items.length === 0 ? <p>No work items planned yet.</p> : <div className="sprint-item-list">
        {sprint.items.map((item) => <article className={`sprint-item-card${item.removed_at ? ' removed' : ''}`} key={item.id}>
          <div className="sprint-item-main"><div><p className="eyebrow">{item.removed_at ? 'Removed from sprint' : 'Committed'} · {item.committed_points.toFixed(1)} points</p>
            <h3><a href={`/projects/${projectId}/items/${item.id}`}>{item.title}</a></h3><p>{item.description}</p></div>
            {!item.removed_at && <label className="status-select">Status<select disabled={sprint.status === 'completed'} value={item.status} onChange={(event) => void changeStatus(item, event.target.value as WorkItem['status'])}>
              <option value="backlog">Backlog</option><option value="in_progress">In progress</option><option value="done">Done</option>
            </select></label>}
          </div>
          {item.completed_points !== null && <p>Completed at {item.completed_points.toFixed(1)} team-decided points</p>}
          {Boolean(project?.is_manager) && sprint.status !== 'completed' && !item.removed_at && <button className="secondary" onClick={() => void removeItem(item)}>Remove from sprint</button>}
        </article>)}
      </div>}
    </section>
  </>
}
// END SPRINT ANALYTICS (REMOVABLE)

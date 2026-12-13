import { useEffect, useState, type FormEvent } from 'react'
import { api, progressStates, type Sprint, type SprintItem, type WorkItem } from '../api'
import Modal from '../components/Modal'
import SprintEditor from '../components/SprintEditor'

export default function SprintPage({ projectId, sprintId }: { projectId: number; sprintId: number }) {
  const [sprint, setSprint] = useState<Sprint | null>(null)
  const [items, setItems] = useState<WorkItem[]>([])
  const [sprints, setSprints] = useState<Sprint[]>([])
  const [selected, setSelected] = useState<number[]>([])
  const [editing, setEditing] = useState(false)
  const [closing, setClosing] = useState<'complete' | 'cancel' | null>(null)
  const [progressItem, setProgressItem] = useState<SprintItem | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  async function refresh() {
    const [next, allItems, allSprints] = await Promise.all([
      api<Sprint>(`/api/projects/${projectId}/sprints/${sprintId}`),
      api<WorkItem[]>(`/api/projects/${projectId}/items`), api<Sprint[]>(`/api/projects/${projectId}/sprints`),
    ])
    setSprint(next); setItems(allItems); setSprints(allSprints); setSelected([])
  }
  useEffect(() => { setSprint(null); refresh().catch((reason: Error) => setError(reason.message)) }, [projectId, sprintId])
  async function mutate(path: string, method: string, body?: unknown) {
    if (busy) return
    setBusy(true); setError(''); setMessage('')
    try {
      await api(`/api/projects/${projectId}${path}`, { method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })
      await refresh(); setClosing(null); setProgressItem(null)
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not update the sprint.'); throw reason }
    finally { setBusy(false) }
  }
  async function addItems(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    try { await mutate(`/sprints/${sprintId}/items`, 'POST', { work_item_ids: selected }); setMessage('Work items added to the sprint.') } catch { /* Error shown above. */ }
  }
  async function closeSprint(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const destination = new FormData(event.currentTarget).get('destination')
    try { await mutate(`/sprints/${sprintId}/${closing}`, 'POST', { move_to_sprint_id: destination ? Number(destination) : null }); setMessage('Sprint closed. Unfinished work was moved to the selected destination.') } catch { /* Error shown in dialog. */ }
  }
  async function saveProgress(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const fields = new FormData(event.currentTarget)
    try { await mutate(`/items/${progressItem?.id}/status`, 'PATCH', { status: fields.get('status'), reason: fields.get('reason'), blocked_reason: fields.get('blocked_reason') }) } catch { /* Error shown in dialog. */ }
  }
  if (!sprint) return <div className="page-loading" role="status">{error || 'Loading sprint…'}</div>
  const closed = sprint.status === 'completed' || sprint.status === 'cancelled'
  const live = sprint.items.filter((item) => !item.removed_at)
  const available = items.filter((item) => item.status !== 'done' && !live.some((i) => i.id === item.id) && (!item.sprint || item.sprint.id === sprintId) && (sprint.status !== 'active' || item.estimate_confirmed))
  const completed = live.filter((item) => item.completed_points != null)
  const delivered = completed.reduce((sum, item) => sum + (item.completed_points ?? 0), 0)
  const current = live.reduce((sum, item) => sum + (sprint.status === 'planned' ? item.estimate_confirmed ? item.accepted_points ?? 0 : 0 : item.committed_points), 0)
  const destinations = sprints.filter((s) => s.id !== sprintId && s.status === 'planned' && s.can_manage)
  return <div className="sprint-detail-page">
    <p className="repo-breadcrumb"><a href={`/projects/${projectId}/analytics`}>Analytics</a><span>/</span><span>{sprint.name}</span></p>
    <div className="work-list-toolbar"><div><h2>{sprint.name}</h2><p>{sprint.team_name} · {sprint.start_date} – {sprint.end_date}</p></div><div className="planning-actions"><span className="status-label">{sprint.status === 'planned' ? 'Planning' : sprint.status}</span>{sprint.can_manage && sprint.status === 'planned' && <button onClick={() => setEditing(true)}>Edit sprint plan</button>}</div></div>
    {error && !closing && !progressItem && <p className="notice error-notice" role="alert">{error}</p>}{message && <p className="notice" role="status">{message}</p>}
    <section className="panel sprint-goal-panel"><h3>Sprint goal</h3><p>{sprint.goal || 'No written goal yet.'}</p><p className="form-help">Scrum master: {sprint.scrum_master ? <a href={`/projects/${projectId}/people/${sprint.scrum_master.id}`}>{sprint.scrum_master.name}</a> : 'Not assigned'}</p></section>
    <div className="analytics-headlines"><article><p>Work items</p><strong>{live.length}</strong><span>{completed.length} finished</span></article><article><p>{sprint.status === 'planned' ? 'Confirmed plan' : 'Committed at start'}</p><strong>{(sprint.planned_points ?? current).toFixed(1)}</strong><span>Team-decided story points</span></article><article><p>Completed points</p><strong>{delivered.toFixed(1)}</strong><span>{closed ? 'Saved sprint delivery' : 'Delivered so far'}</span></article><article><p>Target</p><strong>{sprint.target_points.toFixed(1)}</strong><span>{sprint.target_points ? `${Math.round(delivered / sprint.target_points * 100)}% delivered` : 'No target set'}</span></article></div>
    {sprint.status === 'active' && <p className="form-help">Current scope: {current.toFixed(1)} points · {sprint.scope_events.length} scope changes since start.</p>}
    {closed && <p className="form-help">Historical sprint snapshot. Reopening work items does not alter this sprint’s delivery.</p>}
    {sprint.status === 'planned' && <section className="panel sprint-readiness"><h3>Before the sprint starts</h3>{sprint.start_blockers.length ? <ul>{sprint.start_blockers.map((blocker, i) => <li key={i}>{blocker.item_id ? <><a href={`/projects/${projectId}/items/${blocker.item_id}`}>#{blocker.item_id} {blocker.title}</a><span>{blocker.reason}</span></> : <span>{blocker.title}</span>}</li>)}</ul> : <p>Every work item has a confirmed estimate and reporting team. This sprint is ready.</p>}</section>}
    {sprint.can_manage && !closed && <div className="planning-actions sprint-lifecycle-actions">{sprint.status === 'planned' ? <button disabled={busy || sprint.start_blockers.length > 0} onClick={() => void mutate(`/sprints/${sprintId}/start`, 'POST').catch(() => {})}>Start sprint</button> : <button disabled={busy} onClick={() => { setError(''); setClosing('complete') }}>Complete sprint</button>}<button className="secondary" onClick={() => { setError(''); setClosing('cancel') }}>Cancel sprint</button></div>}
    {sprint.can_manage && !closed && <details className="panel sprint-planning-disclosure"><summary>Add work items to the sprint</summary><p className="form-help">Planning can include unconfirmed items. All estimates must be confirmed before starting.</p>{available.length ? <form onSubmit={addItems}><fieldset className="sprint-select-list"><legend>Available work items</legend>{available.map((item) => <label className="sprint-item-option" key={item.id}><input type="checkbox" checked={selected.includes(item.id)} onChange={(event) => setSelected((current) => event.target.checked ? [...current, item.id] : current.filter((id) => id !== item.id))} /><span><strong>#{item.id} {item.title}</strong><small>{item.estimate_confirmed ? `${item.accepted_points} confirmed points` : 'Needs estimate confirmation'}</small></span></label>)}</fieldset><button disabled={busy || !selected.length}>Add selected work items</button></form> : <p>No available work items.</p>}</details>}
    <section className="panel"><div className="section-heading"><h2>Sprint work items</h2><span>{live.length}</span></div>{!live.length ? <p>No work items selected yet.</p> : <ul className="sprint-work-list">{live.map((item) => <li key={item.id}><div><a href={`/projects/${projectId}/items/${item.id}`}><strong>#{item.id} {item.title}</strong></a><p><span className="status-label">{item.status.replaceAll('_', ' ')}</span>{item.blocked_reason && !closed && <span className="blocked-badge">Blocked</span>}<span>{closed || sprint.status === 'active' ? `${item.committed_points} committed points` : item.estimate_confirmed ? `${item.accepted_points} confirmed points` : 'Awaiting estimate confirmation'}</span></p>{closed && item.current_status !== item.status && <small>Current work-item state: {item.current_status?.replaceAll('_', ' ')}</small>}</div><div className="planning-actions">{!closed && item.can_update_progress && <button className="secondary" onClick={() => { setError(''); setProgressItem(item) }}>{item.status === 'done' ? 'Reopen' : 'Update progress'}</button>}{!closed && sprint.can_manage && item.completed_points == null && <button className="secondary" disabled={busy} onClick={() => void mutate(`/sprints/${sprintId}/items/${item.id}`, 'DELETE').catch(() => {})}>Remove</button>}</div></li>)}</ul>}
      {sprint.items.some((i) => i.removed_at) && <details><summary>Removed work items</summary><ul className="analytics-action-list">{sprint.items.filter((i) => i.removed_at).map((item) => <li key={item.id}><a href={`/projects/${projectId}/items/${item.id}`}>{item.title}</a><span>{item.committed_points} points</span></li>)}</ul></details>}
    </section>
    {sprint.scope_events.length > 0 && <details className="panel"><summary>Scope changes after sprint start ({sprint.scope_events.length})</summary><ul className="analytics-action-list">{sprint.scope_events.map((event) => <li key={event.id}><div><a href={`/projects/${projectId}/items/${event.work_item_id}`}>{event.title}</a><p>{event.event_type.replaceAll('_', ' ')} · {event.before_points} → {event.after_points} points</p></div><span>{event.actor}</span></li>)}</ul></details>}
    {editing && <SprintEditor projectId={projectId} sprint={sprint} onClose={() => setEditing(false)} onSaved={async () => { await refresh(); setEditing(false) }} />}
    {closing && <Modal title={closing === 'complete' ? 'Complete sprint' : 'Cancel sprint'} onClose={() => setClosing(null)}>{error && <p role="alert" className="notice error-notice">{error}</p>}<p>Delivery will be saved. Choose where unfinished work should go.</p><form className="workspace-form" onSubmit={closeSprint}><label>Unfinished work<select name="destination"><option value="">Return to project backlog</option>{destinations.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label><button disabled={busy}>{busy ? 'Closing…' : closing === 'complete' ? 'Complete sprint' : 'Cancel sprint'}</button></form></Modal>}
    {progressItem && <Modal title={progressItem.status === 'done' ? 'Reopen work item' : 'Update progress'} onClose={() => setProgressItem(null)}>{error && <p role="alert" className="notice error-notice">{error}</p>}<form className="workspace-form" onSubmit={saveProgress}><label>Progress<select name="status" defaultValue={progressItem.status === 'done' ? 'in_progress' : progressItem.status}>{progressStates.filter((s) => progressItem.status !== 'done' || s.value !== 'done').map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}</select></label><label>{progressItem.status === 'done' ? 'Why are you reopening this item?' : 'Update note (optional)'}<textarea name="reason" required={progressItem.status === 'done'} maxLength={2000} /></label><label>Blocked reason (empty if unblocked)<textarea name="blocked_reason" defaultValue={progressItem.blocked_reason} maxLength={2000} /></label><button disabled={busy}>Save progress</button></form></Modal>}
  </div>
}

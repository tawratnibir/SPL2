import { useEffect, useState, type FormEvent } from 'react'
import { api, progressStates, type WorkItem, type ProjectPeople } from '../api'
import Modal from './Modal'
import Avatar from './Avatar'

export default function WorkItemPlanning({ projectId, item, onUpdated }: { projectId: number; item: WorkItem; onUpdated: () => Promise<void> }) {
  const [options, setOptions] = useState<ProjectPeople | null>(null)
  const [dialog, setDialog] = useState<'progress' | 'assignments' | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [teams, setTeams] = useState<number[]>([])
  useEffect(() => {
    if (dialog === 'assignments') api<ProjectPeople>(`/api/projects/${projectId}/people`).then(setOptions).catch((reason: Error) => setError(reason.message))
  }, [dialog, projectId])
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const fields = new FormData(event.currentTarget)
    setBusy(true); setError('')
    try {
      await api(`/api/projects/${projectId}/items/${item.id}/${dialog === 'progress' ? 'status' : 'assignments'}`, {
        method: 'PATCH', body: JSON.stringify(dialog === 'progress' ? {
          status: fields.get('status'), reason: fields.get('reason'), blocked_reason: fields.get('blocked_reason'),
        } : {
          team_ids: teams, developer_ids: fields.getAll('developers').map(Number),
          reporting_team_id: fields.get('reporting_team') ? Number(fields.get('reporting_team')) : null,
        }),
      })
      await onUpdated(); setDialog(null)
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not update this work item.') }
    finally { setBusy(false) }
  }
  async function join() {
    setBusy(true); setError('')
    try { await api(`/api/projects/${projectId}/items/${item.id}/claim`, { method: 'POST' }); await onUpdated() }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not join this work item.') }
    finally { setBusy(false) }
  }
  return <section className="item-planning-panel">
    <div className="item-progress-row"><div><span className={`item-status status-${item.status}`}>{progressStates.find((s) => s.value === item.status)?.label}</span>{item.blocked_reason && <span className="blocked-badge">Blocked</span>}
      <span className={`estimate-state ${item.estimate_confirmed ? 'confirmed' : 'pending'}`}>{item.estimate_confirmed ? 'Estimate confirmed' : item.accepted_points == null ? 'Awaiting team estimate' : 'Estimate needs reconfirmation'}</span></div>
      <div className="planning-actions">{item.can_update_progress ? <button disabled={busy} onClick={() => { setError(''); setDialog('progress') }}>{item.status === 'done' ? 'Reopen item' : 'Update progress'}</button> : <button disabled={busy} onClick={() => void join()}>Work on this item</button>}
      {item.can_manage_assignments && <button className="secondary" onClick={() => { setTeams(item.teams.map((t) => t.id)); setError(''); setDialog('assignments') }}>Edit assignments</button>}</div>
    </div>
    {item.blocked_reason && <p className="blocked-explanation">{item.blocked_reason}</p>}
    <dl className="item-assignment-summary"><div><dt>Teams</dt><dd>{item.teams.length ? item.teams.map((t) => <span className="assignment-chip" key={t.id}>{t.name}{t.id === item.reporting_team_id && <small>Reporting team</small>}</span>) : 'Unassigned'}</dd></div>
      <div><dt>Developers</dt><dd>{item.developers.length ? item.developers.map((person) => <a className="assignment-chip" key={person.id} href={`/projects/${projectId}/people/${person.id}`}><Avatar name={person.name} photoUrl={person.photo_url} className="inline-avatar" />{person.name}</a>) : 'No developers assigned'}</dd></div>
      <div><dt>Sprint</dt><dd>{item.sprint ? <a href={`/projects/${projectId}/sprints/${item.sprint.id}`}>{item.sprint.name}</a> : 'Not in a sprint'}</dd></div>
    </dl>
    {error && !dialog && <p role="alert" className="notice error-notice">{error}</p>}
    {dialog && <Modal title={dialog === 'progress' ? item.status === 'done' ? 'Reopen work item' : 'Update progress' : 'Work item assignments'} onClose={() => setDialog(null)}>
      {error && <p role="alert" className="notice error-notice">{error}</p>}
      <form className="workspace-form" onSubmit={save}>{dialog === 'progress' ? <>
        <label>Progress<select name="status" defaultValue={item.status === 'done' ? 'in_progress' : item.status}>{progressStates.filter((s) => item.status !== 'done' || s.value !== 'done').map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}</select></label>
        <label>{item.status === 'done' ? 'Why is this item being reopened?' : 'Update note (optional)'}<textarea name="reason" rows={3} maxLength={2000} required={item.status === 'done'} /></label>
        <label>Blocked reason (leave empty if unblocked)<textarea name="blocked_reason" rows={2} maxLength={2000} defaultValue={item.blocked_reason} /></label>
      </> : options ? <>
        <fieldset><legend>Assigned teams</legend>{options.teams.map((team) => <label className="check-row" key={team.id}><input type="checkbox" checked={teams.includes(team.id)} onChange={(event) => setTeams((current) => event.target.checked ? [...current, team.id] : current.filter((id) => id !== team.id))} />{team.name}</label>)}</fieldset>
        <label>Reporting team<select name="reporting_team" defaultValue={item.reporting_team_id ?? ''}><option value="">Not selected</option>{options.teams.filter((t) => teams.includes(t.id)).map((team) => <option key={team.id} value={team.id}>{team.name}</option>)}</select></label><p className="form-help">Points are counted once. The reporting team receives the sprint velocity attribution.</p>
        <fieldset><legend>Developers</legend>{options.people.map((person) => <label className="check-row" key={person.id}><input type="checkbox" name="developers" value={person.id} defaultChecked={item.developers.some((p) => p.id === person.id)} />{person.name} {person.username && <small>@{person.username}</small>}</label>)}</fieldset>
      </> : <p>Loading project members…</p>}
      <button type="submit" disabled={busy || (dialog === 'assignments' && !options)}>{busy ? 'Saving…' : 'Save changes'}</button></form>
    </Modal>}
  </section>
}

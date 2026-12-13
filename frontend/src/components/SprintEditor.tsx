import { useEffect, useState, type FormEvent } from 'react'
import { api, type ProjectPeople, type Sprint } from '../api'
import Modal from './Modal'

export default function SprintEditor({ projectId, sprint, onClose, onSaved }: { projectId: number; sprint?: Sprint; onClose: () => void; onSaved: (sprint: Sprint) => Promise<void> | void }) {
  const [options, setOptions] = useState<ProjectPeople | null>(null)
  const [teams, setTeams] = useState<number[]>(sprint?.teams.map((t) => t.id) ?? [])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    api<ProjectPeople>(`/api/projects/${projectId}/people`).then(setOptions).catch((reason: Error) => setError(reason.message))
  }, [projectId])
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    if (!teams.length) { setError('Choose at least one team.'); return }
    const fields = new FormData(event.currentTarget)
    setBusy(true); setError('')
    try {
      const result = await api<Sprint>(`/api/projects/${projectId}/sprints${sprint ? `/${sprint.id}` : ''}`, {
        method: sprint ? 'PATCH' : 'POST', body: JSON.stringify({
          name: fields.get('name'), goal: fields.get('goal'), team_ids: teams,
          scrum_master_id: Number(fields.get('scrum_master_id')), start_date: fields.get('start_date'), end_date: fields.get('end_date'), target_points: Number(fields.get('target_points')),
        }),
      })
      await onSaved(result)
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not save this sprint.') }
    finally { setBusy(false) }
  }
  return <Modal title={sprint ? 'Edit sprint plan' : 'Create sprint'} onClose={onClose}>
    {error && <p className="notice error-notice" role="alert">{error}</p>}
    {!options ? <p>Loading project teams and members…</p> : !options.teams.length ? <p>Add a team in <a href={`/projects/${projectId}/settings`}>project settings</a> before creating a sprint.</p> : <form className="workspace-form" onSubmit={save}>
      <label>Sprint name<input name="name" required maxLength={100} defaultValue={sprint?.name} /></label>
      <label>Sprint goal<textarea name="goal" rows={3} maxLength={1000} defaultValue={sprint?.goal} placeholder="What should this sprint accomplish?" /></label>
      <fieldset><legend>Participating teams</legend>{options.teams.map((team) => <label className="check-row" key={team.id}><input type="checkbox" checked={teams.includes(team.id)} onChange={(event) => setTeams((current) => event.target.checked ? [...current, team.id] : current.filter((id) => id !== team.id))} />{team.name}</label>)}</fieldset>
      <label>Scrum master<select name="scrum_master_id" required defaultValue={sprint?.scrum_master_id ?? ''}><option value="" disabled>Choose a project member</option>{options.people.map((p) => <option key={p.id} value={p.id}>{p.name}{p.username ? ` · @${p.username}` : ''}</option>)}</select></label>
      <div className="form-two-columns"><label>Start date<input name="start_date" type="date" required defaultValue={sprint?.start_date} /></label><label>End date<input name="end_date" type="date" required defaultValue={sprint?.end_date} /></label></div>
      <label>Target points<input name="target_points" type="number" min={0} max={100000} step="0.5" defaultValue={sprint?.target_points ?? 0} required /></label>
      <p className="form-help">Add work items to the plan next. Each item must have a confirmed estimate and a reporting team before the sprint can start.</p>
      <button disabled={busy}>{busy ? 'Saving…' : sprint ? 'Save sprint plan' : 'Create sprint'}</button>
    </form>}
  </Modal>
}

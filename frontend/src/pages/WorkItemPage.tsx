import { useEffect, useState, type FormEvent } from 'react'
import { api, type Project, type WorkItem } from '../api'

type HistoryEvent = { id: number; event_type: string; details: string; created_at: string; actor: string | null }
type Impact = { item_id: number; title: string; description: string; reason: string }
type ChangeRequest = {
  id: number; work_item_id: number; rationale: string; proposed_description: string; status: string;
  requester: string; review_note: string; affected_items: { work_item_id: number; title: string; reason: string }[]
}

export default function WorkItemPage({ projectId, itemId }: { projectId: number; itemId: number }) {
  const [project, setProject] = useState<Project | null>(null)
  const [item, setItem] = useState<WorkItem | null>(null)
  const [items, setItems] = useState<WorkItem[]>([])
  const [history, setHistory] = useState<HistoryEvent[]>([])
  const [requests, setRequests] = useState<ChangeRequest[]>([])
  const [impacts, setImpacts] = useState<Impact[]>([])
  const [selectedImpacts, setSelectedImpacts] = useState<number[]>([])
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [loading, setLoading] = useState(false)

  async function refresh() {
    const [nextProject, nextItems, nextHistory, allRequests] = await Promise.all([
      api<Project>(`/api/projects/${projectId}`),
      api<WorkItem[]>(`/api/projects/${projectId}/items`),
      api<HistoryEvent[]>(`/api/projects/${projectId}/items/${itemId}/history`),
      api<ChangeRequest[]>(`/api/projects/${projectId}/change-requests`),
    ])
    const current = nextItems.find((candidate) => candidate.id === itemId)
    if (!current) throw new Error('Work item not found.')
    setProject(nextProject); setItems(nextItems); setItem(current); setHistory(nextHistory)
    setRequests(allRequests.filter((change) => change.work_item_id === itemId))
  }

  useEffect(() => { refresh().catch((reason: Error) => setError(reason.message)) }, [projectId, itemId])

  async function estimate() {
    setLoading(true); setError(''); setMessage('')
    try {
      const result = await api<{ suggested_points: number }>(`/api/projects/${projectId}/items/${itemId}/estimate`, { method: 'POST' })
      setMessage(`Suggested estimate: ${result.suggested_points.toFixed(2)} points.`)
      await refresh()
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Estimation failed.') }
    finally { setLoading(false) }
  }

  async function saveAccepted(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); const value = String(new FormData(event.currentTarget).get('points') ?? '').trim()
    try {
      await api(`/api/projects/${projectId}/items/${itemId}/accepted-points`, {
        method: 'PATCH', body: JSON.stringify({ points: value === '' ? null : Number(value) }),
      })
      await refresh(); setMessage('Accepted story points saved.')
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not save accepted points.') }
  }

  async function analyzeChange(rationale: string) {
    if (!rationale.trim()) { setError('Describe the requirement change before analyzing its impact.'); return }
    setLoading(true); setError(''); setImpacts([])
    try {
      const result = await api<{ impacts: Impact[] }>(`/api/projects/${projectId}/change-analysis`, {
        method: 'POST', body: JSON.stringify({
          change_rationale: rationale,
          domain_context: [project?.organization, project?.name].filter(Boolean).join(' · '),
        }),
      })
      const candidates = result.impacts.filter((candidate) => candidate.item_id !== itemId)
      setImpacts(candidates)
      setSelectedImpacts(candidates.map((candidate) => candidate.item_id))
      setMessage(`Groq identified ${candidates.length} other item${candidates.length === 1 ? '' : 's'} to review.`)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Groq impact analysis failed. You can still select affected items manually.')
    } finally { setLoading(false) }
  }

  async function submitChange(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); const fields = new FormData(event.currentTarget)
    const rationale = String(fields.get('rationale') ?? '')
    if (!rationale.trim()) { setError('Describe the requirement change first.'); return }
    setLoading(true); setError('')
    try {
      const result = await api<{ status: string }>(`/api/projects/${projectId}/items/${itemId}/change-requests`, {
        method: 'POST',
        body: JSON.stringify({
          rationale,
          proposed_description: fields.get('proposed_description'),
          affected_items: selectedImpacts.map((id) => ({
            item_id: id,
            reason: impacts.find((impact) => impact.item_id === id)?.reason ?? 'Selected for impact review.',
          })),
        }),
      })
      setMessage(result.status === 'accepted'
        ? 'Change applied immediately. Affected suggestions were recalculated where the estimator was available.'
        : `Request status: ${result.status}.`)
      setImpacts([]); setSelectedImpacts([])
      await refresh()
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not submit requirement change.') }
    finally { setLoading(false) }
  }

  if (!item) return <><p><a href={`/projects/${projectId}`}>Back to project</a></p><p>{error || 'Loading work item…'}</p></>

  const comparisons = items.filter((other) => other.id !== itemId && (other.accepted_points != null || other.suggested_points != null))
  return <>
    <p><a href={`/projects/${projectId}`}>{project?.name || 'Project'}</a></p>
    <p className="eyebrow">Work item {item.id}</p>
    <h1>{item.title}</h1>
    <p className="item-description">{item.description}</p>
    {error && <p role="alert" className="notice error-notice">{error}</p>}
    {message && <p role="status" className="notice">{message}</p>}

    <section className="panel"><h2>Story points</h2>
      <div className="points-row"><p>Suggested: <strong>{item.suggested_points == null ? 'Not estimated' : item.suggested_points.toFixed(2)}</strong></p>
        <form className="inline-form" onSubmit={saveAccepted}><label>Team accepted points<input name="points" type="number" min="0" max="100" step="0.5" defaultValue={item.accepted_points ?? ''} key={item.accepted_points ?? 'unset'} /></label><button type="submit">Save</button></form>
        <button disabled={loading} onClick={estimate}>Suggest story points</button>
      </div>
      <h3>Compare with previous work</h3>
      {comparisons.length === 0 ? <p>No previous estimates are available to compare.</p> : <ul className="comparison-list">{comparisons.map((other) =>
        <li key={other.id}><a href={`/projects/${projectId}/items/${other.id}`}><strong>{other.title}</strong></a>
          <span>Suggested {other.suggested_points == null ? '—' : other.suggested_points.toFixed(2)} · Accepted {other.accepted_points == null ? '—' : other.accepted_points.toFixed(2)}</span>
        </li>
      )}</ul>}
    </section>

    <section className="panel"><h2>Requirement change</h2>
      <p>Analyze which other project items may be affected. Submitting applies the proposed change immediately.</p>
      <form className="workspace-form" onSubmit={submitChange}>
        <label>Reason for the change<textarea name="rationale" required maxLength={3000} /></label>
        <label>Proposed requirement description<textarea name="proposed_description" required maxLength={5000} defaultValue={item.description} /></label>
        <button className="secondary" type="button" disabled={loading} onClick={(event) => {
          const form = event.currentTarget.form
          const rationale = String(new FormData(form ?? undefined).get('rationale') ?? '')
          void analyzeChange(rationale)
        }}>{loading ? 'Analyzing…' : 'Analyze affected work items with Groq'}</button>
        <fieldset><legend>Items to flag and recalculate</legend>
          {items.filter((candidate) => candidate.id !== itemId).map((candidate) => {
            const suggestion = impacts.find((impact) => impact.item_id === candidate.id)
            return <label className="impact-check" key={candidate.id}><span className="check-row">
              <input type="checkbox" checked={selectedImpacts.includes(candidate.id)} onChange={(event) => setSelectedImpacts((current) =>
                event.target.checked ? [...current, candidate.id] : current.filter((id) => id !== candidate.id)
              )} />{candidate.title}</span>{suggestion && <span>{suggestion.reason}</span>}</label>
          })}
          {items.length <= 1 && <p>No other work items to select.</p>}
        </fieldset>
        <button type="submit" disabled={loading}>Submit and apply change</button>
      </form>
    </section>

    <section className="panel"><h2>Requirement change history</h2>
      {requests.length === 0 ? <p>No change requests for this item.</p> : <div className="request-list">{requests.map((change) =>
        <article className="request-card" key={change.id}><div className="item-title-row"><h3>{change.status.replaceAll('_', ' ')}</h3><span className="status-label">{change.requester}</span></div>
          <p><strong>Reason:</strong> {change.rationale}</p><p><strong>Applied description:</strong> {change.proposed_description}</p>
          {change.affected_items.length > 0 && <p><strong>Other affected items:</strong> {change.affected_items.map((affected) => affected.title).join(', ')}</p>}
        </article>
      )}</div>}
    </section>
    <section className="panel"><h2>Work item history</h2>
      {history.length === 0 ? <p>No history yet.</p> : <ol className="history-list">{history.map((entry) =>
        <li key={entry.id}><strong>{entry.event_type.replaceAll('_', ' ')}</strong><span>{entry.actor || 'Former user'} · {new Date(entry.created_at + 'Z').toLocaleString()}</span><pre>{formatDetails(entry.details)}</pre></li>
      )}</ol>}
    </section>
  </>
}

function formatDetails(value: string) {
  try { return JSON.stringify(JSON.parse(value), null, 2) } catch { return value }
}

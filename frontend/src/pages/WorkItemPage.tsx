import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import Modal from '../components/Modal'
import Icon from '../components/Icon'
import WorkItemPlanning from '../components/WorkItemPlanning'
import WorkItemHistory, { type HistoryEvent } from '../components/WorkItemHistory'
import { api, type Project, type WorkItem } from '../api'

type Impact = {
  item_id: number; title: string; description: string; reason: string;
  resolved_at?: string | null; resolution_note?: string; resolved_by_name?: string | null
}
type ChangeRequest = {
  id: number; work_item_id: number; work_item_title: string; rationale: string; proposed_description: string; status: string;
  requester: string; review_note: string; affected_items: {
    work_item_id: number; title: string; reason: string; resolved_at: string | null;
    resolution_note: string; resolved_by_name: string | null
  }[]
}

export default function WorkItemPage({ projectId, itemId }: { projectId: number; itemId: number }) {
  const [tab, setTab] = useState<'overview' | 'changes' | 'history'>('overview')
  const [editOpen, setEditOpen] = useState(false)
  const [project, setProject] = useState<Project | null>(null)
  const [item, setItem] = useState<WorkItem | null>(null)
  const [items, setItems] = useState<WorkItem[]>([])
  const [history, setHistory] = useState<HistoryEvent[]>([])
  const [historyLoaded, setHistoryLoaded] = useState(false)
  const [historyLoading, setHistoryLoading] = useState(false)
  const [requests, setRequests] = useState<ChangeRequest[]>([])
  const [impacts, setImpacts] = useState<Impact[]>([])
  const [selectedImpacts, setSelectedImpacts] = useState<number[]>([])
  const [analyzedRationale, setAnalyzedRationale] = useState('')
  const [changeSubmitted, setChangeSubmitted] = useState(false)
  const [resolvingImpactId, setResolvingImpactId] = useState<number | null>(null)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [loading, setLoading] = useState(false)
  const analysisLock = useRef(false)
  const submitLock = useRef(false)

  async function refresh() {
    const [nextProject, nextItems, allRequests] = await Promise.all([
      api<Project>(`/api/projects/${projectId}`),
      api<WorkItem[]>(`/api/projects/${projectId}/items`),
      api<ChangeRequest[]>(`/api/projects/${projectId}/change-requests`),
    ])
    const current = nextItems.find((candidate) => candidate.id === itemId)
    if (!current) throw new Error('Work item not found.')
    setProject(nextProject)
    setItems(nextItems)
    setItem(current)
    setRequests(allRequests)
    if (tab === 'history') {
      setHistory(await api<HistoryEvent[]>(`/api/projects/${projectId}/items/${itemId}/history`))
      setHistoryLoaded(true)
    } else setHistoryLoaded(false)
  }

  useEffect(() => {
    setHistory([])
    setHistoryLoaded(false)
    setTab('overview')
    refresh().catch((reason: Error) => setError(reason.message))
  }, [projectId, itemId])

  const affectedBy = useMemo(() => requests.flatMap((change) => {
    if (change.status === 'declined') return []
    const impact = change.affected_items.find((candidate) => candidate.work_item_id === itemId)
    return impact && !impact.resolved_at ? [{ change, impact }] : []
  }), [requests, itemId])
  const resolvedImpacts = useMemo(() => requests.flatMap((change) => {
    const impact = change.affected_items.find((candidate) => candidate.work_item_id === itemId && Boolean(candidate.resolved_at))
    return impact ? [{ change, impact }] : []
  }), [requests, itemId])
  const changesStartedHere = requests.filter((change) => change.work_item_id === itemId)
  const comparisons = items.filter((other) => other.id !== itemId && (other.accepted_points != null || other.suggested_points != null))

  async function loadHistory() {
    if (historyLoaded || historyLoading) return
    setHistoryLoading(true)
    try {
      const entries = await api<HistoryEvent[]>(`/api/projects/${projectId}/items/${itemId}/history`)
      setHistory(entries)
      setHistoryLoaded(true)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not load work item history.')
    } finally {
      setHistoryLoading(false)
    }
  }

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
    event.preventDefault()
    if (loading) return
    setLoading(true); setError('')
    const value = String(new FormData(event.currentTarget).get('points') ?? '').trim()
    try {
      await api(`/api/projects/${projectId}/items/${itemId}/accepted-points`, {
        method: 'PATCH', body: JSON.stringify({ points: value === '' ? null : Number(value) }),
      })
      await refresh()
      setMessage(value === '' ? 'Team estimate cleared.' : 'Team estimate confirmed.')
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not save team-decided points.') }
    finally { setLoading(false) }
  }

  async function saveDescription(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (loading) return
    const fields = new FormData(event.currentTarget)
    const description = String(fields.get('description') ?? '').trim()
    const changeReason = String(fields.get('change_reason') ?? '').trim()
    if (!description || !changeReason) { setError('Enter the updated description and explain why it changed.'); return }
    if (description === item?.description) { setMessage('The description has not changed.'); return }
    setLoading(true); setError(''); setMessage('')
    try {
      await api(`/api/projects/${projectId}/items/${itemId}`, {
        method: 'PATCH',
        body: JSON.stringify({ title: item?.title, description, change_reason: changeReason }),
      })
      await refresh()
      setEditOpen(false)
      setMessage('Description updated. The suggested estimate was cleared; request a new estimate when ready.')
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not update the work item.') }
    finally { setLoading(false) }
  }

  async function resolveImpact(event: FormEvent<HTMLFormElement>, requestId: number) {
    event.preventDefault()
    if (resolvingImpactId !== null) return
    const fields = new FormData(event.currentTarget)
    const note = String(fields.get('resolution_note') ?? '').trim()
    setResolvingImpactId(requestId); setError(''); setMessage('')
    try {
      await api(`/api/projects/${projectId}/items/${itemId}/impacts/${requestId}/resolve`, {
        method: 'POST', body: JSON.stringify({ note, requires_reestimation: fields.get('requires_reestimation') === 'on' }),
      })
      await refresh()
      setMessage('Impact resolved. The warning was removed from this work item.')
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not resolve the impact.') }
    finally { setResolvingImpactId(null) }
  }

  async function analyzeChange(rationale: string) {
    if (analysisLock.current) return
    if (!rationale.trim()) { setError('Describe the requirement change before analyzing its impact.'); return }
    analysisLock.current = true
    setLoading(true); setError(''); setMessage(''); setImpacts([]); setAnalyzedRationale(''); setChangeSubmitted(false)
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
      setAnalyzedRationale(rationale.trim())
      setMessage(`Found ${candidates.length} possible impact${candidates.length === 1 ? '' : 's'}. Review them before submitting the change.`)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Impact analysis failed. You can still select affected items manually.')
    } finally {
      analysisLock.current = false
      setLoading(false)
    }
  }

  async function submitChange(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (submitLock.current) return
    const fields = new FormData(event.currentTarget)
    const rationale = String(fields.get('rationale') ?? '')
    if (!rationale.trim()) { setError('Describe the requirement change first.'); return }
    if (rationale.trim() !== analyzedRationale) { setError('The reason changed after analysis. Analyze it again before submitting.'); return }
    if (changeSubmitted) return
    submitLock.current = true
    setLoading(true); setError(''); setMessage('')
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
      setChangeSubmitted(true)
      await refresh()
      setMessage(result.status === 'accepted'
        ? 'Change applied. Selected work items now show an impact warning.'
        : `Request status: ${result.status.replaceAll('_', ' ')}.`)
      setImpacts([])
      setSelectedImpacts([])
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not submit requirement change.') }
    finally {
      submitLock.current = false
      setLoading(false)
    }
  }

  if (!item) return <div className="work-item-view"><p><a href={`/projects/${projectId}`}>Back to project</a></p><p>{error || 'Loading work item…'}</p></div>

  return <div className="work-item-view">
    <div className="repo-breadcrumb"><a href={`/projects/${projectId}`}>Work items</a><span>/</span><span>#{item.id}</span></div>
    <div className="work-item-layout">
      <aside className="work-item-rail" aria-label="Project work items">
        <div className="work-item-rail-heading"><h2>Work items</h2><span>{items.length}</span></div>
        <nav className="work-item-nav">
          {items.map((candidate) => {
            const hasImpact = requests.some((change) => change.status !== 'declined' && change.affected_items.some((impact) => impact.work_item_id === candidate.id && !impact.resolved_at))
            return <a className={candidate.id === itemId ? 'current' : ''} key={candidate.id} href={`/projects/${projectId}/items/${candidate.id}`}>
              <span className="work-item-nav-title"><small>#{candidate.id}</small>{candidate.title}</span>
              {hasImpact && <span className="impact-marker" aria-label={`Work item ${candidate.id} may be affected by a requirement change`} title="May be affected by a requirement change">!</span>}
            </a>
          })}
        </nav>
        <a className="rail-back-link" href={`/projects/${projectId}`}>View all work items</a>
      </aside>

      <div className="work-item-content">
        <header className="work-item-heading">
          <div className="work-item-heading-copy"><p className="eyebrow">Work item #{item.id}</p><h1>{item.title}</h1></div>
          <button className="secondary" onClick={() => setEditOpen(true)}>Edit description</button>
        </header>
        {error && <p role="alert" className="notice error-notice">{error}</p>}
        {message && <p role="status" className="notice">{message}</p>}

        <nav className="view-tabs" aria-label="Work item sections"><button aria-pressed={tab === 'overview'} className={tab === 'overview' ? 'active' : ''} onClick={() => setTab('overview')}><Icon name="items" />Overview</button><button aria-pressed={tab === 'changes'} className={tab === 'changes' ? 'active' : ''} onClick={() => setTab('changes')}><Icon name="changes" />Requirement changes <span>{changesStartedHere.length + affectedBy.length}</span></button><button aria-pressed={tab === 'history'} className={tab === 'history' ? 'active' : ''} onClick={() => { setTab('history'); void loadHistory() }}><Icon name="history" />History</button></nav>
        {affectedBy.length > 0 && <section className="impact-callout" aria-label="Potential requirement change impacts">
          <div className="impact-callout-icon" aria-hidden="true">!</div>
          <div className="impact-callout-body">
            <h2>Potentially affected by a requirement change</h2>
            <details className="impact-review"><summary>Review {affectedBy.length} possible impact{affectedBy.length === 1 ? '' : 's'}</summary>
            {affectedBy.map(({ change, impact }) => <article key={change.id}>
              <p><a href={`/projects/${projectId}/items/${change.work_item_id}`}>Work item #{change.work_item_id}: {change.work_item_title}</a>
                <span className="status-label">{change.status.replaceAll('_', ' ')}</span></p>
              <p><strong>Change:</strong> {change.rationale}</p>
              <p><strong>Why this item:</strong> {impact.reason || 'The change may affect this requirement.'}</p>
              <details className="resolve-impact-disclosure">
                <summary>Resolve impact</summary>
                <form className="resolve-impact-form" onSubmit={(event) => void resolveImpact(event, change.id)}>
                  <label>Resolution note (optional)<textarea name="resolution_note" rows={2} maxLength={1000} placeholder="What confirms this item is no longer affected?" /></label>
                  <label className="check-row"><input type="checkbox" name="requires_reestimation" />This item is affected and its team estimate needs reconfirmation</label><button type="submit" disabled={resolvingImpactId !== null}>{resolvingImpactId === change.id ? 'Resolving…' : 'Mark resolved'}</button>
                </form>
              </details>
            </article>)}
            </details>
          </div>
        </section>}

        <div hidden={tab !== 'overview'} className="work-item-overview">
        <WorkItemPlanning projectId={projectId} item={item} onUpdated={refresh} />
        <section className="work-item-description-block">
          <div className="section-heading"><h2>Description</h2><span>Work item #{item.id}</span></div>
          <p className="item-description">{item.description}</p>
        </section>


        <section className="work-item-points">
          <h2>Story points</h2>
          <div className="points-summary">
            <div><span>Suggested</span><strong>{item.suggested_points == null ? 'Not estimated' : item.suggested_points.toFixed(1)}</strong></div>
            <div className="team-decided-point"><span>Team decided</span><strong>{item.accepted_points == null ? 'Not decided' : item.accepted_points.toFixed(1)}</strong></div>
            <button disabled={loading} onClick={estimate}>{loading ? 'Working…' : 'Suggest points'}</button>
          </div>
          <details className="quiet-disclosure">
            <summary>{item.accepted_points == null ? 'Confirm team-decided points' : 'Update or reconfirm team points'}</summary>
            <form className="accepted-points-form" onSubmit={saveAccepted}>
              <label htmlFor="accepted-points">Selected point</label>
              <div><input id="accepted-points" name="points" type="number" min="0" max="100" step="0.5" defaultValue={item.accepted_points ?? ''} key={item.accepted_points ?? 'unset'} />
                <button type="submit" disabled={loading}>Save</button></div>
            </form>
          </details>
          <details className="quiet-disclosure">
            <summary>Compare with previous work <span>{comparisons.length}</span></summary>
            {comparisons.length === 0 ? <p>No other estimates to compare yet.</p> : <ul className="comparison-list">{comparisons.map((other) =>
              <li key={other.id}><a href={`/projects/${projectId}/items/${other.id}`}>#{other.id} {other.title}</a>
                <span>Suggested {other.suggested_points == null ? '—' : other.suggested_points.toFixed(1)} · Team decided {other.accepted_points == null ? 'Not decided' : other.accepted_points.toFixed(1)}</span>
              </li>
            )}</ul>}
          </details>
        </section>

        </div>
        {editOpen && <Modal title="Edit description" onClose={() => setEditOpen(false)}>{error && <p role="alert" className="notice error-notice">{error}</p>}

          <p>Explain the reason for the update. The previous and new text will be saved in history.</p>
          <form className="workspace-form" key={`${item.id}-${item.title}-${item.description}`} onSubmit={saveDescription}>
            <label>Updated description<textarea name="description" rows={6} maxLength={5000} defaultValue={item.description} required /></label>
            <label>Why did this description change?<textarea name="change_reason" rows={3} maxLength={2000} required /></label>
            <button type="submit" disabled={loading}>{loading ? 'Saving…' : 'Save description'}</button>
          </form>
        </Modal>}

        <div hidden={tab !== 'changes'} className="work-item-changes">
        <details className="work-item-action quiet-disclosure" open>
          <summary>Propose a requirement change</summary>
          <p>Analyze possible impact, review the suggested items, then submit the change.</p>
          <form className="workspace-form" onSubmit={submitChange}>
            <label>Reason for the change<textarea name="rationale" required maxLength={3000} onChange={() => setChangeSubmitted(false)} /></label>
            <label>Proposed description<textarea name="proposed_description" required maxLength={5000} defaultValue={item.description} /></label>
            <button type="button" className="secondary" disabled={loading} onClick={(event) => {
              const form = event.currentTarget.form
              const rationale = String(new FormData(form ?? undefined).get('rationale') ?? '')
              void analyzeChange(rationale)
            }}>{loading ? 'Analyzing…' : 'Analyze affected work items'}</button>
            {impacts.length > 0 && <fieldset className="impact-selection"><legend>Confirm possible impacts</legend>
              {impacts.map((impact) => <label key={impact.item_id} className="impact-choice">
                <span><input type="checkbox" checked={selectedImpacts.includes(impact.item_id)} onChange={(event) => setSelectedImpacts((current) => event.target.checked
                  ? [...current, impact.item_id]
                  : current.filter((id) => id !== impact.item_id))} />
                  <a href={`/projects/${projectId}/items/${impact.item_id}`}>#{impact.item_id} {impact.title}</a></span>
                <small>{impact.reason}</small>
              </label>)}
            </fieldset>}
            {items.length <= 1 && <p>This project has no other work items to check.</p>}
            <button type="submit" disabled={loading || changeSubmitted}>{loading ? 'Submitting…' : changeSubmitted ? 'Change submitted' : 'Submit requirement change'}</button>
          </form>
        </details>

        {changesStartedHere.length > 0 && <details className="quiet-disclosure">
          <summary>Changes started from this item <span>{changesStartedHere.length}</span></summary>
          <div className="request-list">{changesStartedHere.map((change) => <article className="request-card" key={change.id}>
            <div className="item-title-row"><h3>{change.status.replaceAll('_', ' ')}</h3><span>{change.requester}</span></div>
            <p>{change.rationale}</p>
            {change.affected_items.length > 0 && <p><strong>May affect:</strong> {change.affected_items.map((impact) => <a key={impact.work_item_id} href={`/projects/${projectId}/items/${impact.work_item_id}`}> #{impact.work_item_id} {impact.title}</a>)}</p>}
          </article>)}</div>
        </details>}

        {resolvedImpacts.length > 0 && <details className="quiet-disclosure resolved-impact-list">
          <summary>Resolved impacts <span>{resolvedImpacts.length}</span></summary>
          {resolvedImpacts.map(({ change, impact }) => <article key={change.id}>
            <p><a href={`/projects/${projectId}/items/${change.work_item_id}`}>Work item #{change.work_item_id}: {change.work_item_title}</a>
              <span className="resolved-label">Resolved{impact.resolved_by_name ? ` by ${impact.resolved_by_name}` : ''}</span></p>
            <p><strong>Change:</strong> {change.rationale}</p>
            {impact.resolution_note && <p><strong>Resolution note:</strong> {impact.resolution_note}</p>}
            {impact.resolved_at && <time>{new Date(`${impact.resolved_at.replace(' ', 'T')}Z`).toLocaleString()}</time>}
          </article>)}
        </details>}

        </div>
        <div hidden={tab !== 'history'} className="work-item-history">
        <div className="history-toolbar"><div><h2>Work item history</h2><p>Progress, people, estimates, and requirement changes.</p></div><span>{historyLoaded ? `${history.length} events` : ''}</span></div>
        <WorkItemHistory entries={history} projectId={projectId} loading={historyLoading || !historyLoaded} />
        </div>
      </div>
    </div>
  </div>
}

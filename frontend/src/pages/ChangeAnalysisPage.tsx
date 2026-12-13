import { useEffect, useRef, useState, type FormEvent } from 'react'
import { api, type Project, type WorkItem } from '../api'

type Impact = { item_id: number; title: string; description: string; reason: string }
type Step = { name: string; reviewed: number; suggested: number }
type Analysis = { model: string; steps: Step[]; impacts: Impact[] }

export default function ChangeAnalysisPage({ projectId }: { projectId: number }) {
  const [project, setProject] = useState<Project | null>(null)
  const [items, setItems] = useState<WorkItem[]>([])
  const [sourceItemId, setSourceItemId] = useState<number | ''>(() => {
    const queryItem = Number(new URLSearchParams(window.location.search).get('item'))
    return Number.isInteger(queryItem) && queryItem > 0 ? queryItem : ''
  })
  const [proposedDescription, setProposedDescription] = useState('')
  const [analysis, setAnalysis] = useState<Analysis | null>(null)
  const [analyzedRationale, setAnalyzedRationale] = useState('')
  const [selectedImpacts, setSelectedImpacts] = useState<number[]>([])
  const [analyzing, setAnalyzing] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [submitted, setSubmitted] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const analysisLock = useRef(false)
  const submitLock = useRef(false)
  const selectedItem = items.find((item) => item.id === sourceItemId)
  const candidates = analysis?.impacts.filter((impact) => impact.item_id !== sourceItemId) ?? []

  useEffect(() => {
    Promise.all([
      api<Project[]>(`/api/projects`),
      api<WorkItem[]>(`/api/projects/${projectId}/items`),
    ]).then(([projects, nextItems]) => {
      const found = projects.find((item) => item.id === projectId)
      if (!found) throw new Error('Project not found.')
      setProject(found)
      setItems(nextItems)
      const requestedId = Number(new URLSearchParams(window.location.search).get('item'))
      const initial = nextItems.some((item) => item.id === requestedId) ? requestedId : nextItems[0]?.id ?? ''
      setSourceItemId(initial)
      setProposedDescription(nextItems.find((item) => item.id === initial)?.description ?? '')
    }).catch((reason: Error) => setError(reason.message))
  }, [projectId])

  async function analyzeChange(rationale: string, domainContext: string) {
    if (analysisLock.current) return
    if (!rationale.trim()) { setError('Describe the requirement change before analyzing its impact.'); return }
    analysisLock.current = true
    setAnalyzing(true)
    setError('')
    setMessage('')
    setAnalysis(null)
    setAnalyzedRationale('')
    setSelectedImpacts([])
    setSubmitted(false)
    try {
      const result = await api<Analysis>(`/api/projects/${projectId}/change-analysis`, {
        method: 'POST',
        body: JSON.stringify({ change_rationale: rationale, domain_context: domainContext }),
      })
      const nextCandidates = result.impacts.filter((impact) => impact.item_id !== sourceItemId)
      setAnalysis({ ...result, impacts: nextCandidates })
      setAnalyzedRationale(rationale.trim())
      setSelectedImpacts(nextCandidates.map((impact) => impact.item_id))
      setMessage(`Found ${nextCandidates.length} possible impact${nextCandidates.length === 1 ? '' : 's'}. Review them before submitting.`)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Change analysis failed.')
    } finally {
      analysisLock.current = false
      setAnalyzing(false)
    }
  }

  async function submitChange(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (submitLock.current || submitting || submitted) return
    if (!selectedItem) { setError('Choose the work item whose requirement is changing.'); return }
    if (!analysis) { setError('Analyze the change before submitting it.'); return }
    const fields = new FormData(event.currentTarget)
    const rationale = String(fields.get('change-rationale') ?? '')
    if (!rationale.trim() || !proposedDescription.trim()) { setError('Add the reason and proposed description first.'); return }
    if (rationale.trim() !== analyzedRationale) { setError('The reason changed after analysis. Analyze it again before submitting.'); return }

    submitLock.current = true
    setSubmitting(true)
    setError('')
    setMessage('')
    try {
      await api(`/api/projects/${projectId}/items/${selectedItem.id}/change-requests`, {
        method: 'POST',
        body: JSON.stringify({
          rationale,
          proposed_description: proposedDescription,
          affected_items: selectedImpacts.map((id) => ({
            item_id: id,
            reason: candidates.find((impact) => impact.item_id === id)?.reason ?? 'Selected for impact review.',
          })),
        }),
      })
      setSubmitted(true)
      setMessage('Change submitted. Selected work items now show an impact warning in the project list and item view.')
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not submit requirement change.')
    } finally {
      submitLock.current = false
      setSubmitting(false)
    }
  }

  return <div className="change-analysis-view">
    <div className="repo-breadcrumb"><a href="/">Projects</a><span>/</span><a href={`/projects/${projectId}`}>{project?.name || 'Project'}</a><span>/</span><span>Requirement change</span></div>
    <header className="change-page-heading">
      <div><p className="eyebrow">{project?.organization || 'Project'}</p><h1>Analyze a requirement change</h1>
        <p>Choose the changed work item, review possible impacts, then submit.</p></div>
      <a className="button-link secondary-link" href={`/projects/${projectId}`}>Back to project</a>
    </header>
    {error && <p role="alert" className="notice error-notice">{error}</p>}
    {message && <p role="status" className="notice">{message}</p>}
    {items.length === 0 && <div className="empty-state"><h2>No work items to analyze</h2><p>Add a work item to this project first.</p><a href={`/projects/${projectId}`}>Return to project</a></div>}

    {items.length > 0 && <div className="change-analysis-grid">
      <section className="change-form-panel">
        <h2>Proposed change</h2>
        <form id="change-analysis-form" className="workspace-form" onSubmit={submitChange}>
          <label htmlFor="source-item">Work item being changed</label>
          <select id="source-item" value={sourceItemId} onChange={(event) => {
            const nextId = Number(event.target.value)
            setSourceItemId(nextId)
            setProposedDescription(items.find((item) => item.id === nextId)?.description ?? '')
            setAnalysis(null); setAnalyzedRationale(''); setSelectedImpacts([]); setSubmitted(false); setMessage('')
          }}>
            {items.map((item) => <option key={item.id} value={item.id}>#{item.id} · {item.title}</option>)}
          </select>
          <label htmlFor="change-rationale">Why is it changing?</label>
          <textarea id="change-rationale" name="change-rationale" rows={4} maxLength={3000} required onChange={() => setSubmitted(false)} />
          <label htmlFor="proposed-description">Proposed description</label>
          <textarea id="proposed-description" rows={6} maxLength={5000} value={proposedDescription} onChange={(event) => { setProposedDescription(event.target.value); setSubmitted(false) }} required />
          <details className="optional-context">
            <summary>Project context (optional)</summary>
            <textarea name="domain-context" rows={3} maxLength={2000} placeholder="Add context that helps explain this requirement." />
          </details>
          <button type="button" disabled={analyzing || submitting || submitted || !selectedItem} onClick={(event) => {
            const form = event.currentTarget.form
            const fields = new FormData(form ?? undefined)
            void analyzeChange(String(fields.get('change-rationale') ?? ''), String(fields.get('domain-context') ?? ''))
          }}>{analyzing ? 'Analyzing…' : 'Analyze affected work items'}</button>
        </form>
      </section>

      <section className="change-results-panel" aria-live="polite">
        <div className="results-heading"><div><h2>Possible impacts</h2><p>{analysis ? `${candidates.length} suggested` : 'Run an analysis to review related work items.'}</p></div>
          {analysis && <span className="results-count">{selectedImpacts.length} selected</span>}
        </div>
        {!analysis && <div className="results-empty">Potentially affected items will appear here for your review.</div>}
        {analysis && candidates.length === 0 && <div className="results-empty">No other work items were suggested.</div>}
        {analysis && candidates.length > 0 && <div className="impact-result-list">{candidates.map((impact) => <label className="impact-result-row" key={impact.item_id}>
          <input type="checkbox" checked={selectedImpacts.includes(impact.item_id)} disabled={submitted} onChange={(event) => setSelectedImpacts((current) => event.target.checked
            ? [...current, impact.item_id]
            : current.filter((id) => id !== impact.item_id))} />
          <span className="impact-result-copy"><strong><a href={`/projects/${projectId}/items/${impact.item_id}`}>#{impact.item_id} · {impact.title}</a></strong><small>{impact.reason}</small></span>
          {!submitted && <a className="impact-result-open" href={`/projects/${projectId}/items/${impact.item_id}`} aria-label={`Open work item ${impact.item_id}`}>Open</a>}
          {submitted && <span className="impact-result-flag" aria-label="Impact saved">!</span>}
        </label>)}</div>}
        {analysis && <details className="analysis-details"><summary>Analysis details</summary>
          <p>Groq reviewed {items.length} work items. The recommendations are possible impacts; selected items are recorded when you submit the change.</p>
          {analysis.steps.length > 0 && <ul>{analysis.steps.map((step) => <li key={step.name}>{step.name}: {step.suggested} suggested from {step.reviewed} reviewed</li>)}</ul>}
        </details>}
        {analysis && !submitted && <button className="submit-change-button" type="submit" form="change-analysis-form" disabled={analyzing || submitting || selectedItem == null}>
          {submitting ? 'Submitting…' : 'Submit requirement change'}
        </button>}
        {submitted && <p className="submitted-impact-note">Impact flags are saved. Open an item to see the reason.</p>}
      </section>
    </div>}
  </div>
}

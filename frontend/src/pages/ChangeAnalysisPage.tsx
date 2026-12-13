import { useEffect, useState, type FormEvent } from 'react'
import { api, type Project, type WorkItem } from '../api'

type Impact = { item_id: number; title: string; description: string; reason: string }
type Step = { name: string; reviewed: number; suggested: number }
type Analysis = { model: string; steps: Step[]; impacts: Impact[] }

export default function ChangeAnalysisPage({ projectId }: { projectId: number }) {
  const [project, setProject] = useState<Project | null>(null)
  const [itemCount, setItemCount] = useState(0)
  const [analysis, setAnalysis] = useState<Analysis | null>(null)
  const [analyzing, setAnalyzing] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    Promise.all([
      api<Project[]>('/api/projects'),
      api<WorkItem[]>(`/api/projects/${projectId}/items`),
    ]).then(([projects, items]) => {
      const found = projects.find((item) => item.id === projectId)
      if (!found) throw new Error('Project not found.')
      setProject(found)
      setItemCount(items.length)
    }).catch((reason: Error) => setError(reason.message))
  }, [projectId])

  async function analyzeChange(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const fields = new FormData(event.currentTarget)
    setAnalyzing(true)
    setError('')
    setAnalysis(null)
    try {
      const result = await api<Analysis>(`/api/projects/${projectId}/change-analysis`, {
        method: 'POST',
        body: JSON.stringify({
          change_rationale: fields.get('change-rationale'),
          domain_context: fields.get('domain-context'),
        }),
      })
      setAnalysis(result)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Change analysis failed.')
    } finally {
      setAnalyzing(false)
    }
  }

  return (
    <>
      <p><a href={`/projects/${projectId}`}>Back to project</a></p>
      <h1>Change analysis</h1>
      {project && <p>{project.organization} / {project.team} / {project.name}</p>}
      <form onSubmit={analyzeChange}>
        <label htmlFor="change-rationale">Describe the proposed requirement change</label>
        <textarea id="change-rationale" name="change-rationale" rows={4} maxLength={3000} required />
        <label htmlFor="domain-context">Project domain or context (optional)</label>
        <textarea id="domain-context" name="domain-context" rows={2} maxLength={2000} />
        <button disabled={analyzing || !project || itemCount === 0}>
          {analyzing ? 'Analyzing…' : 'Analyze change'}
        </button>
      </form>
      {itemCount === 0 && project && <p>Add work items to the project first.</p>}
      {error && <p role="alert">{error}</p>}

      <section>
        <h2>Analysis steps</h2>
        <ol>
          <li>Initial review of all {itemCount} work items</li>
          <li>Refinement of items missed in the first review</li>
          <li>Ranking of the combined suggestions</li>
        </ol>
        {analyzing && <p role="status">Groq is reviewing the project work items. This may take a moment.</p>}
        {analysis && <ul>{analysis.steps.map((step) => (
          <li key={step.name}>{step.name}: reviewed {step.reviewed}, suggested {step.suggested}</li>
        ))}</ul>}
      </section>

      {analysis && <section aria-live="polite">
        <h2>Work items to review</h2>
        {analysis.impacts.length === 0 && <p>No work items were suggested.</p>}
        <ol>{analysis.impacts.map((impact) => (
          <li key={impact.item_id}>
            <h3>{impact.title}</h3>
            <p>{impact.reason}</p>
            <p><a href={`/projects/${projectId}`}>View in project</a></p>
          </li>
        ))}</ol>
        <p>These are suggestions for a team member to confirm.</p>
      </section>}
    </>
  )
}

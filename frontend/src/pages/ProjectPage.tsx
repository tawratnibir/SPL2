import { useEffect, useState, type FormEvent } from 'react'
import Modal from '../components/Modal'
import Avatar from '../components/Avatar'
import { api, type Project, type WorkItem } from '../api'

type ChangeRequest = {
  id: number; work_item_id: number; work_item_title: string; requester: string; rationale: string;
  proposed_description: string; status: string; review_note: string; affected_items: {
    work_item_id: number; title: string; reason: string; resolved_at: string | null; resolution_note: string
  }[]
}

export default function ProjectPage({ projectId }: { projectId: number }) {
  const [creation, setCreation] = useState<'item' | 'pdf' | null>(null)
  const [view, setView] = useState<'items' | 'changes'>(window.location.hash.startsWith('#change') ? 'changes' : 'items')
  const [query, setQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState('all')
  const [project, setProject] = useState<Project | null>(null)
  const [loaded, setLoaded] = useState(false)
  const [items, setItems] = useState<WorkItem[]>([])
  const [requests, setRequests] = useState<ChangeRequest[]>([])
  const [pdfUrl, setPdfUrl] = useState('')
  const [pdfName, setPdfName] = useState('')
  const [pdfText, setPdfText] = useState('')
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)

  async function refresh() {
    const [nextProject, nextItems, nextRequests] = await Promise.all([
      api<Project>(`/api/projects/${projectId}`),
      api<WorkItem[]>(`/api/projects/${projectId}/items`),
      api<ChangeRequest[]>(`/api/projects/${projectId}/change-requests`),
    ])
    setProject(nextProject)
    setItems(nextItems)
    setRequests(nextRequests)
    setLoaded(true)
  }

  useEffect(() => { refresh().catch((reason: Error) => setError(reason.message)) }, [projectId])

  useEffect(() => {
    const syncView = () => {
      setView(window.location.hash.startsWith('#change') ? 'changes' : 'items')
      const match = window.location.hash.match(/^#change-request-(\d+)$/)
      if (!match) return
      const requestCard = document.getElementById(`change-request-${match[1]}`)
      const activity = requestCard?.closest('details')
      if (activity instanceof HTMLDetailsElement) activity.open = true
      requestCard?.scrollIntoView({ block: 'start' })
    }
    syncView()
    window.addEventListener('app:navigate', syncView)
    window.addEventListener('popstate', syncView)
    window.addEventListener('hashchange', syncView)
    return () => {
      window.removeEventListener('app:navigate', syncView)
      window.removeEventListener('popstate', syncView)
      window.removeEventListener('hashchange', syncView)
    }
  }, [requests])


  const visibleItems = items.filter((item) => `${item.title} ${item.id}`.toLowerCase().includes(query.toLowerCase()) && (statusFilter === 'all' || item.status === statusFilter))
  const canCreate = Boolean(project?.is_manager || project?.allow_work_item_creation === 'team_members' || project?.is_team_lead)

  async function addItem(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); const form = event.currentTarget; const fields = new FormData(form)
    setError(''); setMessage('')
    try {
      await api(`/api/projects/${projectId}/items`, { method: 'POST', body: JSON.stringify({ title: fields.get('title'), description: fields.get('description') }) })
      form.reset(); setCreation(null); await refresh()
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not add work item.') }
  }

  async function estimate(item: WorkItem) {
    setBusy(true); setError(''); setMessage('')
    try {
      const result = await api<{ suggested_points: number }>(`/api/projects/${projectId}/items/${item.id}/estimate`, { method: 'POST' })
      setMessage(`Suggested estimate for “${item.title}”: ${result.suggested_points.toFixed(2)} points.`)
      await refresh()
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Estimation failed.') }
    finally { setBusy(false) }
  }

  async function reviewRequest(id: number, action: 'forward' | 'accept' | 'decline') {
    try {
      await api(`/api/projects/${projectId}/change-requests/${id}/review`, { method: 'POST', body: JSON.stringify({ action, note: '' }) })
      await refresh()
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not review request.') }
  }

  async function choosePdf(file?: File) {
    if (!file) return
    if (file.type !== 'application/pdf') { setError('Choose a PDF file.'); return }
    if (file.size > 25 * 1024 * 1024) { setError('PDF must be smaller than 25 MB.'); return }
    if (pdfUrl) URL.revokeObjectURL(pdfUrl)
    setPdfUrl(URL.createObjectURL(file)); setPdfName(file.name); setError('')
    setMessage('Extracting text from PDF…')
    try {
      const [{ getDocument, GlobalWorkerOptions }, worker] = await Promise.all([
        import('pdfjs-dist'),
        import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
      ])
      GlobalWorkerOptions.workerSrc = worker.default
      const loadingTask = getDocument({ data: await file.arrayBuffer() })
      const document = await loadingTask.promise
      const pages: string[] = []
      for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber += 1) {
        const page = await document.getPage(pageNumber)
        const content = await page.getTextContent()
        const lines: { y: number; parts: string[] }[] = []
        for (const item of content.items) {
          if (!('str' in item) || !item.str.trim()) continue
          const y = item.transform[5]
          const line = lines.find((candidate) => Math.abs(candidate.y - y) < 2)
          if (line) line.parts.push(item.str.trim())
          else lines.push({ y, parts: [item.str.trim()] })
        }
        const ordered = lines.sort((a, b) => b.y - a.y)
        const gaps = ordered.slice(1).map((line, index) => ordered[index].y - line.y).filter((gap) => gap > 0).sort((a, b) => a - b)
        const typicalGap = gaps[Math.floor(gaps.length / 2)] ?? 0
        pages.push(ordered.map((line, index) => {
          const separator = index > 0 && typicalGap > 0 && ordered[index - 1].y - line.y > typicalGap * 1.7 ? '\n\n' : '\n'
          return `${index === 0 ? '' : separator}${line.parts.join(' ')}`
        }).join(''))
      }
      const extracted = pages.join('\n\n').trim()
      if (!extracted) setMessage('No selectable text was found. This PDF may be scanned; copy its stories into the text box after reviewing the preview.')
      else { setPdfText(extracted); setMessage(`Extracted text from ${document.numPages} page${document.numPages === 1 ? '' : 's'}. Review and separate each story with a blank line.`) }
      await loadingTask.destroy()
    } catch {
      setMessage('Could not extract text. This may be a scanned or protected PDF; review the preview and paste the story text below.')
    }
  }

  async function importDraftItems(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); const form = event.currentTarget
    const blocks = pdfText.split(/\n\s*\n/).map((block) => block.trim()).filter(Boolean)
    const parsed = blocks.map((block) => {
      const lines = block.split('\n').map((line) => line.trim()).filter(Boolean)
      return { title: lines[0].replace(/^[-*•\d.)\s]+/, '').slice(0, 160), description: lines.slice(1).join('\n') || lines[0] }
    }).filter((item) => item.title && item.description)
    if (!parsed.length) { setError('Paste story text with each work item separated by a blank line.'); return }
    try {
      await api(`/api/projects/${projectId}/items/import`, { method: 'POST', body: JSON.stringify(parsed) })
      setPdfText(''); form.reset(); setCreation(null); setMessage(`${parsed.length} work items imported for review.`); await refresh()
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not import work items.') }
  }

  if (!loaded) return <div>{error ? <p className="notice error-notice" role="alert">{error}</p> : <div className="page-loading" role="status">Loading work items…</div>}</div>

  return <div className="repo-view">

    {error && <p role="alert" className="notice error-notice">{error}</p>}
    {message && <p role="status" className="notice">{message}</p>}

    <div className="project-workspace" hidden={view !== 'items'}>

      <section className="repo-main" aria-labelledby="work-items-heading">
        <div className="work-list-toolbar">
          <div><h2 id="work-items-heading">Work items <span>{items.length}</span></h2><p>Requirements tracked in this project.</p></div>
          {canCreate && <div className="repo-create-actions">
            <button className="secondary" onClick={() => setCreation('pdf')}>Import PDF</button><button onClick={() => setCreation('item')}>New work item</button>
            {creation === 'item' && <Modal title="New work item" onClose={() => setCreation(null)}>{error && <p role="alert" className="notice error-notice">{error}</p>}
              <form className="workspace-form" onSubmit={addItem}>
                <label>Title<input name="title" required maxLength={160} /></label>
                <label>Description<textarea name="description" rows={4} required maxLength={5000} /></label>
                <button type="submit">Add work item</button>
              </form>
            </Modal>}
            {creation === 'pdf' && <Modal title="Import work items from PDF" onClose={() => setCreation(null)}>{error && <p role="alert" className="notice error-notice">{error}</p>}{message && <p role="status" className="notice">{message}</p>}
              <div className="pdf-import-dialog">
                <p>Choose a PDF, review the extracted text, and separate stories with a blank line.</p>
                <label className="file-picker">Choose PDF<input type="file" accept="application/pdf,.pdf" onChange={(event) => choosePdf(event.currentTarget.files?.[0])} /></label>
                {pdfName && <p>{pdfName}</p>}
                {pdfUrl && <iframe className="pdf-preview" title="PDF preview" src={pdfUrl} />}
                <form className="workspace-form" onSubmit={importDraftItems}>
                  <label>Story text<textarea rows={5} value={pdfText} onChange={(event) => setPdfText(event.target.value)} placeholder={'Story title\nStory description\n\nAnother story title\nAnother description'} /></label>
                  <button type="submit">Create work items</button>
                </form>
              </div>
            </Modal>}
          </div>}
        </div>
        <div className="work-list-filters"><label className="work-search"><span className="sr-only">Search work items</span><input type="search" placeholder="Search work items by title or number…" value={query} onChange={(event) => setQuery(event.target.value)} /></label><label><span className="sr-only">Filter by status</span><select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}><option value="all">All statuses</option><option value="backlog">Backlog</option><option value="ready">Ready</option><option value="in_progress">In progress</option><option value="in_review">In review</option><option value="done">Done</option></select></label></div>
        {items.length === 0 ? <div className="empty-state"><h3>No work items yet</h3><p>Add a work item or import stories from a PDF.</p></div> :
          <div className="issue-list"><div className="issue-list-columns" aria-hidden="true"><span>Work item</span><span>Status</span><span>Suggested</span><span>Team decided</span><span /></div>{visibleItems.length === 0 && <p className="list-empty">No work items match these filters.</p>}{visibleItems.map((item) => {
            const relatedChanges = requests.flatMap((change) => change.status === 'declined' ? [] :
              change.affected_items.filter((affected) => affected.work_item_id === item.id && !affected.resolved_at).map((affected) => ({ change, affected })))
            return <article className="issue-row" key={item.id}>
              <div className="issue-row-copy">
                <a className="issue-title" href={`/projects/${projectId}/items/${item.id}`}>{item.title}</a>
                <span className="issue-number">#{item.id}</span>
                {(item.teams.length > 0 || item.developers.length > 0) && <div className="issue-assignments"><span>{item.teams.map((t) => t.name).join(', ')}</span>{item.developers.map((p) => <a key={p.id} href={`/projects/${projectId}/people/${p.id}`}><Avatar name={p.name} photoUrl={p.photo_url} className="inline-avatar" />{p.name}</a>)}</div>}
                {!item.estimate_confirmed && <span className="estimate-state pending">{item.accepted_points == null ? 'Awaiting team estimate' : 'Estimate needs reconfirmation'}</span>}
                {item.blocked_reason && <span className="blocked-badge">Blocked</span>}
                {relatedChanges.length > 0 && <span className="impact-inline">Potentially affected by {relatedChanges.length} requirement change{relatedChanges.length === 1 ? '' : 's'}</span>}
              </div>
              <span className={`item-status status-${item.status}`}>{item.status.replaceAll('_', ' ')}</span>
              <span className="issue-estimate" aria-label={`Suggested points: ${item.suggested_points ?? 'Not estimated'}`}><small>Suggested</small>{item.suggested_points == null ? '—' : item.suggested_points.toFixed(1)}</span>
              <span className="issue-estimate decided" aria-label={`Team decided points: ${item.accepted_points ?? 'Not decided'}`}><small>Team decided</small>{item.accepted_points == null ? '—' : item.accepted_points.toFixed(1)}</span>
              <div className="issue-row-actions">
                {relatedChanges.length > 0 && <a className="impact-marker" aria-label={`Work item ${item.id} may be affected by a requirement change`} title="May be affected by a requirement change" href={`/projects/${projectId}/items/${item.id}`}>!</a>}
                <button className="text-button" disabled={busy} onClick={() => estimate(item)}>Estimate</button>
              </div>
            </article>
          })}</div>}
      </section>
    </div>

    <div hidden={view !== 'changes'} className="project-changes-view"><div className="work-list-toolbar"><div><h2>Requirement changes</h2><p>Review proposed changes and their impact.</p></div><a className="button-link" href={`/projects/${projectId}/changes/new`}>Propose a change</a></div>{requests.length === 0 && <div className="empty-state"><h3>No requirement changes</h3><p>Proposed changes will appear here for review.</p></div>}
    {requests.length > 0 && <details className="repo-change-requests" open>
      <summary>Requirement change activity <span>{requests.length}</span></summary>
      <div className="request-list">{requests.map((change) => <article className="request-card" id={`change-request-${change.id}`} key={change.id}>
        <div className="item-title-row"><h3><a href={`/projects/${projectId}/items/${change.work_item_id}`}>{change.work_item_title}</a></h3><span className="status-label">{change.status.replaceAll('_', ' ')}</span></div>
        <p>Submitted by {change.requester} · {change.rationale}</p>
        {change.affected_items.length > 0 && <p><strong>May also affect:</strong> {change.affected_items.map((affected) => <a key={affected.work_item_id} href={`/projects/${projectId}/items/${affected.work_item_id}`}> #{affected.work_item_id} {affected.title}{affected.resolved_at ? ' (resolved)' : ''}</a>)}</p>}
        <details className="quiet-disclosure"><summary>View proposed description</summary><p className="item-description">{change.proposed_description}</p></details>
        {change.review_note && <p>{change.review_note}</p>}
        {Boolean(project?.is_manager) && change.status === 'awaiting_project_manager' && <div className="button-row">
          <button onClick={() => reviewRequest(change.id, 'accept')}>Accept and update</button><button className="secondary" onClick={() => reviewRequest(change.id, 'decline')}>Decline</button>
        </div>}
        {Boolean(project?.is_team_lead) && change.status === 'awaiting_team_lead' && <div className="button-row"><button onClick={() => reviewRequest(change.id, 'forward')}>Forward to project managers</button></div>}
      </article>)}</div>
    </details>}
    </div>
  </div>
}

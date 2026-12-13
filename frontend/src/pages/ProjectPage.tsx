import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { api, type Project, type WorkItem } from '../api'

type AccessOptions = { teams: { id: number; name: string }[]; users: { id: number; name: string; email: string }[] }
type HistoryEvent = { id: number; event_type: string; details: string; created_at: string; actor: string | null }
type ChangeRequest = {
  id: number; work_item_id: number; work_item_title: string; requester: string; rationale: string;
  proposed_description: string; status: string; review_note: string; affected_items: { work_item_id: number; title: string; reason: string }[]
}
type ImpactSuggestion = { item_id: number; title: string; description: string; reason: string }

export default function ProjectPage({ projectId }: { projectId: number }) {
  const [project, setProject] = useState<Project | null>(null)
  const [items, setItems] = useState<WorkItem[]>([])
  const [options, setOptions] = useState<AccessOptions>({ teams: [], users: [] })
  const [calibrationProjects, setCalibrationProjects] = useState<string[]>([])
  const [requests, setRequests] = useState<ChangeRequest[]>([])
  const [impactSuggestions, setImpactSuggestions] = useState<Record<number, ImpactSuggestion[]>>({})
  const [selectedImpacts, setSelectedImpacts] = useState<Record<number, number[]>>({})
  const [analyzingItemId, setAnalyzingItemId] = useState<number | null>(null)
  const [history, setHistory] = useState<Record<number, HistoryEvent[]>>({})
  const [selectedTeams, setSelectedTeams] = useState<number[]>([])
  const [selectedMembers, setSelectedMembers] = useState<number[]>([])
  const [selectedManagers, setSelectedManagers] = useState<number[]>([])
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
    if (nextProject.is_manager) {
      const [access, calibrations] = await Promise.all([
        api<AccessOptions>(`/api/projects/${projectId}/access-options`),
        api<{ projects: string[] }>('/api/story-point-projects'),
      ])
      setOptions(access)
      setCalibrationProjects(calibrations.projects)
    }
  }

  useEffect(() => { refresh().catch((reason: Error) => setError(reason.message)) }, [projectId])

  const projectManagers = useMemo(() => project?.members?.filter((member) => member.role === 'project_manager') ?? [], [project])

  async function addItem(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); const form = event.currentTarget; const fields = new FormData(form)
    setError(''); setMessage('')
    try {
      await api(`/api/projects/${projectId}/items`, { method: 'POST', body: JSON.stringify({ title: fields.get('title'), description: fields.get('description') }) })
      form.reset(); await refresh()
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

  async function loadHistory(item: WorkItem) {
    try {
      const entries = await api<HistoryEvent[]>(`/api/projects/${projectId}/items/${item.id}/history`)
      setHistory((current) => ({ ...current, [item.id]: entries }))
    }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not load item history.') }
  }

  async function saveAccepted(event: FormEvent<HTMLFormElement>, item: WorkItem) {
    event.preventDefault(); const fields = new FormData(event.currentTarget)
    const value = String(fields.get('points') ?? '').trim()
    try {
      await api(`/api/projects/${projectId}/items/${item.id}/accepted-points`, { method: 'PATCH', body: JSON.stringify({ points: value === '' ? null : Number(value) }) })
      await refresh(); await loadHistory(item)
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not save accepted points.') }
  }

  async function submitChange(event: FormEvent<HTMLFormElement>, item: WorkItem) {
    event.preventDefault(); const form = event.currentTarget; const fields = new FormData(form)
    const suggestions = impactSuggestions[item.id] ?? []
    const affected = fields.getAll('affected').map((id) => {
      const affectedId = Number(id)
      return { item_id: affectedId, reason: suggestions.find((candidate) => candidate.item_id === affectedId)?.reason ?? 'Selected by the requester for impact review.' }
    })
    try {
      const result = await api<{ status: string }>(`/api/projects/${projectId}/items/${item.id}/change-requests`, {
        method: 'POST', body: JSON.stringify({ rationale: fields.get('rationale'), proposed_description: fields.get('description'), affected_items: affected }),
      })
      setMessage(result.status === 'accepted'
        ? 'Change applied immediately. Suggested points were recalculated for the selected items when the estimator was available.'
        : `Change request submitted: ${result.status.replaceAll('_', ' ')}.`)
      form.reset(); await refresh()
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not submit the request.') }
  }

  async function analyzeRequest(item: WorkItem, rationale: string) {
    if (!rationale.trim()) { setError('Enter the reason for the requirement change before analyzing its impact.'); return }
    setError(''); setAnalyzingItemId(item.id)
    try {
      const result = await api<{ impacts: ImpactSuggestion[] }>(`/api/projects/${projectId}/change-analysis`, {
        method: 'POST', body: JSON.stringify({
          change_rationale: rationale,
          domain_context: [project?.organization, project?.name].filter(Boolean).join(' · '),
        }),
      })
      const suggestions = result.impacts.filter((impact) => impact.item_id !== item.id)
      setImpactSuggestions((current) => ({ ...current, [item.id]: suggestions }))
      setSelectedImpacts((current) => ({ ...current, [item.id]: suggestions.map((impact) => impact.item_id) }))
      setMessage(`Change tracking identified ${suggestions.length} other work item${suggestions.length === 1 ? '' : 's'} to review.`)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not analyze the change impact. You can still select affected work items manually.')
      setImpactSuggestions((current) => ({ ...current, [item.id]: [] }))
    } finally { setAnalyzingItemId(null) }
  }

  async function reviewRequest(id: number, action: 'forward' | 'accept' | 'decline') {
    try {
      await api(`/api/projects/${projectId}/change-requests/${id}/review`, { method: 'POST', body: JSON.stringify({ action, note: '' }) })
      await refresh()
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not review request.') }
  }

  async function updateSettings(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); const fields = new FormData(event.currentTarget)
    try {
      await api(`/api/projects/${projectId}/settings`, { method: 'PATCH', body: JSON.stringify({
        allow_work_item_creation: fields.get('work_policy'),
        estimator_project: fields.get('estimator_project'),
      }) })
      setMessage('Project settings saved.'); await refresh()
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not save settings.') }
  }

  async function addAccess(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    try {
      await api(`/api/projects/${projectId}/memberships`, { method: 'POST', body: JSON.stringify({
        team_ids: selectedTeams, member_ids: selectedMembers, manager_ids: selectedManagers,
      }) })
      setSelectedTeams([]); setSelectedMembers([]); setSelectedManagers([]); setMessage('Project access updated.'); await refresh()
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not update access.') }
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
      setPdfText(''); form.reset(); setMessage(`${parsed.length} work items imported for review.`); await refresh()
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not import work items.') }
  }

  async function deleteProject() {
    if (!window.confirm('Delete this project and its work items? This cannot be undone.')) return
    try { await api(`/api/projects/${projectId}`, { method: 'DELETE' }); window.location.href = '/' }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not delete project.') }
  }

  return <>
    <p><a href="/">Your projects</a></p>
    <div className="project-heading"><div><p className="eyebrow">{project?.organization || 'Project'}</p><h1>{project?.name ?? 'Project'}</h1>
      <p>Teams: {project?.team || 'No teams assigned'} · {projectManagers.length} project manager{projectManagers.length === 1 ? '' : 's'}</p></div>
      <div className="project-heading-actions">
        {/* BEGIN SPRINT ANALYTICS (REMOVABLE) */}
        <a className="button-link" href={`/projects/${projectId}/analytics`}>See analytics</a>
        {/* END SPRINT ANALYTICS (REMOVABLE) */}
        <a className="button-link secondary-link" href={`/projects/${projectId}/changes/new`}>Analyze requirement change</a>
      </div></div>
    {error && <p role="alert" className="notice error-notice">{error}</p>}
    {message && <p role="status" className="notice">{message}</p>}

    {project?.is_manager && <details className="panel access-panel"><summary>Project access and settings</summary>
      <div className="panel-grid">
        <section><h2>Project managers</h2>
          <ul className="plain-list">{projectManagers.map((manager) => <li key={manager.id}>{manager.name} <span>{manager.email}</span></li>)}</ul>
          <form className="workspace-form" onSubmit={addAccess}>
            <label>Add project managers<select multiple value={selectedManagers.map(String)} onChange={(event) => setSelectedManagers(Array.from(event.currentTarget.selectedOptions, (option) => Number(option.value)))}>
              {options.users.filter((person) => !projectManagers.some((manager) => manager.id === person.id)).map((person) => <option key={person.id} value={person.id}>{person.name} · {person.email}</option>)}
            </select></label><button type="submit">Add selected managers</button>
          </form>
        </section>
        <section><h2>Access</h2>
          <p>Adding a team gives all of its members access.</p>
          <form className="workspace-form" onSubmit={addAccess}>
            <label>Add teams<select multiple value={selectedTeams.map(String)} onChange={(event) => setSelectedTeams(Array.from(event.currentTarget.selectedOptions, (option) => Number(option.value)))}>
              {options.teams.filter((team) => !project?.teams?.some((assigned) => assigned.id === team.id)).map((team) => <option key={team.id} value={team.id}>{team.name}</option>)}
            </select></label>
            <label>Add individuals<select multiple value={selectedMembers.map(String)} onChange={(event) => setSelectedMembers(Array.from(event.currentTarget.selectedOptions, (option) => Number(option.value)))}>
              {options.users.map((person) => <option key={person.id} value={person.id}>{person.name} · {person.email}</option>)}
            </select></label><button type="submit">Add access</button>
          </form>
        </section>
        <section><h2>Project options</h2>
          <form className="workspace-form" onSubmit={updateSettings} key={`${project.allow_work_item_creation}-${project.change_request_route}-${project.estimator_project}`}>
            <label>Who can add work items<select name="work_policy" defaultValue={project.allow_work_item_creation ?? 'team_members'}><option value="team_members">Team members</option><option value="team_leads">Team leads</option></select></label>
            <label>Story point calibration<select name="estimator_project" defaultValue={project.estimator_project ?? ''}><option value="">Default calibration</option>{calibrationProjects.map((code) => <option key={code} value={code}>{code}</option>)}</select></label>
            <button type="submit">Save options</button>
          </form>
        </section>
        <section><h2>Project actions</h2><button className="danger-button" onClick={deleteProject}>Delete project</button></section>
      </div>
    </details>}

    <div className="project-columns">
      <section className="panel"><h2>Add a work item</h2>
        <form className="workspace-form" onSubmit={addItem}>
          <label>Title<input name="title" required maxLength={160} /></label>
          <label>Description<textarea name="description" rows={4} required maxLength={5000} /></label>
          <button type="submit">Add work item</button>
        </form>
      </section>
      <section className="panel"><h2>Import from PDF</h2>
        <p>Text is extracted in your browser. Review it, separate each story with a blank line, and use the first line of each block as its title.</p>
        <label className="file-picker">Choose PDF<input type="file" accept="application/pdf,.pdf" onChange={(event) => choosePdf(event.currentTarget.files?.[0])} /></label>
        {pdfName && <p>{pdfName}</p>}
        {pdfUrl && <iframe className="pdf-preview" title="PDF preview" src={pdfUrl} />}
        <form className="workspace-form" onSubmit={importDraftItems}>
          <label>Story text<textarea rows={6} value={pdfText} onChange={(event) => setPdfText(event.target.value)} placeholder={'Story title\nStory description\n\nAnother story title\nAnother description'} /></label>
          <button type="submit">Create work items from stories</button>
        </form>
      </section>
    </div>

    <section className="panel"><h2>Work items</h2>
      {items.length === 0 ? <p>No work items yet.</p> : <div className="item-list">{items.map((item) => <article className="item-card" id={`work-item-${item.id}`} key={item.id}>
        <div className="item-title-row"><div><p className="eyebrow">Work item {item.id}</p><h3><a className="item-open-link" href={`/projects/${projectId}/items/${item.id}`}>{item.title}</a></h3></div><button disabled={busy} onClick={() => estimate(item)}>Suggest story points</button></div>
        <p className="item-description">{item.description}</p>
        <div className="points-row"><p>Suggested: <strong>{item.suggested_points == null ? 'Not estimated' : item.suggested_points.toFixed(2)}</strong></p>
          <form className="inline-form" key={item.accepted_points ?? 'unset'} onSubmit={(event) => saveAccepted(event, item)}><label>Team accepted points<input name="points" type="number" min="0" max="100" step="0.5" defaultValue={item.accepted_points ?? ''} /></label><button type="submit">Save</button></form>
        </div>
        {item.suggested_points != null && <details className="comparison"><summary>Compare with previous work</summary>
          <ul className="comparison-list">{items.filter((other) => other.id !== item.id && (other.accepted_points != null || other.suggested_points != null)).map((other) => <li key={other.id}>
            <strong><a href={`#work-item-${other.id}`}>{other.title}</a></strong>
            <span>Suggested {other.suggested_points == null ? '—' : other.suggested_points.toFixed(2)} · Accepted {other.accepted_points == null ? '—' : other.accepted_points.toFixed(2)}</span>
          </li>)}</ul>
          {!items.some((other) => other.id !== item.id && (other.accepted_points != null || other.suggested_points != null)) && <p>No previous estimates are available to compare yet.</p>}
        </details>}
        <details onToggle={(event) => { if (event.currentTarget.open && !history[item.id]) void loadHistory(item) }}><summary>History</summary>
          {!history[item.id] ? <p>Loading history…</p> : <ol className="history-list">{history[item.id].map((event) => <li key={event.id}><strong>{event.event_type.replaceAll('_', ' ')}</strong><span>{event.actor || 'Former user'} · {new Date(event.created_at + 'Z').toLocaleString()}</span><pre>{formatDetails(event.details)}</pre></li>)}</ol>}
        </details>
        <details><summary>Request a requirement change</summary>
          <form className="workspace-form" onSubmit={(event) => submitChange(event, item)}>
            <label>Why is a change needed?<textarea name="rationale" required maxLength={3000} /></label>
            <button type="button" className="secondary" disabled={analyzingItemId === item.id} onClick={(event) => {
              const form = event.currentTarget.form
              const rationale = String(new FormData(form ?? undefined).get('rationale') ?? '')
              void analyzeRequest(item, rationale)
            }}>{analyzingItemId === item.id ? 'Analyzing affected work…' : 'Analyze affected work items'}</button>
            <label>Proposed description<textarea name="description" required maxLength={5000} defaultValue={item.description} /></label>
            <fieldset><legend>Other items that may be affected</legend>
              {items.filter((candidate) => candidate.id !== item.id).map((candidate) => {
                const suggestion = impactSuggestions[item.id]?.find((impact) => impact.item_id === candidate.id)
                const selected = selectedImpacts[item.id]?.includes(candidate.id) ?? false
                return <label className="impact-check" key={candidate.id}>
                  <span className="check-row"><input type="checkbox" name="affected" value={candidate.id} checked={selected} onChange={(event) => setSelectedImpacts((current) => ({
                    ...current,
                    [item.id]: event.target.checked
                      ? [...(current[item.id] ?? []), candidate.id]
                      : (current[item.id] ?? []).filter((id) => id !== candidate.id),
                  }))} />{candidate.title}</span>
                  {suggestion && <span>{suggestion.reason}</span>}
                </label>
              })}
              {items.length <= 1 && <p>No other work items to analyze.</p>}
            </fieldset>
            <button type="submit">Submit change request</button>
          </form>
        </details>
      </article>)}</div>}
    </section>

    <section className="panel"><h2>Requirement change requests</h2>
      <p>Submitting a request applies the proposed description immediately and starts estimate recalculation.</p>
      {requests.length === 0 ? <p>No change requests.</p> : <div className="request-list">{requests.map((change) => <article className="request-card" key={change.id}>
        <div className="item-title-row"><h3>{change.work_item_title}</h3><span className="status-label">{change.status.replaceAll('_', ' ')}</span></div>
        <p>Submitted by {change.requester}</p><p><strong>Reason:</strong> {change.rationale}</p><p><strong>Proposed description:</strong> {change.proposed_description}</p>
        {change.affected_items.length > 0 && <p><strong>Potentially affected:</strong> {change.affected_items.map((item) => item.title).join(', ')}</p>}
        {change.review_note && <p><strong>Review note:</strong> {change.review_note}</p>}
        {project?.is_manager && change.status === 'awaiting_project_manager' && <div className="button-row">
          <button onClick={() => reviewRequest(change.id, 'accept')}>Accept and update</button><button className="secondary" onClick={() => reviewRequest(change.id, 'decline')}>Decline</button>
        </div>}
        {project?.is_team_lead && change.status === 'awaiting_team_lead' && <div className="button-row"><button onClick={() => reviewRequest(change.id, 'forward')}>Forward to project managers</button></div>}
      </article>)}</div>}
    </section>
  </>
}

function formatDetails(value: string) {
  try { return JSON.stringify(JSON.parse(value), null, 2) } catch { return value }
}

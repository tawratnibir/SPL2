import Icon from './Icon'

export type HistoryEvent = { id: number; event_type: string; details: string; created_at: string; actor: string | null; actor_id?: number | null }
const labels: Record<string, string> = {
  created: 'Created this work item', imported: 'Imported this work item', requirement_edited: 'Updated the requirement',
  estimate_confirmed: 'Confirmed the team estimate', estimate_cleared: 'Cleared the team estimate', accepted_points_changed: 'Changed team-decided points',
  suggested_points_changed: 'Updated the suggested estimate', suggested_recalculation_failed: 'Could not recalculate the suggested estimate',
  status_changed: 'Updated progress', reopened: 'Reopened this work item', assignments_changed: 'Updated assignments',
  developer_joined: 'Joined this work item', blocked_changed: 'Updated the blocked state',
  added_to_sprint: 'Added this item to a sprint', removed_from_sprint: 'Removed this item from a sprint', sprint_closed: 'Moved unfinished work after sprint closeout',
  change_request_submitted: 'Proposed a requirement change', change_request_accepted: 'Accepted a requirement change',
  change_request_applied: 'Applied a requirement change', change_request_declined: 'Declined a requirement change',
  change_may_affect_item: 'Flagged a possible requirement impact', change_impact_resolved: 'Resolved a requirement impact',
}
function text(value: unknown): string {
  if (value === null || value === undefined) return 'Not set'
  if (Array.isArray(value)) return value.length ? value.map(text).join(', ') : 'None'
  if (typeof value === 'object') return Object.entries(value as Record<string, unknown>).map(([key, v]) => `${key.replaceAll('_', ' ')}: ${text(v)}`).join('\n')
  return typeof value === 'string' && ['in_progress', 'in_review'].includes(value) ? value.replaceAll('_', ' ') : String(value)
}
export default function WorkItemHistory({ entries, projectId, loading }: { entries: HistoryEvent[]; projectId: number; loading: boolean }) {
  if (loading) return <p role="status">Loading history…</p>
  if (!entries.length) return <div className="empty-state"><h3>No history yet</h3><p>Progress, estimates, assignments, and requirement changes will appear here.</p></div>
  return <ol className="activity-timeline">{entries.map((entry) => {
    let data: Record<string, unknown> = {}
    try { const parsed: unknown = JSON.parse(entry.details); if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) data = parsed as Record<string, unknown> } catch { /* Older events may contain plain text. */ }
    const timestamp = entry.created_at.includes('T') ? entry.created_at : entry.created_at.replace(' ', 'T')
    const date = new Date(/[Zz]|[+-]\d\d:\d\d$/.test(timestamp) ? timestamp : `${timestamp}Z`)
    const hasDiff = 'before' in data && 'after' in data
    const isLong = hasDiff && (typeof data.before === 'object' || typeof data.after === 'object' || text(data.before).length + text(data.after).length > 180)
    const note = data.reason || data.rationale || data.review_note || data.note
    return <li key={entry.id}><span className="timeline-marker"><Icon name="history" /></span><article className="timeline-entry">
      <header><div><strong>{entry.actor_id ? <a href={`/projects/${projectId}/people/${entry.actor_id}`}>{entry.actor || 'Former user'}</a> : entry.actor || 'System'}</strong><span>{labels[entry.event_type] || entry.event_type.replaceAll('_', ' ')}</span></div><time dateTime={date.toISOString()} title={date.toLocaleString()}>{date.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}</time></header>
      {Boolean(note) && <p className="timeline-note">{text(note)}</p>}
      {hasDiff && (isLong ? <details className="timeline-diff-disclosure"><summary>View changes</summary><div className="timeline-diff"><div><h4>Before</h4><p>{text(data.before)}</p></div><div><h4>After</h4><p>{text(data.after)}</p></div></div></details> : <p className="timeline-transition"><span>{text(data.before)}</span><span aria-label="changed to">→</span><strong>{text(data.after)}</strong></p>)}
      {'points' in data && <p className="timeline-meta">Suggested estimate <strong>{text(data.points)} points</strong></p>}
      {Boolean(data.sprint_name) && <p className="timeline-meta">Sprint {data.sprint_id ? <a href={`/projects/${projectId}/sprints/${data.sprint_id}`}>{text(data.sprint_name)}</a> : text(data.sprint_name)}</p>}
      {Boolean(data.change_request_id || data.request_id) && <p className="timeline-meta"><a href={`/projects/${projectId}#change-request-${data.change_request_id || data.request_id}`}>View requirement change #{text(data.change_request_id || data.request_id)}</a></p>}
      {Boolean(data.destination) && <p className="timeline-meta">Moved to {text(data.destination)}</p>}
      {data.requires_reestimation === true && <p className="estimate-state pending">Team estimate requires reconfirmation.</p>}
      {Boolean(data.description) && <details className="timeline-diff-disclosure"><summary>Initial description</summary><p>{text(data.description)}</p></details>}
      {Boolean(data.details) && <details className="timeline-diff-disclosure"><summary>Estimation details</summary><p>{text(data.details)}</p></details>}
    </article></li>
  })}</ol>
}

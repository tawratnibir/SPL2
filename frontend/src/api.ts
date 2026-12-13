export async function api<T>(path: string, options: RequestInit = {}): Promise<T> {
  const response = await fetch(path, {
    ...options,
    headers: {
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...options.headers,
    },
  })
  if (!response.ok) {
    const body = await response.json().catch(() => null)
    const detail = body?.detail
    const message = typeof detail === 'string' ? detail : Array.isArray(detail) ? detail.map((item) => item.msg).join('; ') : detail?.message ?? 'Something went wrong.'
    throw new Error(message)
  }
  if (response.status === 204) return undefined as T
  return response.json()
}

export type User = { id: number; name: string; email: string; username: string | null; email_verified: boolean; has_password?: boolean; photo_url?: string | null }
export type Team = { id: number; name: string; organization: string; organization_id?: number; role: string }
export type Project = {
  id: number
  name: string
  team: string
  organization: string
  role: string
  organization_id?: number | null
  teams?: { id: number; name: string; organization: string }[]
  members?: ProjectMember[]
  is_manager?: boolean
  is_team_lead?: boolean
  allow_work_item_creation?: 'team_members' | 'team_leads'
  change_request_route?: 'project_manager' | 'team_lead'
  estimator_project?: string
}
export type ProjectMember = { id: number; name: string; email: string; username?: string | null; role: 'project_manager' | 'member' }
export type WorkItem = {
  id: number; project_id: number; title: string; description: string;
  suggested_points: number | null; accepted_points: number | null;
  // BEGIN SPRINT ANALYTICS (REMOVABLE)
  status: 'backlog' | 'ready' | 'in_progress' | 'in_review' | 'done'
  estimate_confirmed: boolean
  confirmed_by: number | null
  confirmed_at: string | null
  blocked_reason: string
  reporting_team_id: number | null
  teams: { id: number; name: string }[]
  developers: Person[]
  sprint: { id: number; name: string; status: string } | null
  can_update_progress: boolean
  can_manage_assignments: boolean
  // END SPRINT ANALYTICS (REMOVABLE)
}
export type Person = { id: number; name: string; username: string | null; email?: string; photo_url?: string | null }
export type ProjectPeople = { people: Person[]; teams: { id: number; name: string }[]; current_user_id: number }
export const progressStates = [
  { value: 'backlog', label: 'Backlog' }, { value: 'ready', label: 'Ready' },
  { value: 'in_progress', label: 'In progress' }, { value: 'in_review', label: 'In review' }, { value: 'done', label: 'Done' },
] as const
export type SprintItem = WorkItem & { committed_points: number; completed_points: number | null; added_at: string; removed_at: string | null; completed_at: string | null; started_points: number | null; finished_status: WorkItem['status'] | null; current_status?: WorkItem['status'] }
export type Sprint = {
  id: number; name: string; goal: string; team_id: number; team_name: string;
  teams: { id: number; name: string }[]; scrum_master_id: number | null; scrum_master: Person | null;
  start_date: string; end_date: string; target_points: number; planned_points: number | null;
  status: 'planned' | 'active' | 'completed' | 'cancelled'; can_manage: boolean;
  items: SprintItem[]; start_blockers: { item_id: number | null; title: string; reason?: string }[];
  scope_events: { id: number; work_item_id: number; title: string; actor: string; event_type: string; before_points: number; after_points: number; created_at: string }[];
  completed_at?: string | null;
}
export type Notification = {
  id: number | string; kind: string; title: string; body: string; read_at: string | null;
  team_id?: number; project_id?: number; work_item_id?: number; change_request_id?: number
  created_at?: string | null
}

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
    throw new Error(body?.detail ?? 'Something went wrong.')
  }
  if (response.status === 204) return undefined as T
  return response.json()
}

export type User = { id: number; name: string; email: string; username: string | null; email_verified: boolean; has_password?: boolean }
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
  status: 'backlog' | 'in_progress' | 'done'
  // END SPRINT ANALYTICS (REMOVABLE)
}
export type Notification = {
  id: number | string; kind: string; title: string; body: string; read_at: string | null;
  team_id?: number; project_id?: number; work_item_id?: number; change_request_id?: number
  created_at?: string | null
}

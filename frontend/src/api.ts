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

export type User = { id: number; name: string; email: string }
export type Team = { id: number; name: string; organization: string; role: string }
export type Project = {
  id: number
  name: string
  team: string
  organization: string
  role: string
}
export type WorkItem = { id: number; title: string; description: string }

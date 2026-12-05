import { useEffect, useState, type ReactNode } from 'react'
import { api, type User } from '../api'

export default function WorkspaceLayout({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    api<User>('/api/me')
      .then(setUser)
      .catch(() => { window.location.href = '/login' })
      .finally(() => setLoading(false))
  }, [])

  async function logout() {
    await api('/api/logout', { method: 'POST' })
    window.location.href = '/login'
  }

  if (loading || !user) return <main><p>Loading account…</p></main>

  return (
    <main>
      <header className="topbar">
        <div><a className="brand" href="/">TaskCraft</a><p>{user.name}</p></div>
        <button className="secondary" onClick={logout}>Log out</button>
      </header>
      <nav aria-label="Workspace">
        <a href="/">Projects</a>
        <a href="/teams">Teams</a>
        <a href="/teams/join">Join a team</a>
        <a href="/organizations/new">New organization</a>
      </nav>
      {children}
    </main>
  )
}

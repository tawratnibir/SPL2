import { useEffect, useState, type ReactNode } from 'react'
import { api, type Notification, type User } from '../api'

type Context = { teams: { id: number; name: string; organization: string }[]; organizations: { id: number; name: string }[] }

export default function WorkspaceLayout({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null)
  const [loading, setLoading] = useState(true)
  const [context, setContext] = useState<Context>({ teams: [], organizations: [] })
  const [importantCount, setImportantCount] = useState(0)

  useEffect(() => {
    api<User>('/api/me').then(async (nextUser) => {
      if (!nextUser.username) {
        window.location.href = '/complete-profile'
        return
      }
      const [nextContext, notifications] = await Promise.all([
        api<Context>('/api/workspace-context'), api<Notification[]>('/api/notifications'),
      ])
      setUser(nextUser)
      setContext(nextContext)
      setImportantCount(notifications.filter((item) => !item.read_at).length)
    })
      .catch(() => { window.location.href = '/login' })
      .finally(() => setLoading(false))
  }, [])

  async function logout() {
    await api('/api/logout', { method: 'POST' })
    window.location.href = '/login'
  }

  if (loading || !user) return <main><p>Loading account…</p></main>
  const contextLabel = context.teams.length
    ? context.teams.map((team) => `${team.organization} / ${team.name}`).join(' · ')
    : context.organizations.map((organization) => organization.name).join(', ') || 'No organization'

  return (
    <main>
      <header className="topbar">
        <div><a className="brand" href="/">TaskCraft</a><p><a className="profile-link" href="/profile"><strong>{user.name}</strong> @{user.username}</a><span className="context-label">{contextLabel}</span></p></div>
        <button className="secondary" onClick={logout}>Log out</button>
      </header>
      <nav className="workspace-nav" aria-label="Workspace">
        <a className="workspace-notifications-link" href="/notifications" aria-label={`Notifications${importantCount ? `, ${importantCount} unread` : ''}`}>
          <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 2.5a5 5 0 0 0-5 5v2.2c0 .7-.25 1.38-.7 1.9L3 13.1v1.1h14v-1.1l-1.3-1.5a2.9 2.9 0 0 1-.7-1.9V7.5a5 5 0 0 0-5-5Zm-2 13.2a2 2 0 0 0 4 0" /></svg>
          <span>Notifications</span>{importantCount > 0 && <span className="notification-count">{importantCount > 99 ? '99+' : importantCount}</span>}
        </a>
        <a href="/">Projects</a>
        <a href="/projects/new">New project</a>
        <a href="/teams">Teams</a>
      </nav>
      {children}
    </main>
  )
}

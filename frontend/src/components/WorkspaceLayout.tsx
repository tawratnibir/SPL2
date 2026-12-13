import { useEffect, useState, type ReactNode } from 'react'
import { api, type Notification, type User } from '../api'
import Avatar from './Avatar'

type Context = { teams: { id: number; name: string; organization: string }[]; organizations: { id: number; name: string }[] }

export default function WorkspaceLayout({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null)
  const [loading, setLoading] = useState(true)
  const [context, setContext] = useState<Context>({ teams: [], organizations: [] })
  const [importantCount, setImportantCount] = useState(0)

  useEffect(() => {
    const update = (event: Event) => setUser((event as CustomEvent<User>).detail)
    window.addEventListener('account:updated', update)
    return () => window.removeEventListener('account:updated', update)
  }, [])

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

  const projectPath = window.location.pathname.match(/^\/projects\/(\d+)/)
  return <main className="workspace-shell">
    <header className="app-header">
      <div className="app-header-left"><a className="brand" href="/">TaskCraft</a>
        {projectPath && <a className="workspace-return" href="/">All projects</a>}
      </div>
      <div className="app-header-right">
        <a className="header-notifications" href="/notifications" aria-label={`Notifications${importantCount ? `, ${importantCount} unread` : ''}`} title="Notifications">
          <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 2.5a5 5 0 0 0-5 5v2.2c0 .7-.25 1.38-.7 1.9L3 13.1v1.1h14v-1.1l-1.3-1.5a2.9 2.9 0 0 1-.7-1.9V7.5a5 5 0 0 0-5-5Zm-2 13.2a2 2 0 0 0 4 0" /></svg>
          {importantCount > 0 && <span className="notification-count">{importantCount > 99 ? '99+' : importantCount}</span>}
        </a>
        <details className="account-menu"><summary><Avatar name={user.name} photoUrl={user.photo_url} className="account-avatar" /><span>{user.name}</span></summary>
          <div className="account-menu-content"><strong>@{user.username}</strong><p>{contextLabel}</p><a href="/profile">Your profile</a><button onClick={logout}>Log out</button></div>
        </details>
      </div>
    </header>
    <div className="workspace-content">{children}</div>
  </main>
}

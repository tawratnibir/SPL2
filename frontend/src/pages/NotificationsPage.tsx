import { useEffect, useState } from 'react'
import { api, type Notification } from '../api'

export default function NotificationsPage() {
  const [notifications, setNotifications] = useState<Notification[]>([])
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')

  async function refresh() {
    setNotifications(await api<Notification[]>('/api/notifications'))
  }

  useEffect(() => { refresh().catch((reason: Error) => setError(reason.message)) }, [])

  async function acceptInvite(code: string) {
    try {
      await api('/api/invitations/accept', { method: 'POST', body: JSON.stringify({ code }) })
      setMessage('You joined the team.'); await refresh()
      window.location.href = '/teams'
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not accept invitation.') }
  }

  async function markRead(id: number | string) {
    if (typeof id !== 'number') return
    try { await api(`/api/notifications/${id}/read`, { method: 'POST' }); await refresh() }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not update notification.') }
  }

  return <>
    <p><a href="/">Your projects</a></p>
    <h1>Notifications</h1>
    <p>Invitations and project updates that need your attention.</p>
    {error && <p role="alert" className="notice error-notice">{error}</p>}
    {message && <p role="status" className="notice">{message}</p>}
    {notifications.length === 0 ? <p>No notifications.</p> : <div className="notification-list">
      {notifications.map((notification) => <article className={`notification-card ${notification.read_at ? '' : 'unread'}`} key={`${notification.kind}-${notification.id}`}>
        <div><p className="eyebrow">{notification.kind === 'invitation' ? 'Important invitation' : notification.kind.replaceAll('_', ' ')}</p>
          <h2>{notification.title}</h2><p>{notification.body}</p>
          {notification.created_at && <time>{new Date(notification.created_at + 'Z').toLocaleString()}</time>}
        </div>
        {notification.kind === 'invitation' && <button onClick={() => acceptInvite(String(notification.id))}>Accept invitation</button>}
        {notification.project_id && <a className="button-link" href={notification.change_request_id
          ? `/projects/${notification.project_id}#change-request-${notification.change_request_id}`
          : `/projects/${notification.project_id}`}>{notification.change_request_id ? 'Review requirement change' : 'Open project'}</a>}
        {notification.kind !== 'invitation' && !notification.read_at && typeof notification.id === 'number' && <button className="secondary" onClick={() => markRead(notification.id)}>Mark read</button>}
      </article>)}
    </div>}
  </>
}

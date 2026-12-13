import { useEffect, useState, type FormEvent } from 'react'
import Modal from '../components/Modal'
import Icon from '../components/Icon'
import Avatar from '../components/Avatar'
import ProfilePhotoEditor from '../components/ProfilePhotoEditor'
import { api, type Team, type User } from '../api'

type Organization = { id: number; name: string; is_owner: boolean; can_create_team: boolean }
type OrganizationMember = { id: number; name: string; username: string | null }
type Context = { teams: Team[]; organizations: Organization[] }
type LeaveTeamResult = { promoted_team_lead: { name: string; username: string | null } | null }
type LeaveOrganizationResult = { promoted_team_leads: { name: string; username: string | null }[] }

export default function ProfilePage() {
  const [tab, setTab] = useState<'account' | 'teams' | 'organizations'>('account')
  const [passwordOpen, setPasswordOpen] = useState(false)
  const [photoOpen, setPhotoOpen] = useState(false)
  const [user, setUser] = useState<User | null>(null)
  const [context, setContext] = useState<Context>({ teams: [], organizations: [] })
  const [organizationMembers, setOrganizationMembers] = useState<Record<number, OrganizationMember[]>>({})
  const [successors, setSuccessors] = useState<Record<number, string>>({})
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [busyAction, setBusyAction] = useState('')

  async function refresh() {
    const [profile, memberships] = await Promise.all([
      api<User>('/api/me'),
      api<Context>('/api/workspace-context'),
    ])
    setUser(profile)
    setContext(memberships)
    const ownerOrganizations = memberships.organizations.filter((organization) => organization.is_owner)
    const memberLists = await Promise.all(ownerOrganizations.map(async (organization) => [
      organization.id,
      await api<OrganizationMember[]>(`/api/organizations/${organization.id}/members`),
    ] as const))
    const byOrganization: Record<number, OrganizationMember[]> = {}
    for (const [organizationId, members] of memberLists) byOrganization[organizationId] = members
    setOrganizationMembers(byOrganization)
  }

  useEffect(() => {
    refresh().catch((reason: Error) => setError(reason.message))
  }, [])

  async function changePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const fields = new FormData(form)
    const newPassword = String(fields.get('new_password') ?? '')
    if (newPassword !== String(fields.get('confirm_password') ?? '')) {
      setError('The new passwords do not match.')
      setMessage('')
      return
    }
    setBusyAction('password')
    setError('')
    setMessage('')
    try {
      await api('/api/change-password', {
        method: 'POST',
        body: JSON.stringify({
          current_password: fields.get('current_password') ?? '',
          new_password: newPassword,
        }),
      })
      setUser(await api<User>('/api/me'))
      form.reset()
      setPasswordOpen(false)
      setMessage(user?.has_password ? 'Password changed.' : 'Password added. You can now sign in with email and password.')
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not update your password.')
    } finally {
      setBusyAction('')
    }
  }

  async function leaveTeam(team: Team) {
    const detail = team.role === 'team_lead'
      ? ' If you are the last team lead, another member will be promoted to team lead.'
      : ''
    if (!window.confirm(`Leave ${team.name}? You will lose access granted through this team.${detail}`)) return
    setBusyAction(`team-${team.id}`)
    setError('')
    setMessage('')
    try {
      const result = await api<LeaveTeamResult>(`/api/teams/${team.id}/leave`, { method: 'POST' })
      setMessage(result.promoted_team_lead
        ? `You left ${team.name}. ${result.promoted_team_lead.name} is now a team lead.`
        : `You left ${team.name}.`)
      await refresh()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : `Could not leave ${team.name}.`)
    } finally {
      setBusyAction('')
    }
  }

  async function leaveOrganization(organization: Organization) {
    const transferId = successors[organization.id]
    const successor = organizationMembers[organization.id]?.find((member) => String(member.id) === transferId)
    if (organization.is_owner && !successor) {
      setError('Choose an organization member to receive ownership before leaving.')
      setMessage('')
      return
    }
    const confirmation = organization.is_owner
      ? `Transfer ${organization.name} to ${successor?.name} and leave?`
      : `Leave ${organization.name}? You will lose access granted through its teams.`
    if (!window.confirm(confirmation)) return
    setBusyAction(`organization-${organization.id}`)
    setError('')
    setMessage('')
    try {
      const result = await api<LeaveOrganizationResult>(`/api/organizations/${organization.id}/leave`, {
        method: 'POST',
        body: JSON.stringify(organization.is_owner ? { transfer_to_user_id: Number(transferId) } : {}),
      })
      setMessage(result.promoted_team_leads.length
        ? `You left ${organization.name}. Another member was made team lead where needed.`
        : `You left ${organization.name}.`)
      await refresh()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : `Could not leave ${organization.name}.`)
    } finally {
      setBusyAction('')
    }
  }

  return <div className="profile-page">
    <aside className="profile-identity">
      <button className="profile-photo-trigger" disabled={!user} onClick={() => setPhotoOpen(true)} aria-label="Change your profile picture"><Avatar name={user?.name || 'Profile'} photoUrl={user?.photo_url} className="profile-avatar" /><span className="profile-photo-edit-label">Edit picture</span></button>
      <h1>{user?.name || 'Your profile'}</h1><p className="profile-handle">{user?.username ? `@${user.username}` : 'Loading account…'}</p>
      <a className="button-link secondary-link profile-project-link" href="/">View your projects</a>
      <div className="profile-membership-counts"><span><Icon name="teams" /><strong>{context.teams.length}</strong> teams</span><span><Icon name="organizations" /><strong>{context.organizations.length}</strong> organizations</span></div>
      {user && <p className="profile-sidebar-email">{user.email}</p>}
    </aside>
    <div className="profile-body">
    {error && <p role="alert" className="notice error-notice">{error}</p>}
    {message && <p role="status" className="notice">{message}</p>}

    <nav className="view-tabs" aria-label="Profile sections">{(['account', 'teams', 'organizations'] as const).map((section) => <button key={section} aria-pressed={tab === section} className={tab === section ? 'active' : ''} onClick={() => setTab(section)}><Icon name={section} />{section === 'account' ? 'Overview' : section === 'teams' ? 'Teams' : 'Organizations'}{section !== 'account' && <span className="tab-count">{section === 'teams' ? context.teams.length : context.organizations.length}</span>}</button>)}</nav>
    <div className="profile-grid">
      <section hidden={tab !== 'account'} className="panel profile-panel">
        <div className="profile-panel-heading"><div><h2>Account details</h2><p>Your name and unique username identify you across TaskCraft.</p></div></div>
        {user ? <dl className="profile-details">
          <div><dt>Name</dt><dd>{user.name}</dd></div>
          <div><dt>Username</dt><dd>@{user.username}</dd></div>
          <div><dt>Email</dt><dd>{user.email}</dd></div>
        </dl> : <p>Loading account…</p>}
      </section>

      <section hidden={tab !== 'account'} className="panel profile-panel account-security-row"><div><h2>Password</h2><p>{user?.has_password ? 'Update the password you use to sign in.' : 'Add a password for email sign-in.'}</p></div><button className="secondary" onClick={() => { setError(''); setPasswordOpen(true) }}>{user?.has_password ? 'Change password' : 'Add password'}</button></section>
      <section hidden={tab !== 'account'} className="panel profile-panel account-security-row"><div><h2>Profile picture</h2><p>Shown on your profile and beside your name in work items.</p></div><button disabled={!user} onClick={() => setPhotoOpen(true)}>{user?.photo_url ? 'Change picture' : 'Add picture'}</button></section>
      {photoOpen && user && <ProfilePhotoEditor user={user} onClose={() => setPhotoOpen(false)} onSaved={(updated) => { setUser(updated); setMessage('Profile picture updated.') }} />}
      {passwordOpen && <Modal title={user?.has_password ? 'Change password' : 'Add password'} onClose={() => setPasswordOpen(false)}>
        {error && <p role="alert" className="notice error-notice">{error}</p>}
        {user ? <form className="workspace-form profile-password-form" onSubmit={changePassword}>
          {user.has_password && <label>Current password<input name="current_password" type="password" autoComplete="current-password" required /></label>}
          <label>New password<input name="new_password" type="password" minLength={8} maxLength={128} autoComplete="new-password" required /></label>
          <label>Confirm new password<input name="confirm_password" type="password" minLength={8} maxLength={128} autoComplete="new-password" required /></label>
          <button type="submit" disabled={busyAction === 'password'}>{busyAction === 'password' ? 'Saving…' : user.has_password ? 'Change password' : 'Add password'}</button>
        </form> : <p>Loading account…</p>}
      </Modal>}

      <section hidden={tab !== 'organizations'} className="panel profile-panel">
        <div className="profile-panel-heading"><div><h2>Organizations</h2><p>Your organization memberships and ownership.</p><a className="button-link" href="/organizations/new">Create organization</a></div></div>
        {context.organizations.length === 0 ? <p className="profile-empty">You are not part of an organization yet.</p> : <ul className="profile-membership-list">
          {context.organizations.map((organization) => {
            const members = organizationMembers[organization.id] ?? []
            return <li key={organization.id}>
              <div className="profile-membership-main"><div><strong>{organization.name}</strong><span>{organization.is_owner ? 'Owner' : 'Member'}</span></div>
                {organization.is_owner ? members.length > 0 ? <details className="profile-leave-disclosure"><summary>Leave organization</summary><div className="profile-leave-organization">
                  <label>Transfer ownership to<select value={successors[organization.id] ?? ''} onChange={(event) => setSuccessors((current) => ({ ...current, [organization.id]: event.target.value }))}>
                    <option value="">Choose a member</option>
                    {members.map((member) => <option key={member.id} value={member.id}>{member.name}{member.username ? ` · @${member.username}` : ''}</option>)}
                  </select></label>
                  <button className="secondary" disabled={busyAction === `organization-${organization.id}`} onClick={() => void leaveOrganization(organization)}>Transfer and leave</button>
                </div></details> : <p className="profile-membership-note">Add another member before leaving. <a href="/teams">Manage teams</a> to create a team and invite them.</p> : <button className="secondary" disabled={busyAction === `organization-${organization.id}`} onClick={() => void leaveOrganization(organization)}>Leave organization</button>}
              </div>
            </li>
          })}
        </ul>}
      </section>

      <section hidden={tab !== 'teams'} className="panel profile-panel">
        <div className="profile-panel-heading"><div><h2>Teams</h2><p>Your team memberships.</p><div className="profile-section-actions"><a className="button-link" href="/teams/join">Join a team</a><a className="button-link secondary-link" href="/teams">Manage teams</a></div></div></div>
        {context.teams.length === 0 ? <p className="profile-empty">You are not in any teams yet.</p> : <ul className="profile-membership-list">
          {context.teams.map((team) => <li key={team.id}>
            <div className="profile-membership-main"><div><a href={`/teams/${team.id}`}><strong>{team.name}</strong></a><span>{team.organization} · {team.role.replaceAll('_', ' ')}</span></div>
              <button className="secondary" disabled={busyAction === `team-${team.id}`} onClick={() => void leaveTeam(team)}>Leave team</button>
            </div>
          </li>)}
        </ul>}
      </section>
    </div>
    </div>
  </div>
}

import { useEffect, useState } from 'react'
import ProjectLayout from './components/ProjectLayout'
import DeveloperProfilePage from './pages/DeveloperProfilePage'
import AuthPage from './pages/AuthPage'
import CompleteProfilePage from './pages/CompleteProfilePage'
// BEGIN SPRINT ANALYTICS (REMOVABLE)
import AnalyticsPage from './pages/AnalyticsPage'
// END SPRINT ANALYTICS (REMOVABLE)
import ChangeAnalysisPage from './pages/ChangeAnalysisPage'
import EstimatorPage from './pages/EstimatorPage'
import HomePage from './pages/HomePage'
import JoinTeamPage from './pages/JoinTeamPage'
import NewOrganizationPage from './pages/NewOrganizationPage'
import NewProjectPage from './pages/NewProjectPage'
import NotificationsPage from './pages/NotificationsPage'
import ProfilePage from './pages/ProfilePage'
import ProjectPage from './pages/ProjectPage'
import ProjectSettingsPage from './pages/ProjectSettingsPage'
// BEGIN SPRINT ANALYTICS (REMOVABLE)
import SprintPage from './pages/SprintPage'
// END SPRINT ANALYTICS (REMOVABLE)
import WorkItemPage from './pages/WorkItemPage'
import VerifyEmailPage from './pages/VerifyEmailPage'
import TeamPage from './pages/TeamPage'
import TeamsPage from './pages/TeamsPage'
import WorkspaceLayout from './components/WorkspaceLayout'

function App() {
  const [location, setLocation] = useState(() => window.location.pathname + window.location.search + window.location.hash)
  useEffect(() => {
    const update = () => setLocation(window.location.pathname + window.location.search + window.location.hash)
    const navigate = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
      const anchor = event.target instanceof Element ? event.target.closest('a') : null
      if (!anchor || anchor.hasAttribute('download') || (anchor.target && anchor.target !== '_self')) return
      const url = new URL(anchor.href, window.location.href)
      if (url.origin !== window.location.origin || url.pathname === '/estimate') return
      event.preventDefault()
      anchor.closest('details.account-menu')?.removeAttribute('open')
      if (url.href === window.location.href) return
      const pathChanged = url.pathname !== window.location.pathname
      window.history.pushState({}, '', url.pathname + url.search + url.hash)
      window.dispatchEvent(new Event('app:navigate'))
      if (pathChanged) window.scrollTo(0, 0)
    }
    window.addEventListener('popstate', update)
    window.addEventListener('hashchange', update)
    window.addEventListener('app:navigate', update)
    document.addEventListener('click', navigate)
    return () => {
      window.removeEventListener('popstate', update)
      window.removeEventListener('hashchange', update)
      window.removeEventListener('app:navigate', update)
      document.removeEventListener('click', navigate)
    }
  }, [])
  const path = location.split(/[?#]/)[0].replace(/\/$/, '') || '/'
  const parts = path.split('/').filter(Boolean)

  if (path === '/login') return <AuthPage registering={false} />
  if (path === '/register') return <AuthPage registering />
  if (path === '/verify-email') return <VerifyEmailPage />
  if (path === '/complete-profile') return <CompleteProfilePage />
  if (path === '/estimate') return <EstimatorPage />

  let page
  if (path === '/') page = <HomePage />
  else if (path === '/teams') page = <TeamsPage />
  else if (path === '/teams/join') page = <JoinTeamPage />
  else if (path === '/organizations/new') page = <NewOrganizationPage />
  else if (path === '/projects/new') page = <NewProjectPage />
  else if (path === '/notifications') page = <NotificationsPage />
  else if (path === '/profile') page = <ProfilePage />
  else if (parts[0] === 'projects' && parts[2] === 'people' && parts.length === 4 && /^\d+$/.test(parts[1]) && /^\d+$/.test(parts[3])) page = <DeveloperProfilePage key={`${parts[1]}-${parts[3]}`} projectId={Number(parts[1])} personId={Number(parts[3])} />
  else if (
    parts[0] === 'projects' &&
    parts[2] === 'settings' &&
    parts.length === 3 &&
    Number.isInteger(Number(parts[1]))
  ) {
    page = <ProjectSettingsPage projectId={Number(parts[1])} />
  }
  // BEGIN SPRINT ANALYTICS (REMOVABLE)
  else if (
    parts[0] === 'projects' &&
    parts[2] === 'analytics' &&
    parts.length === 3 &&
    Number.isInteger(Number(parts[1]))
  ) {
    page = <AnalyticsPage projectId={Number(parts[1])} />
  } else if (
    parts[0] === 'projects' &&
    parts[2] === 'sprints' &&
    parts.length === 4 &&
    Number.isInteger(Number(parts[1])) &&
    Number.isInteger(Number(parts[3]))
  ) {
    page = <SprintPage projectId={Number(parts[1])} sprintId={Number(parts[3])} />
  }
  // END SPRINT ANALYTICS (REMOVABLE)
  else if (
    parts[0] === 'projects' &&
    parts[2] === 'items' &&
    parts.length === 4 &&
    Number.isInteger(Number(parts[1])) &&
    Number.isInteger(Number(parts[3]))
  ) {
    page = <WorkItemPage projectId={Number(parts[1])} itemId={Number(parts[3])} />
  } else if (
    parts[0] === 'projects' &&
    parts.length === 4 &&
    Number.isInteger(Number(parts[1])) &&
    parts[2] === 'changes' &&
    parts[3] === 'new'
  ) {
    page = <ChangeAnalysisPage projectId={Number(parts[1])} />
  } else if (parts[0] === 'teams' && parts.length === 2 && Number.isInteger(Number(parts[1]))) {
    page = <TeamPage teamId={Number(parts[1])} />
  } else if (parts[0] === 'projects' && parts.length === 2 && Number.isInteger(Number(parts[1]))) {
    page = <ProjectPage projectId={Number(parts[1])} />
  } else {
    page = <><h1>Page not found</h1><p><a href="/">Return to projects</a></p></>
  }

  const projectId = parts[0] === 'projects' && /^\d+$/.test(parts[1] ?? '') ? Number(parts[1]) : null
  return <WorkspaceLayout>{projectId !== null ? <ProjectLayout key={projectId} projectId={projectId}>{page}</ProjectLayout> : page}</WorkspaceLayout>
}

export default App

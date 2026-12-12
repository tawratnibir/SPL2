import AuthPage from './pages/AuthPage'
import ChangeAnalysisPage from './pages/ChangeAnalysisPage'
import EstimatorPage from './pages/EstimatorPage'
import HomePage from './pages/HomePage'
import JoinTeamPage from './pages/JoinTeamPage'
import NewOrganizationPage from './pages/NewOrganizationPage'
import ProjectPage from './pages/ProjectPage'
import TeamPage from './pages/TeamPage'
import TeamsPage from './pages/TeamsPage'
import WorkspaceLayout from './components/WorkspaceLayout'

function App() {
  const path = window.location.pathname.replace(/\/$/, '') || '/'
  const parts = path.split('/').filter(Boolean)

  if (path === '/login') return <AuthPage registering={false} />
  if (path === '/register') return <AuthPage registering />
  if (path === '/estimate') return <EstimatorPage />

  let page
  if (path === '/') page = <HomePage />
  else if (path === '/teams') page = <TeamsPage />
  else if (path === '/teams/join') page = <JoinTeamPage />
  else if (path === '/organizations/new') page = <NewOrganizationPage />
  else if (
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

  return <WorkspaceLayout>{page}</WorkspaceLayout>
}

export default App

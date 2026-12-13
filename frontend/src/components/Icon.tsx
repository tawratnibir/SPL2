type IconName = 'items' | 'changes' | 'analytics' | 'settings' | 'account' | 'teams' | 'organizations' | 'project' | 'history'

const paths: Record<IconName, string> = {
  items: 'M4 3h16v18H4z M8 7h8 M8 12h8 M8 17h5',
  changes: 'M5 4v11a4 4 0 0 0 4 4h10 M15 15l4 4-4 4 M5 4l-3 3 M5 4l3 3 M14 3v7 M11 7l3 3 3-3',
  analytics: 'M4 20h17 M7 16V9 M12 16V4 M17 16v-5',
  settings: 'M4 6h16 M4 12h16 M4 18h16 M8 3v6 M16 9v6 M10 15v6',
  account: 'M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0 M4 21v-2a8 8 0 0 1 16 0v2',
  teams: 'M14 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0 M2 21v-2a8 8 0 0 1 16 0v2 M17 3a4 4 0 0 1 0 8 M22 21v-2a8 8 0 0 0-4-7',
  organizations: 'M4 21V3h12v18 M16 9h4v12 M2 21h20 M8 7h4 M8 11h4 M8 15h4',
  project: 'M3 5h7l2 3h9v12H3z',
  history: 'M3 12a9 9 0 1 0 3-6.7 M3 3v5h5 M12 7v5l3 2',
}

export default function Icon({ name }: { name: IconName }) {
  return <svg className="ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[name]} /></svg>
}

import { useEffect, useRef, useState, type FormEvent } from 'react'
import { api, type Project, type WorkItem } from '../api'

export default function ProjectPage({ projectId }: { projectId: number }) {
  const [project, setProject] = useState<Project | null>(null)
  const [items, setItems] = useState<WorkItem[]>([])
  const [openItem, setOpenItem] = useState<WorkItem | null>(null)
  const [error, setError] = useState('')
  const dialog = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    if (openItem && dialog.current && !dialog.current.open) {
      dialog.current.showModal()
    }
  }, [openItem])

  useEffect(() => {
    Promise.all([
      api<Project[]>('/api/projects'),
      api<WorkItem[]>(`/api/projects/${projectId}/items`),
    ]).then(([projects, workItems]) => {
      const found = projects.find((item) => item.id === projectId)
      if (!found) throw new Error('Project not found.')
      setProject(found)
      setItems(workItems)
    }).catch((reason: Error) => setError(reason.message))
  }, [projectId])

  async function addWorkItem(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const fields = new FormData(form)
    try {
      const item = await api<WorkItem>(`/api/projects/${projectId}/items`, {
        method: 'POST',
        body: JSON.stringify({ title: fields.get('title'), description: fields.get('description') }),
      })
      setItems((current) => [...current, item])
      form.reset()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not add work item.')
    }
  }

  return (
    <>
      <p><a href="/">Your projects</a></p>
      <h1>{project?.name ?? 'Project'}</h1>
      {project && <p>{project.organization} / {project.team}</p>}
      {error && <p role="alert">{error}</p>}
      {project && <p><a href={`/projects/${projectId}/changes/new`}>Analyze a requirement change</a></p>}
      <section>
        <h2>Add a work item</h2>
        <form onSubmit={addWorkItem}>
          <label htmlFor="title">Title</label><input id="title" name="title" required />
          <label htmlFor="description">Description</label><textarea id="description" name="description" rows={4} required />
          <button>Add work item</button>
        </form>
      </section>
      <section>
        <h2>Work items</h2>
        {items.length === 0 && !error && <p>No work items yet.</p>}
        <ul className="work-item-list">{items.map((item) => (
          <li key={item.id}>
            <button className="work-item-button" onClick={() => setOpenItem(item)}>
              <strong>{item.title}</strong>
              <span>{item.description}</span>
            </button>
          </li>
        ))}</ul>
      </section>
      <dialog ref={dialog} onClose={() => setOpenItem(null)} aria-labelledby="work-item-title">
        {openItem && <>
          <h2 id="work-item-title">{openItem.title}</h2>
          <p className="work-item-description">{openItem.description}</p>
          <button onClick={() => dialog.current?.close()}>Close</button>
        </>}
      </dialog>
    </>
  )
}

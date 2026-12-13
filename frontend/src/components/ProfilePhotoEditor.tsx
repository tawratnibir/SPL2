import { useEffect, useRef, useState, type ChangeEvent } from 'react'
import { api, type User } from '../api'
import Avatar from './Avatar'
import Modal from './Modal'

export default function ProfilePhotoEditor({ user, onClose, onSaved }: { user: User; onClose: () => void; onSaved: (user: User) => void }) {
  const [file, setFile] = useState<File | null>(null)
  const [preview, setPreview] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const previewRef = useRef<string | null>(null)
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => () => { if (previewRef.current) URL.revokeObjectURL(previewRef.current) }, [])
  function choose(event: ChangeEvent<HTMLInputElement>) {
    const image = event.currentTarget.files?.[0]
    if (!image) return
    event.currentTarget.value = ''
    setError('')
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(image.type)) { setError('Choose a JPEG, PNG, or WebP image.'); return }
    if (image.size > 5 * 1024 * 1024) { setError('Choose an image smaller than 5 MB.'); return }
    if (previewRef.current) URL.revokeObjectURL(previewRef.current)
    const url = URL.createObjectURL(image)
    previewRef.current = url; setFile(image); setPreview(url)
  }
  async function save(remove = false) {
    if (busy || (!remove && !file)) return
    setBusy(true); setError('')
    try {
      await api('/api/me/photo', remove ? { method: 'DELETE' } : { method: 'PUT', body: file, headers: { 'Content-Type': file!.type } })
      const updated = await api<User>('/api/me')
      onSaved(updated)
      window.dispatchEvent(new CustomEvent<User>('account:updated', { detail: updated }))
      onClose()
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not update your profile photo.') }
    finally { setBusy(false) }
  }
  return <Modal title="Profile picture" onClose={onClose}>
    {error && <p role="alert" className="notice error-notice">{error}</p>}
    <div className="photo-editor-preview">{preview ? <img src={preview} alt="Preview of your selected profile photo" /> : <Avatar name={user.name} photoUrl={user.photo_url} className="photo-preview-avatar" />}</div>
    <p className="form-help">JPEG, PNG, or WebP up to 5 MB. Your image will be cropped to a square and displayed as a circle.</p>
    <input ref={input} className="sr-only" type="file" accept="image/jpeg,image/png,image/webp" onChange={choose} aria-label="Choose profile picture" disabled={busy} />
    <div className="photo-editor-actions"><button className="secondary" disabled={busy} onClick={() => input.current?.click()}>{file ? 'Choose another image' : 'Choose image'}</button><button disabled={busy || !file} onClick={() => void save()}>{busy ? 'Saving…' : 'Save picture'}</button>{user.photo_url && <button className="danger-button" disabled={busy} onClick={() => void save(true)}>Remove picture</button>}</div>
  </Modal>
}

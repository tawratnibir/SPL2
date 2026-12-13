import { useState } from 'react'

export default function Avatar({ name, photoUrl, className = '' }: { name: string; photoUrl?: string | null; className?: string }) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null)
  const initials = name.trim().split(/\s+/).map((part) => part[0]).slice(0, 2).join('').toUpperCase() || '?'
  return <span className={`avatar-frame ${className}`} role="img" aria-label={`${name}'s profile picture`}>
    {photoUrl && failedUrl !== photoUrl ? <img src={photoUrl} alt="" onError={() => setFailedUrl(photoUrl)} /> : <span aria-hidden="true">{initials}</span>}
  </span>
}

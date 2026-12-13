import { useEffect, useRef, useState } from 'react'
import { api } from '../api'

type CredentialResponse = { credential: string }
type GoogleIdentity = {
  accounts: {
    id: {
      initialize(options: { client_id: string; callback: (response: CredentialResponse) => void }): void
      renderButton(element: HTMLElement, options: Record<string, string | number>): void
    }
  }
}

declare global {
  interface Window { google?: GoogleIdentity }
}

export default function GoogleSignInButton({ onCredential }: { onCredential: (credential: string) => void }) {
  const container = useRef<HTMLDivElement>(null)
  const [clientId, setClientId] = useState<string | null>()
  const [error, setError] = useState('')

  useEffect(() => {
    const controller = new AbortController()
    api<{ google_client_id: string | null }>('/api/config', { signal: controller.signal })
      .then((config) => {
        if (!controller.signal.aborted) setClientId(config.google_client_id?.trim() || null)
      })
      .catch(() => {
        if (!controller.signal.aborted) setError('Google sign-in configuration could not load. Check that the backend is running and refresh the page.')
      })
    return () => controller.abort()
  }, [])

  useEffect(() => {
    if (!clientId || !container.current) return
    let active = true
    const render = () => {
      if (!active || !window.google || !container.current) return
      container.current.replaceChildren()
      window.google.accounts.id.initialize({
        client_id: clientId,
        callback: (response) => onCredential(response.credential),
      })
      window.google.accounts.id.renderButton(container.current, {
        type: 'standard', theme: 'outline', size: 'large', text: 'continue_with',
        shape: 'rectangular', width: 320,
      })
    }
    const failed = () => { if (active) setError('Google sign-in could not load. Refresh the page to try again.') }

    const existing = document.querySelector<HTMLScriptElement>('script[data-google-identity]')
    const script = existing ?? document.createElement('script')
    if (!existing) {
      script.src = 'https://accounts.google.com/gsi/client'
      script.async = true
      script.defer = true
      script.dataset.googleIdentity = 'true'
    }
    script.addEventListener('load', render)
    script.addEventListener('error', failed)
    if (window.google) render()
    else if (!existing) document.head.appendChild(script)

    return () => {
      active = false
      script.removeEventListener('load', render)
      script.removeEventListener('error', failed)
    }
  }, [clientId, onCredential])

  if (error) return <p className="auth-helper" role="alert">{error}</p>
  if (clientId === undefined) return <p className="auth-helper" role="status">Loading Google sign-in…</p>
  if (!clientId) return <p className="auth-helper">Google sign-in is not configured. Set GOOGLE_CLIENT_ID in backend/.env and restart the backend.</p>
  return <div className="google-button-wrap" ref={container} aria-label="Continue with Google" />
}

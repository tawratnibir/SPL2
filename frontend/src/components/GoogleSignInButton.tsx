import { useEffect, useRef } from 'react'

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
  const clientId = import.meta.env.VITE_GOOGLE_CLIENT_ID?.trim() ?? ''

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

    const existing = document.querySelector<HTMLScriptElement>('script[data-google-identity]')
    const script = existing ?? document.createElement('script')
    if (!existing) {
      script.src = 'https://accounts.google.com/gsi/client'
      script.async = true
      script.defer = true
      script.dataset.googleIdentity = 'true'
    }
    script.addEventListener('load', render)
    if (window.google) render()
    else if (!existing) document.head.appendChild(script)

    return () => {
      active = false
      script.removeEventListener('load', render)
    }
  }, [clientId, onCredential])

  if (!clientId) return <p className="auth-helper">Google sign-in needs a VITE_GOOGLE_CLIENT_ID configuration.</p>
  return <div className="google-button-wrap" ref={container} aria-label="Continue with Google" />
}

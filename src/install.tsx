import { useEffect, useState } from 'preact/hooks'
import { copy } from './store'
import { Button, Icon, Logo } from './ui'

interface InstallPrompt extends Event {
  prompt(): Promise<{ outcome: 'accepted' | 'dismissed' }>
}
let pending: InstallPrompt | null = null
const waiting = new Set<() => void>()
addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault()
  pending = e as InstallPrompt
  waiting.forEach((f) => f())
})

const ua = navigator.userAgent
const isIOS = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)
/** Instagram, Snapchat, TikTok… ouvrent les liens dans leur propre fenêtre, où l'installation est impossible. */
const inApp = /Instagram|FBAN|FBAV|Snapchat|musical_ly|TikTok|BytedanceWebview/i.test(ua)
const standalone = () =>
  matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true

export const needsInstall = () =>
  !standalone() && matchMedia('(hover: none) and (pointer: coarse)').matches && !sessionStorage.getItem('banco.skip')

export function Install({ link, onSkip }: { link: { kind: 't' | 'a'; code: string } | null; onSkip: () => void }) {
  const [prompt, setPrompt] = useState(pending)
  const [done, setDone] = useState(false)
  useEffect(() => {
    const f = () => setPrompt(pending)
    waiting.add(f)
    const installed = () => setDone(true)
    addEventListener('appinstalled', installed)
    return () => {
      waiting.delete(f)
      removeEventListener('appinstalled', installed)
    }
  }, [])

  const install = async () => {
    const { outcome } = await prompt!.prompt()
    pending = null
    setPrompt(null)
    if (outcome === 'accepted') setDone(true)
  }
  const skip = () => {
    sessionStorage.setItem('banco.skip', '1')
    onSkip()
  }

  return (
    <div class="install">
      <div class="install-head">
        <div class="app-icon"><Logo size={64} /></div>
        <h1>Banco</h1>
        <p>Le blackjack entre amis.</p>
      </div>

      {link?.code && (
        <button type="button" class="ticket" onClick={() => copy(link.code, 'Code copié')}>
          <span>{link.kind === 't' ? 'On t’attend à la table' : 'Ton code cadeau : 500 jetons offerts'}</span>
          <strong>{link.code}</strong>
          <small>Touche pour copier, tu le colleras dans l’app</small>
        </button>
      )}

      {done ? (
        <p class="install-done">C’est installé. Ouvre <b>Banco</b> depuis ton écran d’accueil.</p>
      ) : inApp ? (
        <ol class="steps">
          <li><i><Icon name="more" size={20} /></i><span>Ouvre le menu de cette fenêtre</span></li>
          <li><i><Icon name="share" size={20} /></i><span>Choisis <b>Ouvrir dans {isIOS ? 'Safari' : 'le navigateur'}</b></span></li>
        </ol>
      ) : prompt ? (
        <Button class="big" onClick={install}>Installer l’app</Button>
      ) : isIOS ? (
        <ol class="steps">
          <li><i><Icon name="share" size={20} /></i><span>Touche <b>Partager</b><small>Tu ne le vois pas ? Il est dans le menu •••</small></span></li>
          <li><i><Icon name="addbox" size={20} /></i><span>Choisis <b>Sur l’écran d’accueil</b></span></li>
          <li><i><Logo size={18} /></i><span>Ouvre <b>Banco</b> comme une app normale</span></li>
        </ol>
      ) : (
        <ol class="steps">
          <li><i><Icon name="more" size={20} /></i><span>Ouvre le menu du navigateur</span></li>
          <li><i><Icon name="addbox" size={20} /></i><span>Choisis <b>Ajouter à l’écran d’accueil</b></span></li>
          <li><i><Logo size={18} /></i><span>Ouvre <b>Banco</b> comme une app normale</span></li>
        </ol>
      )}
      <button type="button" class="link" onClick={skip}>Continuer dans le navigateur</button>
    </div>
  )
}

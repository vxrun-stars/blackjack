import { api, set, state, tell, toast } from './store'

export const pushPossible = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
export const pushBlocked = () => pushPossible() && Notification.permission === 'denied'

const device = async () => (pushPossible() ? (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription() : null)

/** Cet appareil reçoit-il les notifications ? */
export async function readPush() {
  const sub = await device().catch(() => null)
  set({ pushHere: !!sub && Notification.permission === 'granted' })
}

export async function pushOn() {
  // La demande doit partir directement du toucher, avant toute attente.
  const answer = await Notification.requestPermission()
  if (answer !== 'granted') return toast('Les notifications sont bloquées dans les réglages du téléphone.', 'error')
  try {
    const { key } = await api<{ key: string }>('push')
    const reg = await navigator.serviceWorker.ready
    const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key }))
    const { endpoint, keys } = sub.toJSON()
    if (tell({ t: 'push', sub: { endpoint: endpoint!, p256dh: keys!.p256dh!, auth: keys!.auth! } })) set({ pushHere: true })
  } catch {
    toast('Impossible d’activer les notifications ici.', 'error')
  }
}

export async function pushOff() {
  const sub = await device().catch(() => null)
  if (sub) {
    if (state.online) tell({ t: 'unpush', endpoint: sub.endpoint })
    await sub.unsubscribe().catch(() => {})
  }
  set({ pushHere: false })
}

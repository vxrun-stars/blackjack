import { useEffect, useRef, useState } from 'preact/hooks'
import { checkMail, mailCode, toast } from './store'
import { Button, CodeInput } from './ui'

/** Un code envoyé par mail : rend un ticket, à échanger contre un compte. */
export function Login({ onTicket }: { onTicket: (ticket: string) => Promise<void> }) {
  const [email, setEmail] = useState('')
  const [sent, setSent] = useState(false)
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [wait, setWait] = useState(0)
  const going = useRef(false)

  useEffect(() => {
    if (wait <= 0) return
    const t = setTimeout(() => setWait(wait - 1), 1000)
    return () => clearTimeout(t)
  }, [wait])

  const attempt = async (job: () => Promise<void>, failed?: () => void) => {
    if (going.current) return
    going.current = true
    setBusy(true)
    try {
      await job()
    } catch (e) {
      toast((e as Error).message, 'error')
      failed?.()
    }
    going.current = false
    setBusy(false)
  }
  const ask = () => attempt(async () => {
    await mailCode(email)
    setSent(true)
    setCode('')
    setWait(45)
  })
  const check = (c: string) => attempt(async () => onTicket(await checkMail(email, c)), () => setCode(''))

  if (sent)
    return (
      <form class="login" onSubmit={(e) => { e.preventDefault(); if (code.length === 6) void check(code) }}>
        <p class="muted">On a envoyé un code à <b>{email.trim()}</b>. Regarde aussi dans les indésirables.</p>
        <CodeInput length={6} value={code} label="Code reçu par mail" digits onInput={(v) => {
          const c = v.replace(/\D/g, '').slice(0, 6)
          setCode(c)
          if (c.length === 6) void check(c)
        }} />
        <Button type="submit" class="big hot" busy={busy} disabled={code.length < 6}>Continuer</Button>
        <div class="login-foot">
          <button type="button" class="link" disabled={wait > 0} onClick={ask}>{wait > 0 ? `Renvoyer dans ${wait} s` : 'Renvoyer un code'}</button>
          <button type="button" class="link" onClick={() => setSent(false)}>Changer d’adresse</button>
        </div>
      </form>
    )
  return (
    <form class="login" onSubmit={(e) => { e.preventDefault(); void ask() }}>
      <input class="field" type="email" inputMode="email" value={email} placeholder="ton@mail.fr" aria-label="Ton adresse mail" autocomplete="email"
        autocapitalize="none" autocorrect="off" spellcheck={false} enterkeyhint="go" onInput={(e) => setEmail(e.currentTarget.value)} />
      <Button type="submit" class="big hot" busy={busy} disabled={!/^\S+@\S+\.\S{2,}$/.test(email.trim())}>Recevoir un code</Button>
    </form>
  )
}

import type { ComponentChildren, JSX } from 'preact'
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks'
import { useStore } from './store'

export const fmt = (n: number) => n.toLocaleString('fr-FR')

const reduced = matchMedia('(prefers-reduced-motion: reduce)')
export const calm = () => reduced.matches

/** Le verre s'éclaire sous le doigt : chaque surface touchée reçoit la position du contact. */
export function followTouch() {
  addEventListener('pointerdown', (e) => {
    const el = (e.target as Element).closest?.<HTMLElement>('.btn, .tool, .round, .choice')
    if (!el) return
    const r = el.getBoundingClientRect()
    el.style.setProperty('--x', `${e.clientX - r.x}px`)
    el.style.setProperty('--y', `${e.clientY - r.y}px`)
  }, { passive: true })
}

// ————— Icônes, dessinées sur la même grille —————

const paths = {
  back: 'M15 5l-7 7 7 7',
  chat: 'M4 6.5A2.5 2.5 0 016.5 4h11A2.5 2.5 0 0120 6.5v7a2.5 2.5 0 01-2.5 2.5H11l-4.5 4v-4A2.5 2.5 0 014 13.5z',
  plus: 'M12 5v14M5 12h14',
  share: 'M12 15V3.5M8 7l4-3.8L16 7M7 11H6a1.5 1.5 0 00-1.5 1.5v6A1.5 1.5 0 006 20h12a1.5 1.5 0 001.5-1.5v-6A1.5 1.5 0 0018 11h-1',
  copy: 'M9 9h9.5v11H9zM15 9V4H5v11h4',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  close: 'M6 6l12 12M18 6L6 18',
  send: 'M12 19V5.5M6 11l6-6 6 6',
  chevron: 'M9.5 6l6 6-6 6',
  more: 'M5.5 12h.01M12 12h.01M18.5 12h.01',
  hit: 'M12 4v10M8 10.500l4 4 4-4M5 15v3.500A1.500 1.500 0 006.500 20h11a1.500 1.500 0 001.500-1.500V15',
  stand: 'M8 12.500V6.200a1.300 1.300 0 012.600 0V11M10.600 11V4.800a1.300 1.300 0 012.600 0V11M13.200 11V5.800a1.300 1.300 0 012.600 0V12M15.800 12V8.300a1.300 1.300 0 012.600 0v6.200c0 3.600-2.300 6-5.700 6-2.700 0-4-1.100-5.300-3.200L5 13.400c-.9-1.500.9-2.700 2-1.500l1 1.200',
  double: 'M8.500 8.500h10v11h-10zM5.500 15.500v-11h10',
  split: 'M12 20v-6c0-3-6-3-6-8M12 14c0-3 6-3 6-8M3.500 8L6 5.300 8.500 8M15.500 8L18 5.300 20.500 8',
  sound: 'M4 9.500v5h3.500L12 18.500v-13L7.500 9.500zM15.500 9a4.200 4.200 0 010 6M18 6.500a7.800 7.800 0 010 11',
  mute: 'M4 9.500v5h3.500L12 18.500v-13L7.500 9.500zM16 9.500l5 5M21 9.500l-5 5',
  bolt: 'M13 3L5.500 13.500H11L10 21l8-11h-5.500z',
  bulb: 'M9 17.500h6M10 20.500h4M12 3.500a5.800 5.800 0 00-3.500 10.400c.5.500.8 1.200.8 2v.6h5.400v-.6c0-.8.300-1.500.800-2A5.800 5.800 0 0012 3.500z',
  table: 'M4.500 5.500h15v13h-15zM4.500 10h15M4.500 14.200h15M14 10v8.500',
  bell: 'M6 16.500V11a6 6 0 0112 0v5.500l1.500 1.500h-15zM10 20.500h4',
  lock: 'M6.500 11h11v8.500h-11zM8.500 11V8a3.500 3.500 0 017 0v3',
  friends: 'M9 11.500a3.500 3.500 0 100-7 3.500 3.500 0 000 7zM2.800 19.500c0-3.200 2.700-5 6.200-5s6.200 1.800 6.200 5M16 5a3.300 3.300 0 010 6.300M18 14.800c2 .7 3.200 2.200 3.200 4.700',
  addbox: 'M7 4h10a3 3 0 013 3v10a3 3 0 01-3 3H7a3 3 0 01-3-3V7a3 3 0 013-3zM12 8.5v7M8.5 12h7',
}
export function Icon({ name, size = 22 }: { name: keyof typeof paths; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" aria-hidden="true"
      stroke-width={name === 'more' ? 3 : 1.9} stroke-linecap="round" stroke-linejoin="round">
      <path d={paths[name]} />
    </svg>
  )
}

export function BotIcon({ size = 24 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path fill-rule="evenodd" d="M12 2.200a1.300 1.300 0 01.8 2.300V6H16a4 4 0 014 4v6a4 4 0 01-4 4H8a4 4 0 01-4-4v-6a4 4 0 014-4h3.200V4.500a1.300 1.300 0 01.8-2.300zM8.800 11a1.500 1.500 0 100 3 1.500 1.500 0 000-3zm6.400 0a1.500 1.500 0 100 3 1.500 1.500 0 000-3zM9.500 16.200v1.300h5v-1.300z" />
      <path d="M1.500 11.500h1.300v4H1.500zM21.200 11.500h1.300v4h-1.300z" />
    </svg>
  )
}

export function TabIcon({ name }: { name: 'play' | 'friends' | 'profile' }) {
  return (
    <svg width="26" height="26" viewBox="0 0 26 26" fill="currentColor" aria-hidden="true">
      {name === 'play' && (
        <>
          <rect x="3" y="5.5" width="11.5" height="16" rx="2.4" transform="rotate(-10 8.7 13.5)" opacity=".5" />
          <path fill-rule="evenodd" d="M12.4 4.6h8.2a2.4 2.4 0 012.4 2.4v12a2.4 2.4 0 01-2.4 2.4h-8.2A2.4 2.4 0 0110 19V7a2.4 2.4 0 012.4-2.4zm4.1 4.6l-3 3.9 3 3.9 3-3.9z" />
        </>
      )}
      {name === 'friends' && (
        <>
          <circle cx="9.5" cy="9" r="4" />
          <path d="M2 20.5c0-4 3.2-6.3 7.5-6.3s7.5 2.3 7.5 6.3c0 .6-.4 1-1 1H3c-.6 0-1-.4-1-1z" />
          <path opacity=".5" d="M17.5 5.4a3.6 3.6 0 010 7.2c-.8 0-1.500-.2-2.100-.6a5.500 5.500 0 000-6c.6-.4 1.300-.6 2.100-.6zM18.700 21.500H23c.6 0 1-.4 1-1 0-3.500-2.700-5.700-6.300-5.700 1 1.400 1.500 3.200 1.500 5.200 0 .5-.2 1-.5 1.500z" />
        </>
      )}
      {name === 'profile' && (
        <>
          <circle cx="13" cy="8.500" r="4.700" />
          <path d="M4 21c0-4.300 3.800-6.700 9-6.700s9 2.400 9 6.700c0 .8-.6 1.300-1.300 1.300H5.300C4.600 22.300 4 21.800 4 21z" />
        </>
      )}
    </svg>
  )
}

export function Logo({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" aria-hidden="true">
      <path fill="currentColor" fill-rule="evenodd" d={LOGO_PATH} />
    </svg>
  )
}
/** Un B dont les deux contre-formes sont un carreau et un cœur. */
export const LOGO_PATH =
  'M16 8h41c16 0 26 8.500 26 21.500 0 8-4 14-10.500 17C82 49.500 88 56.500 88 67c0 15.500-11.500 25-29.500 25H16a4 4 0 01-4-4V12a4 4 0 014-4z' +
  'M46 18.500L36.500 30.500 46 42.500 55.500 30.500z' +
  'M48 82C40 75.500 34 70.500 34 64c0-4.400 3.300-7.500 7.300-7.500 2.700 0 5.200 1.500 6.700 4 1.500-2.500 4-4 6.700-4 4 0 7.300 3.100 7.300 7.500 0 6.500-6 11.500-14 18z'

// ————— Briques —————

export function Avatar({ p, size = 44, dot }: { p: { name: string; color: string; boss?: boolean }; size?: number; dot?: boolean }) {
  return (
    <span class={`avatar ${p.boss ? 'royal' : ''}`} style={{ '--c': p.color, width: `${size}px`, height: `${size}px`, fontSize: `${size * 0.42}px` }} aria-hidden="true">
      {p.boss ? <i class="face"><img src="/boss/tete-1.webp" alt="" /></i> : [...p.name][0]?.toLocaleUpperCase('fr')}
      {dot && <i class="dot" />}
    </span>
  )
}

/** Un nombre qui défile jusqu'à sa nouvelle valeur au lieu de sauter. */
export function Count({ value }: { value: number }) {
  const [shown, setShown] = useState(value)
  const live = useRef(value)
  useEffect(() => {
    const from = live.current
    if (from === value || calm()) {
      live.current = value
      return setShown(value)
    }
    const t0 = performance.now()
    let raf = requestAnimationFrame(function step(t) {
      const k = Math.min(1, (t - t0) / 600)
      live.current = Math.round(from + (value - from) * (1 - (1 - k) ** 3))
      setShown(live.current)
      if (k < 1) raf = requestAnimationFrame(step)
    })
    return () => cancelAnimationFrame(raf)
  }, [value])
  return <span class="num">{fmt(shown)}</span>
}

export const ChipDot = () => (
  <svg class="chipdot" viewBox="0 0 20 20" aria-hidden="true">
    <circle cx="10" cy="10" r="10" fill="#d42c39" />
    <circle cx="10" cy="10" r="8.300" fill="none" stroke="#fff" stroke-width="3.200" stroke-dasharray="4.350 4.340" />
    <circle cx="10" cy="10" r="5.600" fill="#b81f2c" />
  </svg>
)

export function Switch({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} class="switch" onClick={() => onChange(!on)}>
      <i />
    </button>
  )
}

export function Button({ busy, class: c = '', children, ...rest }: Omit<JSX.IntrinsicElements['button'], 'class'> & { busy?: boolean; class?: string }) {
  return (
    <button type="button" {...rest} class={`btn ${c}`} aria-busy={busy} disabled={rest.disabled || busy}>
      {children}
    </button>
  )
}

/**
 * Feuille qui monte du bas. Elle suit le doigt, se laisse rattraper en plein mouvement,
 * et part dans la direction du geste.
 */
export function Sheet({ title, onClose, children, class: c = '' }: { title: string; onClose: () => void; children: ComponentChildren; class?: string }) {
  const panel = useRef<HTMLDivElement>(null)
  const scrim = useRef<HTMLDivElement>(null)
  const closing = useRef(false)
  const drag = useRef<{ y0: number; from: number; h: number; pts: [number, number][] } | null>(null)

  const move = (y: number, ms: number) => {
    const el = panel.current!
    const h = el.offsetHeight || 1
    el.style.transition = ms ? `transform ${ms}ms cubic-bezier(.32,.72,0,1)` : 'none'
    el.style.transform = `translateY(${y}px)`
    scrim.current!.style.transition = ms ? `opacity ${ms}ms ease-out` : 'none'
    scrim.current!.style.opacity = String(Math.max(0, 1 - Math.max(0, y) / h))
  }
  const close = (ms = 320) => {
    if (closing.current) return
    closing.current = true
    move(panel.current!.offsetHeight + 40, ms)
    setTimeout(onClose, ms - 40)
  }

  useLayoutEffect(() => {
    const before = document.activeElement as HTMLElement | null
    move(panel.current!.offsetHeight, 0)
    void panel.current!.offsetHeight
    move(0, 420)
    panel.current!.focus({ preventScroll: true })
    const key = (e: KeyboardEvent) => e.key === 'Escape' && close(200)
    addEventListener('keydown', key)
    return () => {
      removeEventListener('keydown', key)
      before?.focus?.({ preventScroll: true })
    }
  }, [])

  const down = (e: PointerEvent) => {
    if ((e.target as Element).closest('button') || closing.current) return
    ;(e.currentTarget as Element).setPointerCapture(e.pointerId)
    const from = new DOMMatrix(getComputedStyle(panel.current!).transform).m42
    move(from, 0)
    drag.current = { y0: e.clientY, from, h: panel.current!.offsetHeight, pts: [[e.timeStamp, e.clientY]] }
  }
  const track = (e: PointerEvent) => {
    const d = drag.current
    if (!d) return
    d.pts = [...d.pts, [e.timeStamp, e.clientY] as [number, number]].slice(-5)
    const y = d.from + e.clientY - d.y0
    // Vers le haut, ça résiste au lieu de bloquer net.
    move(y > 0 ? y : (y * d.h * 0.4) / (d.h - 0.4 * y), 0)
  }
  const up = () => {
    const d = drag.current
    if (!d) return
    drag.current = null
    const [a, b] = [d.pts[0]!, d.pts.at(-1)!]
    const v = b[0] > a[0] ? (b[1] - a[1]) / (b[0] - a[0]) : 0
    const y = d.from + b[1] - d.y0
    if (y + v * 200 > d.h * 0.45) close(Math.max(160, Math.min(320, (d.h - y) / Math.max(v, 1))))
    else move(0, 380)
  }

  return (
    <div class="sheet-root">
      <div class="scrim" ref={scrim} onClick={() => close()} />
      <div class={`sheet glass ${c}`} ref={panel} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1}>
        <header onPointerDown={down} onPointerMove={track} onPointerUp={up} onPointerCancel={up}>
          <h2>{title}</h2>
          <button type="button" class="round" aria-label="Fermer" onClick={() => close()}>
            <Icon name="close" size={18} />
          </button>
        </header>
        {children}
      </div>
    </div>
  )
}

/** Saisie d'un code en cases, avec un seul vrai champ derrière (collage et clavier marchent). */
export function CodeInput({ length, value, onInput, label }: { length: number; value: string; onInput: (v: string) => void; label: string }) {
  const ref = useRef<HTMLInputElement>(null)
  useEffect(() => ref.current?.focus({ preventScroll: true }), [])
  return (
    <label class="code" style={{ '--n': length }}>
      <input ref={ref} value={value} aria-label={label} inputMode="text" autocomplete="off" autocapitalize="characters" autocorrect="off"
        spellcheck={false} enterkeyhint="go" onInput={(e) => onInput(e.currentTarget.value)} />
      {Array.from({ length }, (_, i) => (
        <span key={i} class={i === Math.min(value.length, length - 1) ? 'cur' : ''}>
          {value[i] ?? ''}
        </span>
      ))}
    </label>
  )
}

export function Toasts() {
  const { toasts } = useStore()
  return (
    <div class="toasts" role="status" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.n} class={`toast glass ${t.tone ?? ''}`}>
          {t.text}
        </div>
      ))}
    </div>
  )
}

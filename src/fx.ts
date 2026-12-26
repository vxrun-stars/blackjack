import { calm } from './ui'

const COLORS = ['#ffd34d', '#ff5a7a', '#4ade80', '#60a5fa', '#ffffff', '#ff9a3d']
const OUT = 'cubic-bezier(.16,1,.3,1)'

const centre = (el: Element) => {
  const r = el.getBoundingClientRect()
  return [r.x + r.width / 2, r.y + r.height / 2] as const
}
function layer() {
  const el = document.createElement('div')
  el.className = 'fx'
  document.body.appendChild(el)
  return el
}

/** Des jetons quittent un point pour en rejoindre un autre, en arc, chacun à son rythme. */
export function flyChips(from: Element | null, to: Element | null, n: number) {
  if (!from || !to || calm()) return
  const [x0, y0] = centre(from)
  const [x1, y1] = centre(to)
  const box = layer()
  const runs = Array.from({ length: n }, (_, i) => {
    const c = document.createElement('i')
    c.className = 'coin'
    box.appendChild(c)
    const sx = x0 + (Math.random() - 0.5) * 50
    const sy = y0 + (Math.random() - 0.5) * 24
    const mx = (sx + x1) / 2 + (Math.random() - 0.5) * 130
    const my = (sy + y1) / 2 - 30 - Math.random() * 40
    return c.animate(
      [
        { transform: `translate(${sx}px,${sy}px) scale(.5) rotate(0)`, opacity: 0 },
        { transform: `translate(${sx}px,${sy - 12}px) scale(1) rotate(40deg)`, opacity: 1, offset: 0.18 },
        { transform: `translate(${mx}px,${my}px) scale(1.05) rotate(180deg)`, opacity: 1, offset: 0.55 },
        { transform: `translate(${x1}px,${y1}px) scale(.55) rotate(330deg)`, opacity: 0.2 },
      ],
      { duration: 760 + Math.random() * 180, delay: i * 45, easing: 'cubic-bezier(.45,.05,.35,1)', fill: 'both' },
    ).finished
  })
  void Promise.allSettled(runs).then(() => box.remove())
}

/** Éclat de confettis, réservé aux vrais grands moments. */
export function burst(at: Element | null, n = 44) {
  if (!at || calm()) return
  const [x, y] = centre(at)
  const box = layer()
  const runs = Array.from({ length: n }, (_, i) => {
    const c = document.createElement('i')
    c.className = 'bit'
    c.style.background = COLORS[i % COLORS.length]!
    if (i % 3 === 0) c.style.borderRadius = '50%'
    box.appendChild(c)
    const a = Math.random() * Math.PI * 2
    const d = 70 + Math.random() * 170
    const dx = Math.cos(a) * d
    const dy = Math.sin(a) * d * 0.8 - 50
    const spin = (Math.random() - 0.5) * 900
    return c.animate(
      [
        { transform: `translate(${x}px,${y}px) scale(.4)`, opacity: 1 },
        { transform: `translate(${x + dx}px,${y + dy}px) rotate(${spin * 0.6}deg) scale(1)`, opacity: 1, offset: 0.45, easing: 'cubic-bezier(.4,0,.8,.6)' },
        { transform: `translate(${x + dx * 1.15}px,${y + dy + 190}px) rotate(${spin}deg) scale(.8)`, opacity: 0 },
      ],
      { duration: 1300 + Math.random() * 500, easing: OUT, fill: 'both' },
    ).finished
  })
  void Promise.allSettled(runs).then(() => box.remove())
}

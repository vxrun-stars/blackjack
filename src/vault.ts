import { gsap } from 'gsap'
import {
  ACESFilmicToneMapping, AdditiveBlending, BoxGeometry, CanvasTexture, CylinderGeometry, DirectionalLight, DoubleSide, Group, InstancedMesh, Mesh, MeshBasicMaterial,
  MeshStandardMaterial, Object3D, PerspectiveCamera, PlaneGeometry, PMREMGenerator, PointLight, RepeatWrapping, Scene, SphereGeometry, SRGBColorSpace, TextureLoader, TorusGeometry, WebGLRenderer,
} from 'three'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'

/** Le coffre en 3D : il se débat, s'ouvre, et le boss sort du trésor. Chargé seulement quand il sert. */

const W = 2.6
const H = 1.15
const D = 1.6
const COINS = 150

function woodTexture() {
  const c = document.createElement('canvas')
  c.width = c.height = 256
  const g = c.getContext('2d')!
  g.fillStyle = '#6b3510'
  g.fillRect(0, 0, 256, 256)
  for (let i = 0; i < 900; i++) {
    g.fillStyle = `rgb(${Math.random() < 0.5 ? '40 16 2' : '165 92 38'} / ${0.05 + Math.random() * 0.12})`
    g.fillRect(Math.random() * 256, Math.random() * 256, 30 + Math.random() * 120, 1 + Math.random() * 1.6)
  }
  g.fillStyle = 'rgb(18 6 0 / 0.75)'
  for (let y = 0; y < 256; y += 64) g.fillRect(0, y, 256, 3)
  const t = new CanvasTexture(c)
  t.colorSpace = SRGBColorSpace
  t.wrapS = t.wrapT = RepeatWrapping
  return t
}

function glowTexture() {
  const c = document.createElement('canvas')
  c.width = c.height = 128
  const g = c.getContext('2d')!
  const r = g.createRadialGradient(64, 64, 0, 64, 64, 64)
  r.addColorStop(0, 'rgb(255 226 140 / 1)')
  r.addColorStop(0.35, 'rgb(255 170 40 / 0.45)')
  r.addColorStop(1, 'rgb(255 140 0 / 0)')
  g.fillStyle = r
  g.fillRect(0, 0, 128, 128)
  return new CanvasTexture(c)
}

export interface Vault {
  /** Tremble de plus en plus fort pendant `ms` ; inutile de dessiner tant qu'un film le cache. */
  charge(ms: number, hidden: boolean): void
  open(): void
  stop(): void
}

export async function buildVault(canvas: HTMLCanvasElement): Promise<Vault> {
  const bustTexture = await new TextureLoader().loadAsync('/boss/buste-1.webp')
  bustTexture.colorSpace = SRGBColorSpace
  const gl = new WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'high-performance' })
  gl.setPixelRatio(Math.min(devicePixelRatio, 2))
  gl.toneMapping = ACESFilmicToneMapping
  gl.toneMappingExposure = 1.15
  const scene = new Scene()
  const pmrem = new PMREMGenerator(gl)
  const env = pmrem.fromScene(new RoomEnvironment(), 0.03)
  scene.environment = env.texture
  scene.environmentIntensity = 1.05
  const sun = new DirectionalLight('#ffe2a6', 2.6)
  sun.position.set(-3, 5, 5)
  scene.add(sun)

  const front = new DirectionalLight('#ffd98a', 1.5)
  front.position.set(2.5, 1.2, 6)
  scene.add(front)

  const camera = new PerspectiveCamera(30, 1, 0.1, 60)
  const fit = () => {
    const w = canvas.clientWidth
    const h = canvas.clientHeight
    gl.setSize(w, h, false)
    camera.aspect = w / h
    // Le coffre garde la même place à l'écran, quelle que soit la forme du téléphone.
    const px = Math.min(w * 0.64, h * 0.31, 330)
    const dist = (W * h) / px / (2 * Math.tan((15 * Math.PI) / 180))
    camera.position.set(0, dist * 0.2, dist)
    camera.lookAt(0, 0, 0)
    camera.setViewOffset(w, h, 0, -h * 0.27, w, h)
    camera.updateProjectionMatrix()
  }
  fit()

  const wood = new MeshStandardMaterial({ map: woodTexture(), color: '#c99a5e', roughness: 0.5, metalness: 0.05 })
  const gold = new MeshStandardMaterial({ color: '#ffc648', roughness: 0.2, metalness: 1 })
  const dark = new MeshStandardMaterial({ color: '#1c0d02', roughness: 1 })
  const chest = new Group()
  const box = (w: number, h: number, d: number, x: number, y: number, z: number, m = wood, to: Object3D = chest) => {
    const b = new Mesh(new BoxGeometry(w, h, d), m)
    b.position.set(x, y, z)
    to.add(b)
    return b
  }
  const T = 0.1
  box(W, H, T, 0, -H / 2, D / 2 - T / 2)
  box(W, H, T, 0, -H / 2, -D / 2 + T / 2)
  box(T, H, D, -W / 2 + T / 2, -H / 2, 0)
  box(T, H, D, W / 2 - T / 2, -H / 2, 0)
  box(W, T, D, 0, -H + T / 2, 0, dark)
  // Cornières, bandes et serrure
  for (const y of [-0.05, -H + 0.06]) {
    box(W + 0.08, 0.12, 0.06, 0, y, D / 2 + 0.01, gold)
    for (const s of [-1, 1]) box(0.06, 0.12, D + 0.06, s * (W / 2 + 0.01), y, 0, gold)
  }
  for (const x of [-W / 2 + 0.05, -0.68, 0.68, W / 2 - 0.05]) box(0.17, H, 0.06, x, -H / 2, D / 2 + 0.015, gold)
  const rivets = new InstancedMesh(new SphereGeometry(0.035, 10, 8), gold, 16)
  const o = new Object3D()
  let n = 0
  for (const x of [-W / 2 + 0.05, -0.68, 0.68, W / 2 - 0.05])
    for (const y of [-0.05, -0.38, -0.75, -H + 0.06]) {
      o.position.set(x, y, D / 2 + 0.05)
      o.updateMatrix()
      rivets.setMatrixAt(n++, o.matrix)
    }
  chest.add(rivets)
  box(0.42, 0.46, 0.09, 0, -0.14, D / 2 + 0.06, gold)
  const hole = new Mesh(new CylinderGeometry(0.055, 0.055, 0.02, 20), dark)
  hole.rotation.x = Math.PI / 2
  hole.position.set(0, -0.1, D / 2 + 0.11)
  chest.add(hole)
  box(0.045, 0.14, 0.02, 0, -0.19, D / 2 + 0.105, dark)

  // Le couvercle bombé tourne autour de l'arête du fond.
  const lid = new Group()
  lid.position.set(0, 0, -D / 2)
  const arch = (r: number, len: number, x: number, m: MeshStandardMaterial) => {
    const a = new Mesh(new CylinderGeometry(r, r, len, 40, 1, false, 0, Math.PI), m)
    a.rotation.z = Math.PI / 2
    a.position.set(x, 0, D / 2)
    a.scale.x = 0.82
    lid.add(a)
  }
  const inner = new MeshStandardMaterial({ map: wood.map, color: '#a87a44', roughness: 0.62, side: DoubleSide })
  arch(D / 2, W, 0, inner)
  for (const x of [-W / 2 + 0.05, -0.68, 0.68, W / 2 - 0.05]) arch(D / 2 + 0.035, 0.17, x, gold)
  box(W + 0.08, 0.1, 0.06, 0, 0.05, D + 0.01, gold, lid)
  chest.add(lid)

  // Le trésor : un tas de pièces, et celles qui jailliront.
  const disc = new CylinderGeometry(0.15, 0.15, 0.035, 26)
  const heap = new InstancedMesh(disc, gold, 170)
  for (let i = 0; i < 170; i++) {
    const x = (Math.random() - 0.5) * (W - 0.5)
    const z = (Math.random() - 0.5) * (D - 0.45)
    o.position.set(x, -0.2 + 0.2 * Math.cos((x / W) * 2.6) * Math.cos((z / D) * 2.6) + Math.random() * 0.09, z)
    o.rotation.set(Math.random() * 1.1 - 0.55, Math.random() * 6, Math.random() * 1.1 - 0.55)
    o.updateMatrix()
    heap.setMatrixAt(i, o.matrix)
  }
  chest.add(heap)

  const bust = new Mesh(new PlaneGeometry(2.3, 2.045), new MeshBasicMaterial({ map: bustTexture, transparent: true, alphaTest: 0.02, toneMapped: false }))
  bust.position.set(-0.14, -1.5, -0.1)
  bust.scale.setScalar(0.75)
  bust.visible = false
  bust.renderOrder = 2
  chest.add(bust)

  const halo = new Mesh(new PlaneGeometry(6, 6), new MeshBasicMaterial({ map: glowTexture(), transparent: true, opacity: 0, blending: AdditiveBlending, depthWrite: false, toneMapped: false }))
  halo.position.set(0, 0.7, -1.2)
  halo.renderOrder = -1
  chest.add(halo)
  const lamp = new PointLight('#ffb52e', 0, 7, 1.6)
  lamp.position.set(0, 0.25, 0.3)
  chest.add(lamp)
  scene.add(chest)

  // Un petit anneau d'onde de choc à l'ouverture
  const ring = new Mesh(new TorusGeometry(1, 0.035, 8, 80), new MeshBasicMaterial({ color: '#ffe08a', transparent: true, opacity: 0, blending: AdditiveBlending, depthWrite: false }))
  ring.position.set(0, 0.1, 0.9)
  scene.add(ring)

  const rain = new InstancedMesh(disc, gold, COINS)
  rain.frustumCulled = false
  rain.count = 0
  scene.add(rain)
  const coins = Array.from({ length: COINS }, (_, i) => {
    const a = Math.random() * Math.PI * 2
    const out = 0.9 + Math.random() * 2.6
    return { t: i < 90 ? 0 : (i - 90) * 0.022, x: 0, y: 0, z: 0, vx: Math.cos(a) * out, vy: 5 + Math.random() * 5.5, vz: Math.sin(a) * out * 0.7 + 0.9, rx: Math.random() * 6, rz: Math.random() * 6, w: 4 + Math.random() * 10, s: 0.75 + Math.random() * 0.6 }
  })

  const tl = gsap.timeline()
  const shake = { k: 0 }
  let opened = 0
  // Rien ne bouge avant l'entrée : la puissance du téléphone va au film.
  let asleep = Infinity
  let last = performance.now()
  const frame = () => {
    const now = performance.now()
    if (now < asleep) return
    const dt = Math.min(0.034, (now - last) / 1000)
    last = now
    const s = now / 1000
    const k = shake.k * (0.55 + 0.45 * Math.sin(s * 7.3) * Math.sin(s * 3.1))
    chest.position.set(Math.sin(s * 71) * 0.075 * k, Math.abs(Math.sin(s * 47)) * 0.12 * k, 0)
    chest.rotation.z = Math.sin(s * 59) * 0.06 * k
    if (!opened) lid.rotation.x = -Math.abs(Math.sin(s * 53)) * 0.1 * k
    if (opened) {
      const age = (now - opened) / 1000
      let shown = 0
      for (const c of coins) {
        if (age < c.t || c.y < -9) continue
        c.vy -= 9.8 * dt
        c.x += c.vx * dt
        c.y += c.vy * dt
        c.z += c.vz * dt
        c.rx += c.w * dt
        o.position.set(c.x, c.y, c.z)
        o.rotation.set(c.rx, 0, c.rz + c.rx * 0.3)
        o.scale.setScalar(c.s)
        o.updateMatrix()
        rain.setMatrixAt(shown++, o.matrix)
      }
      rain.count = shown
      rain.instanceMatrix.needsUpdate = true
    }
    gl.render(scene, camera)
  }
  gl.render(scene, camera)
  gsap.ticker.add(frame)
  addEventListener('resize', fit)
  const glow = halo.material

  return {
    charge(ms, hidden) {
      asleep = hidden ? performance.now() + ms - 750 : 0
      const d = ms / 1000
      tl.fromTo(shake, { k: 0.05 }, { k: 1.25, duration: d, ease: 'power2.in' }, 0)
        .fromTo(lamp, { intensity: 0 }, { intensity: 14, duration: d, ease: 'power3.in' }, 0)
        .fromTo(glow, { opacity: 0 }, { opacity: 0.55, duration: d, ease: 'power2.in' }, 0)
    },
    open() {
      tl.clear()
      opened = performance.now()
      asleep = 0
      shake.k = 0
      bust.visible = true
      gsap.timeline()
        .to(lid.rotation, { x: -1.95, duration: 0.55, ease: 'back.out(2.2)' }, 0)
        .fromTo(chest.scale, { x: 1.16, y: 0.8, z: 1.16 }, { x: 1, y: 1, z: 1, duration: 0.9, ease: 'elastic.out(1, 0.4)' }, 0)
        .fromTo(lamp, { intensity: 60 }, { intensity: 16, duration: 1.2, ease: 'power2.out' }, 0)
        .fromTo(glow, { opacity: 1 }, { opacity: 0.6, duration: 1 }, 0)
        .fromTo(ring.scale, { x: 0.3, y: 0.3 }, { x: 5, y: 5, duration: 0.7, ease: 'power3.out' }, 0)
        .fromTo(ring.material, { opacity: 1 }, { opacity: 0, duration: 0.7 }, 0)
        .to(bust.position, { y: 0.78, duration: 0.85, ease: 'back.out(1.5)' }, 0.12)
        .to(bust.scale, { x: 1, y: 1, duration: 0.7, ease: 'power3.out' }, 0.12)
        .to(bust.position, { y: 0.84, duration: 1.1, ease: 'sine.inOut', yoyo: true, repeat: 3 }, 1)
    },
    stop() {
      gsap.ticker.remove(frame)
      removeEventListener('resize', fit)
      gsap.killTweensOf([shake, lamp, glow, lid.rotation, chest.scale, ring.scale, ring.material, bust.position, bust.scale])
      tl.kill()
      scene.traverse((x) => {
        if (x instanceof Mesh) x.geometry.dispose()
      })
      env.dispose()
      pmrem.dispose()
      gl.dispose()
      gl.forceContextLoss()
    },
  }
}

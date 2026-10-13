import * as THREE from "three"
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js"
import { OutputPass } from "three/addons/postprocessing/OutputPass.js"
import { RenderPass } from "three/addons/postprocessing/RenderPass.js"
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js"
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js"
import { loadCar, MAKERS, type Kind, type Made } from "./objects"

export type { Kind }

/*
 * The stage's holograms: real objects in his emerald light (a microphone for hearing,
 * a brain for thinking, books for his knowledge, the car itself) that build themselves
 * in while he talks about them, linked by lines of light into the pipeline he's
 * explaining.
 *
 * Lit like a hologram, not a lamp: only an object's nearest surface is drawn (an
 * invisible copy fills the depth buffer first), so its layers never pile up into a
 * white blob; a key light gives it form, a thin fresnel rim its edge, and only the
 * white-hot bits (a forming edge, sparks, shockwaves) are bright enough to bloom.
 *
 * It moves with him. Arriving, an object is projected up a beam of light, tears in
 * with a glitch, pops to size and sends a shockwave across the floor while the camera
 * leans in. Leaving, it tears apart and rises away; a new topic sweeps the camera
 * round. While you speak the floor ripples with your voice; while he thinks a scan
 * rolls across it and pulses run through the pipeline; while he speaks, the part he
 * named last is lit and the rest step back.
 */

export type HoloMode = "idle" | "listening" | "thinking" | "speaking"

const EMERALD = new THREE.Color("#2fd39a")
const ENTER = 1.8 // seconds to build in
const LEAVE = 0.8 // seconds to tear away
const FLOOR_Y = -1.35
const LINK_POINTS = 80

const VERT = /* glsl */ `
  uniform float uTime; uniform float uGlitch; uniform float uBurst;
  varying vec3 vN; varying vec3 vV; varying vec3 vW;
  float h1(float n) { return fract(sin(n) * 43758.5453); }
  void main() {
    vec4 w = modelMatrix * vec4(position, 1.0);
    // Now and then a line of it slips sideways for a frame.
    w.x += uGlitch * step(0.92, h1(floor(uTime * 14.0))) * sin(w.y * 40.0 + uTime * 60.0) * 0.012;
    // Arriving or leaving, it tears: slices thrown sideways.
    float slice = floor(w.y * 9.0) + floor(uTime * 30.0);
    w.x += uBurst * (h1(slice) - 0.5) * 0.6 * step(0.45, h1(slice + 7.0));
    vW = w.xyz;
    vec4 mv = viewMatrix * w;
    vN = normalize(normalMatrix * normal);
    vV = normalize(-mv.xyz);
    gl_Position = projectionMatrix * mv;
  }`

const FRAG = /* glsl */ `
  uniform float uTime; uniform float uReveal; uniform float uMode; uniform float uBottom; uniform float uTop;
  uniform float uOpacity; uniform float uGain; uniform float uBurst; uniform float uSeed; uniform vec3 uColor;
  varying vec3 vN; varying vec3 vV; varying vec3 vW;
  float hash(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
  float noise(vec3 p) {
    vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
               mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z);
  }
  void main() {
    // How far up the object this point is, or (materialising) how late its patch of noise appears.
    float h = clamp((vW.y - uBottom) / max(0.001, uTop - uBottom), 0.0, 1.0);
    float k = uMode < 0.5 ? h : noise(vW * 3.5) * 0.85 + h * 0.15;
    float r = uReveal * 1.1;
    if (k > r) discard;
    float edge = 1.0 - smoothstep(0.0, 0.06, r - k);
    vec3 n = normalize(vN) * (gl_FrontFacing ? 1.0 : -1.0);
    float lit = 0.12 + 0.28 * max(dot(n, normalize(vec3(-0.4, 0.8, 0.6))), 0.0);
    float fres = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 2.2);
    float stripes = pow(fract(vW.y * 18.0 - uTime * 0.7), 3.0);
    // A slow scan passing up it every few seconds.
    float sweep = smoothstep(0.04, 0.0, abs(h - fract(uTime * 0.22 + uSeed))) * 0.45;
    float flicker = 0.92 + 0.08 * sin(uTime * 23.0) * sin(uTime * 7.0);
    float a = (lit + fres * 0.45 + stripes * 0.06 + sweep) * flicker * uGain;
    vec3 c = uColor * a + vec3(1.0) * (edge * 1.4 * step(uReveal, 0.999) + uBurst * fres * 0.6);
    gl_FragColor = vec4(c * uOpacity, 1.0);
  }`

// The floor: a grid that fades into the dark, ripples with your voice, carries a rolling
// scan while he thinks, and the shockwaves of objects arriving.
const FLOOR_VERT = /* glsl */ `
  varying vec3 vW;
  void main() {
    vec4 w = modelMatrix * vec4(position, 1.0);
    vW = w.xyz;
    gl_Position = projectionMatrix * viewMatrix * w;
  }`
const FLOOR_FRAG = /* glsl */ `
  uniform float uTime; uniform float uLevel; uniform float uScan; uniform float uThink; uniform vec3 uColor;
  uniform vec4 uWaves[4];
  varying vec3 vW;
  float line(float v) { float d = abs(fract(v - 0.5) - 0.5) / fwidth(v); return 1.0 - min(d, 1.0); }
  void main() {
    vec2 p = vW.xz * 2.0;
    float g = max(line(p.x), line(p.y));
    float dist = length(vW.xz);
    float c = g * 0.05;
    c += uLevel * g * 0.4 * (0.5 + 0.5 * sin(dist * 5.0 - uTime * 7.0)) * exp(-dist * 0.25);
    float scanZ = mod(uTime * uScan, 24.0) - 16.0;
    c += smoothstep(0.35, 0.0, abs(vW.z - scanZ)) * (0.03 + g * 0.35) * (0.35 + uThink);
    for (int i = 0; i < 4; i++) {
      vec4 w = uWaves[i];
      float age = uTime - w.z;
      if (age < 0.0 || age > 1.6) continue;
      float ring = smoothstep(0.25, 0.0, abs(length(vW.xz - w.xy) - age * 4.5));
      c += ring * (1.0 - age / 1.6) * w.w * (0.2 + g * 0.9);
    }
    gl_FragColor = vec4(uColor * c * exp(-dist * 0.13), 1.0);
  }`

// The beam an object is projected up as it arrives.
const BEAM_VERT = /* glsl */ `
  varying float vY; varying vec3 vN; varying vec3 vV;
  void main() {
    vY = uv.y;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vN = normalize(normalMatrix * normal);
    vV = normalize(-mv.xyz);
    gl_Position = projectionMatrix * mv;
  }`
const BEAM_FRAG = /* glsl */ `
  uniform float uOpacity; uniform vec3 uColor;
  varying float vY; varying vec3 vN; varying vec3 vV;
  void main() {
    float core = pow(abs(dot(normalize(vN), normalize(vV))), 1.5);
    gl_FragColor = vec4(mix(uColor, vec3(1.0), core * 0.6) * (1.0 - vY) * core * uOpacity, 1.0);
  }`

export interface Show {
  kind: Kind
  label: string
  sub?: string
  position: [number, number, number]
  scale?: number
  /** For the car: its shape file. */
  url?: string
}

interface Live {
  show: Show
  group: THREE.Group
  mesh: THREE.Mesh
  mask: THREE.Mesh
  edges: THREE.LineSegments
  edgeCount: number
  uniforms: Record<string, THREE.IUniform>
  edgeMat: THREE.LineBasicMaterial
  waves: THREE.Mesh[]
  beam: THREE.Mesh
  label: HTMLElement
  born: number
  dying: number | null
  spin: boolean
  seed: number
  gain: number
}

interface Link {
  a: Live
  b: Live
  curve: THREE.QuadraticBezierCurve3
  line: THREE.Line
  sparks: THREE.Mesh[]
  born: number
  dying: number | null
}

const easeOutBack = (x: number) => 1 + 2.4 * Math.pow(x - 1, 3) + 1.4 * Math.pow(x - 1, 2)

export class StageHolo {
  private renderer: THREE.WebGLRenderer
  private scene = new THREE.Scene()
  private camera = new THREE.PerspectiveCamera(38, 1, 0.1, 100)
  private composer: EffectComposer
  private clock = new THREE.Clock()
  private time = { value: 0 }
  private last = 0
  private live: Live[] = []
  private links: Link[] = []
  private frame = 0
  private cars = new Map<string, Promise<THREE.BufferGeometry | null>>()
  // Drawn first, invisibly: it fills the depth buffer so a hologram only shows its nearest
  // surface. Pushed back a touch, so the hologram's own surface is never hidden by it.
  private depthOnly = new THREE.MeshBasicMaterial({
    colorWrite: false,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: 1,
    polygonOffsetUnits: 2,
  })
  private floor: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>
  private waves = Array.from({ length: 4 }, () => new THREE.Vector4(0, 0, -99, 0))
  private nextWave = 0
  private width = 1
  private height = 1
  private baseZ = 8
  private reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches
  // The camera's moves: leaning towards what's new, a kick in on arrival, a sweep on a new topic.
  private focusX = 0
  private lookX = 0
  private kick = 0
  private sweep = 0
  private shake = 0
  private think = 0

  /** What he's doing; the whole stage reacts. */
  mode: HoloMode = "idle"
  /** How loud he is (speaking) or you are (listening), 0–1, read every frame. */
  level: () => number = () => 0

  constructor(
    canvas: HTMLCanvasElement,
    private labels: HTMLElement
  ) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true })
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
    this.renderer.setClearColor(0x000000, 0)
    this.camera.position.set(0, 0.6, 8)
    this.composer = new EffectComposer(this.renderer)
    this.composer.addPass(new RenderPass(this.scene, this.camera))
    this.composer.addPass(new UnrealBloomPass(new THREE.Vector2(1, 1), 0.7, 0.3, 0.55))
    this.composer.addPass(new OutputPass())

    this.floor = new THREE.Mesh(
      new THREE.PlaneGeometry(40, 40).rotateX(-Math.PI / 2),
      new THREE.ShaderMaterial({
        vertexShader: FLOOR_VERT,
        fragmentShader: FLOOR_FRAG,
        uniforms: {
          uTime: this.time,
          uLevel: { value: 0 },
          uScan: { value: 2.5 },
          uThink: { value: 0 },
          uColor: { value: EMERALD },
          uWaves: { value: this.waves },
        },
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      })
    )
    this.floor.position.y = FLOOR_Y
    this.floor.renderOrder = -2
    this.scene.add(this.floor)

    this.frame = requestAnimationFrame(this.tick)
  }

  /** Whether this object (by label) is on stage now. */
  has(label: string) {
    return this.live.some((o) => o.dying === null && o.show.label === label)
  }

  /** Builds an object in; linked from another on stage (by label), if given. */
  async show(show: Show, from?: string) {
    if (this.has(show.label)) return
    let made: Made
    if (show.kind === "car") {
      if (!show.url) return
      if (!this.cars.has(show.url)) this.cars.set(show.url, loadCar(show.url))
      const geometry = await this.cars.get(show.url)!
      if (!geometry || this.has(show.label)) return
      made = { geos: [geometry] }
    } else made = MAKERS[show.kind]()

    const uniforms: Record<string, THREE.IUniform> = {
      uTime: this.time,
      uReveal: { value: 0 },
      uMode: { value: Math.random() < 0.5 ? 0 : 1 }, // rising scan, or materialising
      uBottom: { value: -1 },
      uTop: { value: 1 },
      uOpacity: { value: 1 },
      uGain: { value: 1 },
      uBurst: { value: 0 },
      uSeed: { value: Math.random() },
      // A generated car is dense: it glows a little less.
      uColor: { value: EMERALD.clone().multiplyScalar(show.kind === "car" ? 0.7 : 1) },
      uGlitch: { value: this.reduced || show.kind === "car" ? 0 : 1 },
    }
    const solid =
      made.geos.length > 1 ? mergeGeometries(made.geos.map((g) => (g.index ? g.toNonIndexed() : g)), false) : made.geos[0]
    const group = new THREE.Group()
    const mesh = new THREE.Mesh(solid, this.material(uniforms))
    const mask = new THREE.Mesh(solid, this.depthOnly)
    mask.renderOrder = -1
    mesh.renderOrder = 1
    group.add(mask, mesh)
    // Its outline, traced in like a pen stroke as it appears.
    const edgeMat = new THREE.LineBasicMaterial({
      color: EMERALD,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      depthFunc: THREE.LessEqualDepth,
    })
    const edges = new THREE.LineSegments(new THREE.EdgesGeometry(solid, show.kind === "car" ? 20 : 25), edgeMat)
    group.add(edges)
    for (const l of made.lines ?? []) group.add(new THREE.LineSegments(l, edgeMat))
    const waves = (made.waves ?? []).map((g) => {
      const w = new THREE.Mesh(g, this.material({ ...uniforms, uReveal: { value: 1 }, uOpacity: { value: 0 }, uBurst: { value: 0 } }))
      group.add(w)
      return w
    })
    const base = show.scale ?? 1
    group.scale.setScalar(base * 0.6)
    group.position.set(...show.position)
    group.rotation.y = (Math.random() - 0.5) * 0.6
    this.scene.add(group)

    // The beam it's projected up, from the floor.
    const beam = new THREE.Mesh(
      new THREE.CylinderGeometry(0.55 * base, 0.75 * base, 5, 40, 1, true).translate(0, 2.5, 0),
      new THREE.ShaderMaterial({
        vertexShader: BEAM_VERT,
        fragmentShader: BEAM_FRAG,
        uniforms: { uOpacity: { value: 0 }, uColor: { value: EMERALD } },
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
      })
    )
    beam.position.set(show.position[0], FLOOR_Y, show.position[2])
    this.scene.add(beam)

    const label = document.createElement("div")
    label.className =
      "absolute -translate-x-1/2 whitespace-nowrap text-center font-heading text-xs uppercase tracking-[0.14em] text-brand opacity-0 transition-[opacity,letter-spacing] duration-700"
    label.textContent = show.label
    if (show.sub) {
      const sub = document.createElement("small")
      sub.className = "mt-1 block text-[11px] tracking-[0.1em] text-muted-foreground"
      sub.textContent = show.sub
      label.appendChild(sub)
    }
    this.labels.appendChild(label)

    edges.geometry.setDrawRange(0, 0)
    const now = this.clock.elapsedTime
    const item: Live = {
      show,
      group,
      mesh,
      mask,
      edges,
      edgeCount: edges.geometry.attributes.position?.count ?? 0,
      uniforms,
      edgeMat,
      waves,
      beam,
      label,
      born: now,
      dying: null,
      spin: Boolean(made.spin),
      seed: Math.random() * 10,
      gain: 1,
    }
    // Linked from the part before it, or (if he skipped that one) from the last one shown.
    const others = this.live.filter((o) => o.dying === null)
    const source = from ? (others.find((o) => o.show.label === from) ?? others.at(-1)) : undefined
    this.live.push(item)
    if (source) this.link(source, item)

    // The arrival: a shockwave from where it lands, and the camera leans in towards it.
    this.waves[this.nextWave].set(show.position[0], show.position[2], now, 1)
    this.nextWave = (this.nextWave + 1) % this.waves.length
    this.focusX = show.position[0] * 0.3
    if (!this.reduced) {
      this.kick = 0.7
      this.shake = 1
    }
  }

  private material(uniforms: Record<string, THREE.IUniform>) {
    return new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms,
      transparent: true,
      depthWrite: false,
      depthFunc: THREE.LessEqualDepth,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    })
  }

  private link(a: Live, b: Live) {
    const curve = new THREE.QuadraticBezierCurve3(new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3())
    const geometry = new THREE.BufferGeometry().setFromPoints(Array.from({ length: LINK_POINTS }, () => new THREE.Vector3()))
    const line = new THREE.Line(
      geometry,
      new THREE.LineBasicMaterial({ color: EMERALD, transparent: true, opacity: 0.7, blending: THREE.AdditiveBlending, depthWrite: false })
    )
    // Two pulses of data along it.
    const sparks = [0, 1].map(() => {
      const s = new THREE.Mesh(new THREE.SphereGeometry(0.04, 12, 8), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true }))
      s.visible = false
      return s
    })
    this.scene.add(line, ...sparks)
    this.links.push({ a, b, curve, line, sparks, born: this.clock.elapsedTime, dying: null })
  }

  /** Everything on stage tears away; for a new topic, the camera sweeps round too. */
  clear(newTopic = false) {
    const now = this.clock.elapsedTime
    const leaving = this.live.filter((o) => o.dying === null)
    for (const o of leaving) o.dying = now
    for (const l of this.links) l.dying ??= now
    if (newTopic && leaving.length && !this.reduced) this.sweep = Math.random() < 0.5 ? -2.4 : 2.4
    this.focusX = 0
  }

  resize(width: number, height: number) {
    this.width = width
    this.height = height
    this.renderer.setSize(width, height, false)
    this.composer.setSize(width, height)
    this.camera.aspect = width / height
    // Keep a row of five objects in view on a tall screen as on a wide projector.
    this.baseZ = Math.max(8, 4.4 / (Math.tan((19 * Math.PI) / 180) * this.camera.aspect))
    this.camera.updateProjectionMatrix()
  }

  private tick = () => {
    this.frame = requestAnimationFrame(this.tick)
    const t = this.clock.getElapsedTime()
    const dt = Math.min(0.05, t - this.last)
    this.last = t
    this.time.value = t
    const mode = this.mode
    const level = this.level()

    // The camera.
    const ease = (rate: number) => Math.exp(-dt * rate)
    this.kick *= ease(2)
    this.sweep *= ease(1.4)
    this.shake *= ease(7)
    this.lookX += (this.focusX - this.lookX) * (1 - ease(1.5))
    const drift = this.reduced ? 0 : Math.sin(t * 0.08) * 0.6
    const jolt = this.shake * 0.05
    this.camera.position.set(
      drift + this.lookX + this.sweep + Math.sin(t * 71) * jolt,
      0.6 + Math.abs(this.sweep) * 0.18 + Math.sin(t * 53) * jolt,
      this.baseZ - this.kick + Math.abs(this.sweep) * 0.5
    )
    this.camera.lookAt(this.lookX * 0.6, -0.55, 0)

    // The floor.
    this.think += ((mode === "thinking" ? 1 : 0) - this.think) * (1 - ease(3))
    const fu = this.floor.material.uniforms
    const ripple = mode === "listening" ? level : mode === "speaking" ? level * 0.45 : 0
    fu.uLevel.value += (ripple - fu.uLevel.value) * (1 - ease(8))
    fu.uScan.value = 2.5 + this.think * 7
    fu.uThink.value = this.think

    // Who's lit: while he speaks, the part he named last; while he thinks, pulses running through.
    const current = this.live.filter((o) => o.dying === null).at(-1)
    const box = new THREE.Box3()
    const at = new THREE.Vector3()
    for (let i = this.live.length - 1; i >= 0; i--) {
      const o = this.live[i]
      const age = t - o.born
      const p = Math.min(1, age / ENTER)
      const base = o.show.scale ?? 1
      let fade = 1
      let burst = this.reduced ? 0 : Math.max(0, 1 - age / 0.5) * 0.8
      let scale = base * (0.6 + 0.4 * easeOutBack(Math.min(1, age / 0.7)))
      let rise = 0
      let reveal = THREE.MathUtils.smootherstep(p, 0, 1)
      if (o.dying !== null) {
        const k = (t - o.dying) / LEAVE
        if (k >= 1) {
          this.remove(o)
          this.live.splice(i, 1)
          continue
        }
        fade = 1 - k
        burst = this.reduced ? 0 : 1 - k * 0.5
        scale = base * (1 + 0.3 * k * k)
        rise = k * k * 1.4
        reveal = Math.min(reveal, 1 - k)
      }
      const target =
        mode === "speaking"
          ? o === current ? 1.2 : 0.55
          : mode === "thinking"
            ? 0.75 + 0.5 * Math.max(0, Math.sin(t * 5 - o.show.position[0] * 1.2))
            : mode === "listening" ? 0.65 : 0.95
      o.gain += (target - o.gain) * (1 - ease(4))
      o.uniforms.uGain.value = o.gain
      o.uniforms.uReveal.value = reveal
      o.uniforms.uBurst.value = burst
      o.uniforms.uOpacity.value = fade
      o.edges.geometry.setDrawRange(0, Math.floor((o.edgeCount * Math.min(1, p * 1.6)) / 2) * 2)
      o.group.scale.setScalar(scale)
      o.group.position.y = o.show.position[1] + Math.sin(t * 0.9 + o.seed) * 0.06 + rise
      if (!this.reduced) o.group.rotation.y += (o.spin ? 0.006 : 0.0025) + (o.show.kind === "car" ? 0.002 : 0)
      if (o.spin && !this.reduced) o.mesh.rotation.z = o.mask.rotation.z = o.edges.rotation.z = t * 0.4
      box.setFromObject(o.mesh)
      o.uniforms.uBottom.value = box.min.y
      o.uniforms.uTop.value = box.max.y
      o.mask.visible = p > 0.85 && o.dying === null // solid once formed, not while it tears away
      o.edgeMat.opacity = (o.show.kind === "car" ? 0.35 : 0.7) * fade * Math.min(1.2, o.gain)
      // The beam flares as it arrives, then goes.
      ;(o.beam.material as THREE.ShaderMaterial).uniforms.uOpacity.value = age < 1.2 ? Math.sin((age / 1.2) * Math.PI) * 0.55 * fade : 0
      o.beam.scale.set(1 - Math.min(1, age / 1.2) * 0.6, 1, 1 - Math.min(1, age / 1.2) * 0.6)
      o.waves.forEach((w, k) => {
        const phase = (t * (mode === "speaking" ? 1.2 : 0.6) + k / 3) % 1
        ;(w.material as THREE.ShaderMaterial).uniforms.uOpacity.value = (mode === "speaking" ? 0.6 + level : 0.25) * (1 - phase) * fade
        w.scale.setScalar(0.8 + phase * 0.5)
      })
      // Its label, just under it, spreading out as it arrives.
      at.set(o.group.position.x, box.min.y, o.group.position.z).project(this.camera)
      o.label.style.left = `${(at.x * 0.5 + 0.5) * this.width}px`
      o.label.style.top = `${(-at.y * 0.5 + 0.5) * this.height + 14}px`
      o.label.style.opacity = String(p > 0.6 ? fade * Math.min(1, 0.45 + o.gain * 0.5) : 0)
      o.label.style.letterSpacing = p > 0.6 && o.dying === null ? "0.14em" : "0.5em"
    }

    const speed = mode === "thinking" ? 1.6 : mode === "speaking" ? 0.7 : 0.35
    for (let i = this.links.length - 1; i >= 0; i--) {
      const l = this.links[i]
      const a = l.a.group.position
      const b = l.b.group.position
      l.curve.v0.copy(a)
      l.curve.v2.copy(b)
      l.curve.v1.copy(a).add(b).multiplyScalar(0.5).add(new THREE.Vector3(0, 0.9, 0.4))
      l.line.geometry.setFromPoints(l.curve.getPoints(LINK_POINTS - 1))
      const p = Math.min(1, (t - l.born) / 0.9)
      l.line.geometry.setDrawRange(0, Math.floor(LINK_POINTS * p))
      let fade = 1
      if (l.dying !== null) {
        fade = 1 - (t - l.dying) / LEAVE
        if (fade <= 0) {
          this.scene.remove(l.line, ...l.sparks)
          l.line.geometry.dispose()
          ;(l.line.material as THREE.Material).dispose()
          for (const s of l.sparks) {
            s.geometry.dispose()
            ;(s.material as THREE.Material).dispose()
          }
          this.links.splice(i, 1)
          continue
        }
      }
      ;(l.line.material as THREE.LineBasicMaterial).opacity = (0.45 + 0.35 * this.think) * fade
      l.sparks.forEach((s, k) => {
        s.position.copy(l.curve.getPoint((t * speed + k * 0.5) % 1))
        s.visible = p >= 1 && fade > 0.2
        ;(s.material as THREE.MeshBasicMaterial).opacity = fade
      })
    }

    this.composer.render()
  }

  private remove(o: Live) {
    this.scene.remove(o.group, o.beam)
    o.label.remove()
    o.beam.geometry.dispose()
    ;(o.beam.material as THREE.Material).dispose()
    // A car's shape is kept for the next time he shows it.
    const kept = o.show.kind === "car" ? o.mask.geometry : null
    o.group.traverse((c) => {
      const m = c as THREE.Mesh
      if (m.geometry && m.geometry !== kept) m.geometry.dispose()
      if (m.material && m.material !== this.depthOnly) (m.material as THREE.Material).dispose()
    })
  }

  dispose() {
    cancelAnimationFrame(this.frame)
    for (const o of this.live) this.remove(o)
    this.live = []
    this.floor.geometry.dispose()
    this.floor.material.dispose()
    this.depthOnly.dispose()
    this.composer.dispose()
    this.renderer.dispose()
  }
}

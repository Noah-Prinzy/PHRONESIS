import * as THREE from "three"
import { OrbitControls } from "three/addons/controls/OrbitControls.js"
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js"
import { OutputPass } from "three/addons/postprocessing/OutputPass.js"
import { RenderPass } from "three/addons/postprocessing/RenderPass.js"
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js"
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js"
import type { HoloFocus, HoloStep } from "@phronesis/shared"
import { HologramSound } from "./sfx"

/*
 * His hologram of your car: glass surfaces lit at the edges, scanlines, a
 * soft bloom, in his emerald. He walks through it one step per sentence:
 * where to look, what to label, what should move.
 *
 * The car is their car's own shape when one has been made (from a photo of its
 * generation, see scripts/car-shapes), drawn the same way; until then a
 * stand-in saloon. Close-ups and kits are placed from the car's measurements. Inside it sit the system kits he
 * can open up: the front brake (disc, caliper, pads) and the engine (four
 * pistons). Everything else is shown by lighting up where it is.
 */

const EMERALD = new THREE.Color("#2fd39a")
const WHITE = new THREE.Color("#dffcf1")
const TONES = { info: "#2fd39a", warn: "#ffb547", danger: "#ff5a52" } as const

// ---- the glass hologram shader ----
const vert = /* glsl */ `
  varying vec3 vWorld; varying vec3 vNormal;
  void main() {
    vec4 w = modelMatrix * vec4(position, 1.0);
    vWorld = w.xyz;
    vNormal = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * w;
  }`
const lineVert = /* glsl */ `
  varying vec3 vWorld;
  void main() {
    vec4 w = modelMatrix * vec4(position, 1.0);
    vWorld = w.xyz;
    gl_Position = projectionMatrix * viewMatrix * w;
  }`
const common = /* glsl */ `
  uniform float uTime; uniform float uReveal; uniform vec4 uCut; uniform vec4 uCutBall; uniform float uCutOn;
  uniform vec3 uColor; uniform float uOpacity; uniform float uPulse;
  varying vec3 vWorld;
  float cutAndReveal() {
    if (vWorld.y > uReveal) discard;
    if (uCutOn > 0.5 && dot(vWorld, uCut.xyz) > uCut.w && length(vWorld.xy - uCutBall.xy) < uCutBall.w) discard;
    return smoothstep(0.08, 0.0, abs(vWorld.y - uReveal)) * step(uReveal, 2.5);
  }
  float pulse() { return 1.0 + uPulse * (0.55 + 0.45 * sin(uTime * 6.0)); }`
const meshFrag = /* glsl */ `
  ${common}
  varying vec3 vNormal;
  void main() {
    float band = cutAndReveal();
    vec3 view = normalize(cameraPosition - vWorld);
    float fres = pow(1.0 - abs(dot(normalize(vNormal), view)), 2.2);
    float scan = 0.5 + 0.5 * sin(vWorld.y * 70.0 - uTime * 3.0);
    float flicker = 0.93 + 0.07 * sin(uTime * 21.0 + vWorld.x * 2.0);
    float a = (0.01 + fres * fres * 0.6 + scan * 0.18 * fres) * uOpacity * flicker * pulse();
    gl_FragColor = vec4(uColor * (0.35 + fres * 0.8) + band, a + band * uOpacity);
  }`
const lineFrag = /* glsl */ `
  ${common}
  void main() {
    float band = cutAndReveal();
    float flicker = 0.9 + 0.1 * sin(uTime * 17.0 + vWorld.z * 3.0);
    gl_FragColor = vec4(uColor + band, (uOpacity * flicker + band) * pulse());
  }`

type Uniforms = Record<string, THREE.IUniform>

// ---- the stand-in saloon, Premio-sized, from its side profile ----
const W = 1.7
const WHEEL_R = 0.31
const AXLE = 1.36
const TRACK = 0.74
const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z)

function bodyGeometry() {
  const s = new THREE.Shape()
  s.moveTo(-2.24, 0.3)
  s.lineTo(-AXLE - 0.42, 0.3)
  s.absarc(-AXLE, 0.3, 0.42, Math.PI, 0, true)
  s.lineTo(AXLE - 0.42, 0.3)
  s.absarc(AXLE, 0.3, 0.42, Math.PI, 0, true)
  s.lineTo(2.2, 0.3)
  s.quadraticCurveTo(2.32, 0.34, 2.31, 0.52)
  s.quadraticCurveTo(2.3, 0.7, 2.1, 0.74)
  s.lineTo(1.05, 0.86)
  s.lineTo(-1.45, 0.88)
  s.quadraticCurveTo(-2.2, 0.9, -2.26, 0.78)
  s.quadraticCurveTo(-2.33, 0.5, -2.24, 0.3)
  const g = new THREE.ExtrudeGeometry(s, {
    depth: W - 0.16,
    bevelEnabled: true,
    bevelThickness: 0.08,
    bevelSize: 0.07,
    bevelSegments: 4,
    curveSegments: 20,
  })
  g.translate(0, 0, -(W - 0.16) / 2)
  return g
}

function cabinGeometry() {
  const s = new THREE.Shape()
  s.moveTo(1.1, 0.84)
  s.quadraticCurveTo(0.5, 1.2, 0.18, 1.39)
  s.lineTo(-0.82, 1.41)
  s.quadraticCurveTo(-1.2, 1.25, -1.55, 0.86)
  s.closePath()
  const g = new THREE.ExtrudeGeometry(s, {
    depth: W - 0.42,
    bevelEnabled: true,
    bevelThickness: 0.06,
    bevelSize: 0.05,
    bevelSegments: 3,
    curveSegments: 16,
  })
  g.translate(0, 0, -(W - 0.42) / 2)
  return g
}

// Where each focus looks from, what it looks at, where its label points, and which kit opens.
interface Shot {
  cam: THREE.Vector3
  target: THREE.Vector3
  anchor: THREE.Vector3
  kit?: "brake" | "engine"
  /** which wheel to cut open, if any */
  wheel?: [number, number]
}
/** A car's measurements, in metres: what close-ups and kits are placed by. */
interface Dims {
  /** x of the front and rear axles (front towards +x) */
  axleF: number
  axleR: number
  /** half the track: the wheels' centres are at z = ±track */
  track: number
  wheelR: number
  length: number
  height: number
}
// The shape drawn when their car has none of its own and none of its kind: the Premio, the
// commonest car here. The old drawn stand-in car is never shown; its measurements are kept as
// the scale everything else is placed against.
const DEFAULT_SHAPE: CarShape = {
  url: "/cars/toyota-premio-second-generation-t260.glb",
  wheels: { axleFront: 1.377, axleRear: -1.314, halfTrack: 0.648 },
  front: 1,
  lengthM: 4.565,
}
const STAND_IN: Dims = { axleF: AXLE, axleR: -AXLE, track: TRACK, wheelR: WHEEL_R, length: 4.57, height: 1.41 }

/** Where each close-up looks from and at, scaled to the car (tuned on the stand-in saloon). */
function shotsFor(d: Dims): Record<HoloFocus, Shot> {
  const sx = d.length / STAND_IN.length
  const sy = d.height / STAND_IN.height
  const { axleF: f, axleR: r, track: t, wheelR: w } = d
  const nose = d.length / 2
  const whole: Shot = { cam: v(6.2 * sx, 2.6 * sy, 6.4 * sx), target: v(0, 0.6 * sy, 0), anchor: v(0, 1.5 * sy, 0) }
  return {
    whole,
    engine: { cam: v(f + 2.0 * sx, 1.9 * sy, 2.4 * sx), target: v(f + 0.19, 0.66 * sy, 0), anchor: v(f + 0.26, 0.92 * sy, 0), kit: "engine" },
    cooling: { cam: v(nose + 1.9 * sx, 1.4 * sy, 1.8 * sx), target: v(nose - 0.3, 0.55 * sy, 0), anchor: v(nose - 0.15, 0.56 * sy, 0) },
    gearbox: { cam: v(f + 1.2 * sx, 1.2 * sy, 3.0 * sx), target: v(f - 0.36, 0.45 * sy, 0), anchor: v(f - 0.36, 0.45 * sy, 0) },
    front_brakes: {
      cam: v(f + 0.55, w + 0.35, t + 1.35),
      target: v(f - 0.05, w + 0.1, t - 0.1),
      anchor: v(f - 0.1, w + 0.13, t - 0.07),
      kit: "brake",
      wheel: [f, t],
    },
    rear_brakes: {
      cam: v(r - 0.55, w + 0.35, t + 1.35),
      target: v(r + 0.05, w + 0.1, t - 0.1),
      anchor: v(r - 0.1, w + 0.13, t - 0.07),
      kit: "brake",
      wheel: [r, t],
    },
    front_suspension: { cam: v(f + 1.6 * sx, 1.1 * sy, 2.8 * sx), target: v(f, 0.55 * sy, t - 0.15), anchor: v(f, 0.62 * sy, t - 0.15) },
    rear_suspension: { cam: v(r - 1.6 * sx, 1.1 * sy, 2.8 * sx), target: v(r, 0.55 * sy, t - 0.15), anchor: v(r, 0.62 * sy, t - 0.15) },
    steering: { cam: v(f + 1.6 * sx, 1.4 * sy, 2.6 * sx), target: v(f - 0.26, 0.5 * sy, 0), anchor: v(f - 0.26, 0.5 * sy, 0) },
    exhaust: { cam: v(-nose - 1.9 * sx, 0.9 * sy, 2.6 * sx), target: v(-nose + 0.68, 0.3, 0.2), anchor: v(-nose + 0.18, 0.22, 0.45) },
    battery_electrical: { cam: v(f + 2.2 * sx, 2.0 * sy, 1.6 * sx), target: v(f + 0.44, 0.7 * sy, -0.4), anchor: v(f + 0.54, 0.8 * sy, -0.45) },
    fuel_system: { cam: v(r - 1.8 * sx, 1.2 * sy, 3.0 * sx), target: v(r + 0.16, 0.35, 0), anchor: v(r + 0.16, 0.35, 0) },
    tyres: { cam: v(f + 1.6 * sx, 0.9 * sy, 3.0 * sx), target: v(f, w, t), anchor: v(f, w + 0.25, t + 0.1) },
    body: { cam: v(4.0 * sx, 1.6 * sy, 4.8 * sx), target: v(0, 0.7 * sy, 0), anchor: v(0, 1.0 * sy, t + 0.11) },
    interior: { cam: v(1.6 * sx, 2.6 * sy, 3.2 * sx), target: v(-0.2, 0.8 * sy, 0), anchor: v(-0.2, 0.95 * sy, 0) },
  }
}

/** A car's shape as the backend describes it (see /me/shape). */
export interface CarShape {
  url: string
  wheels: { axleFront: number; axleRear: number; halfTrack: number } | null
  front: number
  lengthM: number
}

interface Part {
  role: string
  holder: THREE.Group
  mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>
  line: THREE.LineSegments<THREE.BufferGeometry, THREE.ShaderMaterial>
  spins: boolean
}

interface Tween {
  obj: Record<string, number>
  key: string
  from: number
  to: number
  t0: number
  ms: number
}

/** The overlay elements the scene draws its label and speed gauge into. */
export interface Overlay {
  label: HTMLElement
  leader: SVGLineElement
  dot: SVGCircleElement
  gauge: HTMLElement
  gaugeNumber: SVGTextElement
  gaugeArc: SVGPathElement
}

export class HologramScene {
  private renderer: THREE.WebGLRenderer
  private composer: EffectComposer
  private bloom: UnrealBloomPass
  private scene = new THREE.Scene()
  private camera = new THREE.PerspectiveCamera(34, 1, 0.05, 100)
  private controls: OrbitControls
  private car = new THREE.Group()
  private parts: Part[] = []
  private shared: Uniforms = {
    uTime: { value: 0 },
    uReveal: { value: 3 },
    uCut: { value: new THREE.Vector4(0, 0, 1, 99) },
    uCutBall: { value: new THREE.Vector4(0, 0, 0, 99) },
  }
  private tweens: Tween[] = []
  private motion = { kmh: 0, discSpin: 0, pistons: 0, squeeze: 0 }
  private distance = 0
  private brakeKit = new THREE.Group()
  private pads: Part[] = []
  private pistons: Part[] = []
  private glow: Part
  private road: THREE.LineSegments<THREE.BufferGeometry, THREE.LineBasicMaterial>
  private streaks: THREE.LineSegments<THREE.BufferGeometry, THREE.LineBasicMaterial>
  private ring: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>
  private grid: THREE.PolarGridHelper
  private frame = 0
  private last = performance.now()
  private clock = new THREE.Clock()
  private anchor: THREE.Vector3 | null = null
  private revealed = false
  // A new step cancels a pending clear-up from the last time he finished.
  private generation = 0
  private current = -1
  private steps: HoloStep[] = []
  private reduced = matchMedia("(prefers-reduced-motion: reduce)").matches
  private dims: Dims = STAND_IN
  private shots = shotsFor(STAND_IN)
  // Their car's own shape, once loaded; while it's there the stand-in is hidden.
  private shape = new THREE.Group()
  private shapeUrl: string | null = null
  private pistonY = 0.7
  readonly sound = new HologramSound()

  constructor(
    private canvas: HTMLCanvasElement,
    private overlay: Overlay
  ) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true })
    // Cheap phones: fewer pixels, the glow can be switched off.
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5))
    this.camera.position.copy(this.shots.whole.cam)
    this.controls = new OrbitControls(this.camera, canvas)
    this.controls.enableDamping = true
    this.controls.enablePan = false
    this.controls.target.copy(this.shots.whole.target)
    this.controls.minDistance = 1.2
    this.controls.maxDistance = 14
    this.controls.maxPolarAngle = Math.PI * 0.49
    this.composer = new EffectComposer(this.renderer)
    this.composer.addPass(new RenderPass(this.scene, this.camera))
    this.bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.3, 0.3, 0.3)
    this.composer.addPass(this.bloom)
    this.composer.addPass(new OutputPass())

    this.scene.add(this.car)
    this.car.add(this.shape)
    this.buildCar()
    this.glow = this.part(new THREE.SphereGeometry(0.16, 24, 16), v(0, 0, 0), null, EMERALD, "glow", { opacity: 0, edges: 0 })

    this.ring = new THREE.Mesh(
      new THREE.RingGeometry(2.9, 2.93, 96),
      new THREE.MeshBasicMaterial({ color: EMERALD, transparent: true, opacity: 0.3, side: THREE.DoubleSide, blending: THREE.AdditiveBlending })
    )
    this.ring.rotation.x = -Math.PI / 2
    this.grid = new THREE.PolarGridHelper(2.9, 12, 6, 64, EMERALD, EMERALD)
    const gridMaterial = this.grid.material as THREE.LineBasicMaterial
    gridMaterial.transparent = true
    gridMaterial.opacity = 0.08
    gridMaterial.blending = THREE.AdditiveBlending
    this.road = this.buildRoad()
    this.streaks = this.buildStreaks()
    this.scene.add(this.ring, this.grid, this.road, this.streaks)

    this.loop = this.loop.bind(this)
    this.frame = requestAnimationFrame(this.loop)
  }

  // ---- building ----
  private material(color: THREE.Color, opacity: number, lines = false) {
    return new THREE.ShaderMaterial({
      vertexShader: lines ? lineVert : vert,
      fragmentShader: lines ? lineFrag : meshFrag,
      uniforms: {
        ...this.shared,
        uCutOn: { value: 0 },
        uColor: { value: color.clone() },
        uOpacity: { value: opacity },
        uPulse: { value: 0 },
      },
      transparent: true,
      depthWrite: false,
      side: lines ? THREE.FrontSide : THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    })
  }

  private part(
    geometry: THREE.BufferGeometry,
    position: THREE.Vector3,
    rotation: THREE.Euler | null,
    color: THREE.Color,
    role: string,
    { opacity = 0.55, edges = 0.3, spins = false, parent = this.car as THREE.Object3D, edgeAngle = 28 } = {}
  ): Part {
    const holder = new THREE.Group()
    holder.position.copy(position)
    const mesh = new THREE.Mesh(geometry, this.material(color, opacity))
    const line = new THREE.LineSegments(new THREE.EdgesGeometry(geometry, edgeAngle), this.material(color, edges, true))
    if (rotation) {
      mesh.rotation.copy(rotation)
      line.rotation.copy(rotation)
    }
    holder.add(mesh, line)
    parent.add(holder)
    const p = { role, holder, mesh, line, spins }
    this.parts.push(p)
    return p
  }

  private buildCar() {
    const upright = new THREE.Euler(Math.PI / 2, 0, 0)
    this.part(bodyGeometry(), v(0, 0, 0), null, EMERALD, "body").holder.visible = false
    this.part(cabinGeometry(), v(0, 0, 0), null, EMERALD, "body").holder.visible = false
    for (const [x, z] of [
      [AXLE, TRACK],
      [AXLE, -TRACK],
      [-AXLE, TRACK],
      [-AXLE, -TRACK],
    ]) {
      const role = `wheel:${x},${z}`
      this.part(new THREE.TorusGeometry(WHEEL_R - 0.08, 0.085, 14, 40), v(x, WHEEL_R, z), null, EMERALD, role, {
        opacity: 0.6,
        edges: 0.35,
        spins: true,
      }).holder.visible = false
      this.part(
        new THREE.CylinderGeometry(WHEEL_R - 0.12, WHEEL_R - 0.12, 0.04, 5, 1, true),
        v(x, WHEEL_R, z + (z > 0 ? 0.05 : -0.05)),
        upright,
        EMERALD,
        role,
        { opacity: 0.3, edges: 0.4, spins: true }
      ).holder.visible = false
    }
    // The brake kit sits inside whichever wheel he opens.
    this.car.add(this.brakeKit)
    const tilt = new THREE.Euler(0, 0, 0.55)
    this.part(new THREE.CylinderGeometry(0.21, 0.21, 0.025, 10), v(0, 0, 0), upright, WHITE, "disc", { opacity: 0, edges: 0, parent: this.brakeKit })
    this.part(new THREE.BoxGeometry(0.2, 0.16, 0.11), v(-0.1, 0.14, 0), tilt, WHITE, "brake", { opacity: 0, edges: 0, parent: this.brakeKit })
    const pad = () => new THREE.BoxGeometry(0.15, 0.1, 0.014)
    const red = new THREE.Color(TONES.danger)
    this.pads = [
      this.part(pad(), v(-0.1, 0.13, 0.03), tilt, red, "pad", { opacity: 0, edges: 0, parent: this.brakeKit }),
      this.part(pad(), v(-0.1, 0.13, -0.03), tilt, red, "pad", { opacity: 0, edges: 0, parent: this.brakeKit }),
    ]
    // The engine kit: a block with four pistons.
    this.part(new THREE.BoxGeometry(0.62, 0.46, 0.72), v(1.62, 0.66, 0), null, EMERALD, "engine", { opacity: 0, edges: 0 })
    const amber = new THREE.Color(TONES.warn)
    for (let i = 0; i < 4; i++) {
      this.pistons.push(
        this.part(new THREE.CylinderGeometry(0.07, 0.07, 0.12, 16), v(1.62, 0.7, -0.24 + i * 0.16), null, amber, "piston", { opacity: 0, edges: 0 })
      )
    }
  }

  private buildRoad() {
    const pts: number[] = []
    for (let x = -20; x <= 20; x += 1.2) pts.push(x, 0.001, -1.35, x + 0.6, 0.001, -1.35, x, 0.001, 1.35, x + 0.6, 0.001, 1.35)
    for (let x = -20; x <= 20; x += 0.8) pts.push(x, 0.001, -4, x, 0.001, 4)
    const g = new THREE.BufferGeometry()
    g.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3))
    return new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: EMERALD, transparent: true, opacity: 0, blending: THREE.AdditiveBlending }))
  }

  private buildStreaks() {
    const pts: number[] = []
    for (let i = 0; i < 60; i++) {
      const y = 0.2 + Math.random() * 1.6
      const z = (Math.random() < 0.5 ? -1 : 1) * (1.2 + Math.random() * 2.2)
      const x = -12 + Math.random() * 24
      pts.push(x, y, z, x + 0.6 + Math.random() * 1.4, y, z)
    }
    const g = new THREE.BufferGeometry()
    g.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3))
    return new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: WHITE, transparent: true, opacity: 0, blending: THREE.AdditiveBlending }))
  }

  // ---- tweening ----
  private tween(obj: Record<string, number>, key: string, to: number, ms: number) {
    this.tweens = this.tweens.filter((t) => !(t.obj === obj && t.key === key))
    if (!ms || this.reduced) {
      obj[key] = to
      return
    }
    this.tweens.push({ obj, key, from: obj[key], to, t0: performance.now(), ms })
  }

  private fade(test: (p: Part) => boolean, surface: number, edges: number, ms: number) {
    for (const p of this.parts.filter(test)) {
      this.tween(p.mesh.material.uniforms.uOpacity as unknown as Record<string, number>, "value", surface, ms)
      this.tween(p.line.material.uniforms.uOpacity as unknown as Record<string, number>, "value", edges, ms)
    }
  }

  private fly(shot: Shot, ms: number, quiet = false) {
    // On a tall phone screen the camera stands further back, so the part fits the width.
    const pull = this.camera.aspect < 0.8 ? 1.75 : 1
    const cam = shot.target.clone().add(shot.cam.clone().sub(shot.target).multiplyScalar(pull))
    for (const k of ["x", "y", "z"] as const) {
      this.tween(this.camera.position as unknown as Record<string, number>, k, cam[k], ms)
      this.tween(this.controls.target as unknown as Record<string, number>, k, shot.target[k], ms)
    }
    if (ms && !quiet) this.sound.whoosh()
  }

  // ---- the story ----
  /** A new explanation: the car builds itself, then waits for the first sentence. */
  setSteps(steps: HoloStep[]) {
    this.steps = steps
    this.current = -1
  }

  /** Show step i (one per sentence he says). */
  goTo(i: number) {
    if (!this.steps.length) return
    const index = Math.min(Math.max(i, 0), this.steps.length - 1)
    if (index === this.current) return
    this.current = index
    this.generation++
    const step = this.steps[index]
    const ms = 1800
    const shot = this.shots[step.focus] ?? this.shots.whole
    const tone = new THREE.Color(TONES[step.tone ?? "info"])
    const whole = step.focus === "whole" || step.focus === "body"

    if (!this.revealed) {
      // The car draws itself up from the floor.
      this.revealed = true
      this.shared.uReveal.value = this.reduced ? 3 : -0.05
      this.tween(this.shared.uReveal as unknown as Record<string, number>, "value", 3, 2400)
      this.sound.shimmer()
    }

    // See-through when he points inside; solid glass when he shows the whole car.
    this.fade((p) => p.role === "body", whole ? 0.55 : 0.14, whole ? 0.3 : 0.1, ms)
    this.fade((p) => p.role.startsWith("wheel:"), 0.6, 0.35, ms)
    this.parts.forEach((p) => {
      p.mesh.material.uniforms.uCutOn.value = 0
      p.line.material.uniforms.uCutOn.value = 0
    })

    // The kits open when he looks inside them.
    const brake = shot.kit === "brake"
    if (brake && shot.wheel) {
      const [x, z] = shot.wheel
      this.brakeKit.position.set(x, this.dims.wheelR, z - 0.1)
      const role = this.shapeUrl ? "body" : `wheel:${x},${z}`
      this.shared.uCut.value.set(0, 0, 1, z + 0.2)
      // Their own car is one piece: open it only around that wheel.
      this.shared.uCutBall.value.set(x, this.dims.wheelR, 0, this.shapeUrl ? this.dims.wheelR + 0.14 : 99)
      this.tween(this.shared.uCut.value as unknown as Record<string, number>, "w", z - 0.02, 1200)
      this.parts
        .filter((p) => p.role === role)
        .forEach((p) => {
          p.mesh.material.uniforms.uCutOn.value = 1
          p.line.material.uniforms.uCutOn.value = 1
        })
      this.fade((p) => p.role === role, 0.18, 0.3, ms)
    }
    this.fade((p) => p.role === "brake" || p.role === "disc", brake ? 0.55 : 0, brake ? 0.8 : 0, ms)
    this.fade((p) => p.role === "pad", brake ? 0.9 : 0, brake ? 1 : 0, ms)
    this.pads.forEach((p) => {
      p.mesh.material.uniforms.uColor.value.copy(tone)
      p.line.material.uniforms.uColor.value.copy(tone)
      p.mesh.material.uniforms.uPulse.value = brake && step.tone !== "info" ? 1 : 0
      p.line.material.uniforms.uPulse.value = brake && step.tone !== "info" ? 1 : 0
    })
    const engine = shot.kit === "engine"
    this.fade((p) => p.role === "engine", engine ? 0.3 : 0, engine ? 0.55 : 0, ms)
    this.fade((p) => p.role === "piston", engine ? 0.7 : 0, engine ? 0.9 : 0, ms)

    // Anywhere without a kit, a glow marks the spot.
    const marked = !whole && !shot.kit
    this.glow.holder.position.copy(shot.anchor)
    this.glow.mesh.material.uniforms.uColor.value.copy(tone)
    this.glow.line.material.uniforms.uColor.value.copy(tone)
    this.glow.mesh.material.uniforms.uPulse.value = 1
    this.fade((p) => p === this.glow, marked ? 1 : 0, marked ? 0.5 : 0, ms)

    // Motion.
    const motion = step.motion ?? "none"
    const drive = motion === "drive"
    this.tween(this.motion, "kmh", drive ? Math.min(260, Math.max(10, step.speed_kmh ?? 100)) : motion === "wheels" ? 15 : 0, drive ? 3200 : 1200)
    this.tween(this.motion, "discSpin", motion === "brakes" ? 5 : 0, 1500)
    this.tween(this.motion, "squeeze", motion === "brakes" ? 1 : 0, 900)
    this.tween(this.motion, "pistons", motion === "engine" || (engine && drive) ? 1 : engine ? 0.4 : 0, 800)
    this.tween(this.road.material as unknown as Record<string, number>, "opacity", drive ? 0.22 : 0, 900)
    this.tween(this.streaks.material as unknown as Record<string, number>, "opacity", drive ? 0.35 : 0, 1200)
    this.ring.visible = this.grid.visible = !drive
    this.overlay.gauge.classList.toggle("on", drive || this.motion.kmh > 1)

    const wide = this.shots.whole
    this.fly(drive && whole ? { ...wide, cam: v(-5.2, wide.cam.y * 0.58, 4.6), target: v(0.4, wide.target.y, 0) } : shot, ms)

    // The label.
    this.setLabel(null)
    if (step.label_title) setTimeout(() => this.current === index && this.setLabel(step, shot.anchor), this.reduced ? 0 : ms * 0.8)
  }

  private setLabel(step: HoloStep | null, anchor?: THREE.Vector3) {
    const { label, leader, dot } = this.overlay
    const on = Boolean(step && anchor)
    if (step && anchor) {
      const color = TONES[step.tone ?? "info"]
      label.style.color = color
      leader.setAttribute("stroke", color)
      dot.setAttribute("fill", color)
      label.replaceChildren(step.label_title ?? "")
      if (step.label_detail) {
        const small = document.createElement("small")
        small.textContent = step.label_detail
        label.append(small)
      }
      this.anchor = anchor
      this.sound.tick()
    } else {
      this.anchor = null
    }
    label.dataset.on = String(on)
    leader.style.opacity = on ? "0.8" : "0"
    dot.style.opacity = on ? "1" : "0"
  }

  /** He's finished: the car comes to rest and every sound fades. */
  settle() {
    this.tween(this.motion, "kmh", 0, 1500)
    this.tween(this.motion, "pistons", 0, 800)
    this.tween(this.motion, "discSpin", 0, 800)
    this.tween(this.motion, "squeeze", 0, 800)
    this.sound.silence()
    // Once the car has stopped, the road goes and it's back on its ring.
    const generation = this.generation
    setTimeout(() => {
      if (generation !== this.generation) return
      this.tween(this.road.material as unknown as Record<string, number>, "opacity", 0, 800)
      this.tween(this.streaks.material as unknown as Record<string, number>, "opacity", 0, 800)
      this.ring.visible = this.grid.visible = true
      this.overlay.gauge.classList.remove("on")
    }, this.reduced ? 0 : 1600)
    // A moment later, back to where it began: the whole car, whole again, with nothing marked.
    setTimeout(() => {
      if (generation !== this.generation) return
      this.home()
    }, this.reduced ? 0 : 2400)
  }

  private home() {
    const ms = 2000
    this.setLabel(null)
    this.parts.forEach((p) => {
      p.mesh.material.uniforms.uCutOn.value = 0
      p.line.material.uniforms.uCutOn.value = 0
      p.mesh.material.uniforms.uPulse.value = 0
      p.line.material.uniforms.uPulse.value = 0
    })
    this.fade((p) => p.role === "body", 0.55, 0.3, ms)
    this.fade((p) => p.role.startsWith("wheel:"), 0.6, 0.35, ms)
    this.fade((p) => ["brake", "disc", "pad", "engine", "piston", "glow"].includes(p.role), 0, 0, ms)
    this.fly(this.shots.whole, ms, true) // silently: he's finished
    // So his next explanation starts from its first step again.
    this.current = -1
  }

  /**
   * Their car's own shape (null: the default real car). Close-ups, the brake and engine
   * kits and the labels move to fit it: its wheels, length and height.
   */
  async setShape(wanted: CarShape | null) {
    let shape = wanted ?? DEFAULT_SHAPE
    if (shape.url === this.shapeUrl) return
    let gltf = await new GLTFLoader().loadAsync(shape.url).catch(() => null)
    if (!gltf && shape !== DEFAULT_SHAPE && !this.shapeUrl) {
      shape = DEFAULT_SHAPE
      gltf = await new GLTFLoader().loadAsync(shape.url).catch(() => null)
    }
    const mesh = gltf ? findMesh(gltf.scene) : null
    if (!mesh) return // no shape after all: keep what's there
    const geometry = toFloat(mesh)
    // Out with the old shape.
    for (const p of this.parts.filter((p) => p.holder.parent === this.shape)) {
      this.shape.remove(p.holder)
      p.mesh.geometry.dispose()
      p.line.geometry.dispose()
      p.mesh.material.dispose()
      p.line.material.dispose()
    }
    this.parts = this.parts.filter((p) => p.holder.parent !== null)
    this.shapeUrl = shape.url
    // Front towards +x, as everything else here assumes.
    if (shape.front < 0) geometry.rotateY(Math.PI)
    geometry.computeBoundingBox()
    const box = geometry.boundingBox!
    const w = shape.wheels
    const [axleF, axleR] = w ? (shape.front < 0 ? [-w.axleRear, -w.axleFront] : [w.axleFront, w.axleRear]) : [AXLE, -AXLE]
    const height = box.max.y - box.min.y
    // Taller cars sit on bigger wheels: a saloon about 0.31 m, a big SUV about 0.39 m.
    const wheelR = THREE.MathUtils.clamp(0.31 + (height - 1.5) * 0.2, 0.29, 0.4)
    // Finer edges than the stand-in: the generated car's lines are what make it read.
    this.part(geometry, v(0, 0, 0), null, EMERALD, "body", { opacity: 0.55, edges: 0.22, parent: this.shape, edgeAngle: 20 })
    this.fit({ axleF, axleR, track: w?.halfTrack ?? TRACK, wheelR, length: shape.lengthM, height })
  }

  /** Close-ups, kits and the camera's home, for a car of these measurements. */
  private fit(d: Dims) {
    this.dims = d
    this.shots = shotsFor(d)
    this.brakeKit.scale.setScalar(d.wheelR / WHEEL_R)
    const sy = d.height / STAND_IN.height
    const engineX = d.axleF + 0.26
    for (const p of this.parts) {
      if (p.role === "engine") p.holder.position.set(engineX, 0.66 * sy, 0)
      if (p.role === "piston") p.holder.position.x = engineX
    }
    this.pistonY = 0.7 * sy
    this.controls.maxDistance = 14 * Math.max(1, d.length / STAND_IN.length)
    if (this.current < 0) this.fly(this.shots.whole, 0, true)
  }

  setSoundEffects(on: boolean) {
    this.sound.enabled = on
    if (!on) this.sound.silence()
  }

  setSpeaking(speaking: boolean) {
    this.sound.duck(speaking)
  }

  setGlow(on: boolean) {
    this.bloom.enabled = on
  }

  private size = { width: 1, height: 1 }
  private offset = { dx: 0, dy: 0 }

  resize(width: number, height: number) {
    this.size = { width, height: Math.max(1, height) }
    this.renderer.setSize(width, height, false)
    this.composer.setSize(width, height)
    this.camera.aspect = width / Math.max(1, height)
    this.applyOffset()
  }

  /**
   * Shift the picture without moving the camera, so the car sits in the space the overlays leave
   * free: left of a docked card (dx), above the captions and sheet on a phone (dy).
   */
  setFrame(dx: number, dy: number) {
    this.offset = { dx, dy }
    this.applyOffset()
  }

  private applyOffset() {
    const { width, height } = this.size
    this.camera.setViewOffset(width, height, this.offset.dx, this.offset.dy, width, height)
    this.camera.updateProjectionMatrix()
  }

  // ---- every frame ----
  private loop(now: number) {
    const dt = Math.min(0.05, (now - this.last) / 1000)
    this.last = now
    const t = this.clock.getElapsedTime()
    this.shared.uTime.value = t
    for (const tw of [...this.tweens]) {
      const k = Math.min(1, (now - tw.t0) / tw.ms)
      const e = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2
      tw.obj[tw.key] = tw.from + (tw.to - tw.from) * e
      if (k >= 1) this.tweens.splice(this.tweens.indexOf(tw), 1)
    }

    const m = this.motion
    const mps = (m.kmh / 3.6) * 0.35 // slowed so the eye can follow the wheels
    this.distance += mps * dt
    for (const p of this.parts) if (p.spins) p.holder.rotation.z -= (mps / this.dims.wheelR) * dt
    const disc = this.parts.find((p) => p.role === "disc")
    if (disc) disc.holder.rotation.z -= (m.discSpin + mps / this.dims.wheelR) * dt
    this.pads[0].holder.position.z = 0.03 - m.squeeze * 0.012
    this.pads[1].holder.position.z = -0.03 + m.squeeze * 0.012
    this.pistons.forEach((p, i) => {
      const phase = (i % 2 ? Math.PI : 0) + (i > 1 ? Math.PI / 2 : 0)
      p.holder.position.y = this.pistonY + Math.sin(t * (6 + m.kmh / 12) + phase) * 0.06 * m.pistons
    })
    this.road.position.x = -(this.distance % 1.2)
    const sp = this.streaks.geometry.attributes.position as THREE.BufferAttribute
    for (let i = 0; i < sp.count; i += 2) {
      const len = sp.getX(i + 1) - sp.getX(i)
      let x = sp.getX(i) - mps * dt * 3
      if (x < -12) x += 24
      sp.setX(i, x)
      sp.setX(i + 1, x + len)
    }
    sp.needsUpdate = true
    this.car.position.y = m.kmh > 1 ? Math.sin(t * 9) * 0.004 * Math.min(1, m.kmh / 60) : 0

    const { gauge, gaugeNumber, gaugeArc } = this.overlay
    gaugeNumber.textContent = String(Math.round(m.kmh))
    gaugeArc.setAttribute("stroke-dasharray", `${(m.kmh / 200) * 100} 100`)
    gaugeArc.setAttribute("stroke", m.kmh > 175 ? TONES.danger : TONES.info)
    if (m.kmh < 1 && !this.road.material.opacity) gauge.classList.remove("on")
    this.sound.engine(m.kmh)

    this.ring.material.opacity = 0.26 + 0.08 * Math.sin(t * 1.5)
    this.controls.update()
    this.placeLabel()
    if (this.bloom.enabled) this.composer.render()
    else this.renderer.render(this.scene, this.camera)
    this.frame = requestAnimationFrame(this.loop)
  }

  private placeLabel() {
    if (!this.anchor) return
    const { label, leader, dot } = this.overlay
    const w = this.canvas.clientWidth
    const h = this.canvas.clientHeight
    const p = this.anchor.clone().project(this.camera)
    const x = (p.x * 0.5 + 0.5) * w
    const y = (-p.y * 0.5 + 0.5) * h
    const lx = Math.min(w - 100, Math.max(100, x + (x > w / 2 ? -110 : 110)))
    const ly = Math.max(140, y - 90)
    label.style.left = `${lx}px`
    label.style.top = `${ly}px`
    leader.setAttribute("x1", String(x))
    leader.setAttribute("y1", String(y))
    leader.setAttribute("x2", String(lx))
    leader.setAttribute("y2", String(ly))
    dot.setAttribute("cx", String(x))
    dot.setAttribute("cy", String(y))
  }

  dispose() {
    cancelAnimationFrame(this.frame)
    this.sound.dispose()
    this.controls.dispose()
    this.scene.traverse((o) => {
      const obj = o as THREE.Mesh
      obj.geometry?.dispose()
      const mat = obj.material as THREE.Material | THREE.Material[] | undefined
      if (Array.isArray(mat)) mat.forEach((x) => x.dispose())
      else mat?.dispose()
    })
    this.composer.dispose()
    this.renderer.dispose()
  }
}

function findMesh(root: THREE.Object3D): THREE.Mesh | null {
  let found: THREE.Mesh | null = null
  root.traverse((o) => {
    if (!found && (o as THREE.Mesh).isMesh) found = o as THREE.Mesh
  })
  return found
}

/**
 * The shape files store positions as small integers with a scale on their node
 * (KHR_mesh_quantization); the glass shader and edges want plain metres.
 */
function toFloat(mesh: THREE.Mesh): THREE.BufferGeometry {
  mesh.updateWorldMatrix(true, false)
  const src = mesh.geometry
  const pos = src.attributes.position
  const out = new THREE.BufferGeometry()
  const p = new Float32Array(pos.count * 3)
  const t = new THREE.Vector3()
  for (let i = 0; i < pos.count; i++) {
    t.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld)
    p.set([t.x, t.y, t.z], i * 3)
  }
  out.setAttribute("position", new THREE.BufferAttribute(p, 3))
  if (src.index) out.setIndex(Array.from(src.index.array))
  out.computeVertexNormals()
  return out
}

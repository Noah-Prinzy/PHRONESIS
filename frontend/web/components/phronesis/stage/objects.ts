import * as THREE from "three"
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js"

/* The objects on stage, made in code (the cars are their real generated shapes). */


export interface Made {
  geos: THREE.BufferGeometry[]
  lines?: THREE.BufferGeometry[]
  waves?: THREE.BufferGeometry[]
  spin?: boolean
}

function brain(): Made {
  const geos: THREE.BufferGeometry[] = []
  for (const side of [-1, 1]) {
    const g = new THREE.SphereGeometry(0.62, 96, 64, side < 0 ? 0 : Math.PI, Math.PI)
    const p = g.attributes.position
    const v = new THREE.Vector3()
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i).normalize()
      // The folds.
      const fold = Math.sin(v.x * 13 + Math.sin(v.y * 9) * 2.2) * Math.sin(v.y * 11 + v.z * 7) * 0.05
      v.multiplyScalar(0.62 + fold)
      p.setXYZ(i, v.x, v.y * 0.82, v.z * 1.22)
    }
    g.computeVertexNormals()
    g.rotateY(Math.PI / 2)
    g.translate(side * 0.05, 0, 0)
    geos.push(g)
  }
  const stem = new THREE.CylinderGeometry(0.1, 0.06, 0.45, 20).translate(0, -0.6, -0.2).rotateX(0.3)
  return { geos: [...geos, stem] }
}

function microphone(): Made {
  return {
    geos: [
      new THREE.SphereGeometry(0.3, 40, 24).translate(0, 0.62, 0),
      new THREE.CylinderGeometry(0.2, 0.15, 0.62, 32).translate(0, 0.06, 0),
      new THREE.TorusGeometry(0.21, 0.025, 8, 40).rotateX(Math.PI / 2).translate(0, 0.37, 0),
      new THREE.TorusGeometry(0.42, 0.022, 8, 48, Math.PI).rotateZ(Math.PI).translate(0, 0.42, 0),
      new THREE.CylinderGeometry(0.025, 0.025, 0.9, 10).translate(0, -0.45, 0),
      new THREE.CylinderGeometry(0.42, 0.46, 0.06, 40).translate(0, -0.92, 0),
    ],
    lines: [new THREE.WireframeGeometry(new THREE.SphereGeometry(0.31, 12, 8).translate(0, 0.62, 0))],
  }
}

function library(): Made {
  const geos: THREE.BufferGeometry[] = []
  const heights = [0.95, 1.1, 0.85, 1.2, 1.0, 0.9]
  let x = -0.62
  heights.forEach((h, i) => {
    const w = 0.16 + (i % 2) * 0.04
    const book = new THREE.BoxGeometry(w, h, 0.62)
    // The last one leans on the others.
    if (i === heights.length - 1) book.translate(0, h / 2, 0).rotateZ(-0.35).translate(x + 0.15, -0.75, 0)
    else book.translate(x + w / 2, -0.75 + h / 2, 0)
    geos.push(book)
    x += w + 0.03
  })
  geos.push(new THREE.BoxGeometry(1.7, 0.06, 0.75).translate(0, -0.8, 0))
  // A passage lifting out of the books.
  geos.push(new THREE.PlaneGeometry(0.5, 0.34).rotateY(-0.3).translate(0.25, 0.75, 0.2))
  return { geos }
}

function speaker(): Made {
  return {
    geos: [
      new THREE.BoxGeometry(0.95, 1.35, 0.55).translate(0, -0.2, 0),
      new THREE.CylinderGeometry(0.34, 0.1, 0.18, 40, 1, true).rotateX(Math.PI / 2).translate(0, -0.42, 0.33),
      new THREE.CylinderGeometry(0.12, 0.05, 0.1, 32, 1, true).rotateX(Math.PI / 2).translate(0, 0.22, 0.3),
    ],
    // Sound, rippling out while he speaks.
    waves: [1, 2, 3].map((i) =>
      new THREE.TorusGeometry(0.3 + i * 0.2, 0.012, 6, 64, Math.PI * 0.6)
        .rotateZ(-Math.PI * 0.3)
        .rotateY(Math.PI / 2)
        .translate(0, -0.42, 0.45 + i * 0.12)
    ),
  }
}

function laptop(): Made {
  const hinge = (g: THREE.BufferGeometry) => g.rotateX(-0.22).translate(0, -0.6, -0.42)
  const code = Array.from({ length: 6 }, (_, i) => {
    const w = 0.3 + ((i * 37) % 5) * 0.12
    return hinge(new THREE.PlaneGeometry(w, 0.035).translate(-0.45 + w / 2 + (i % 3) * 0.08, 0.68 - i * 0.11, 0.02))
  })
  return {
    geos: [
      new THREE.BoxGeometry(1.3, 0.05, 0.85).translate(0, -0.6, 0),
      hinge(new THREE.BoxGeometry(1.3, 0.85, 0.03).translate(0, 0.425, 0)),
      ...code,
    ],
  }
}

function server(): Made {
  const slots = Array.from({ length: 5 }, (_, i) => new THREE.BoxGeometry(0.66, 0.16, 0.05).translate(0, 0.38 - i * 0.26, 0.31))
  return { geos: [new THREE.BoxGeometry(0.8, 1.5, 0.6).translate(0, -0.15, 0), ...slots] }
}

function gears(): Made {
  const shape = new THREE.Shape()
  const teeth = 12
  for (let i = 0; i <= teeth * 4; i++) {
    const a = (i / (teeth * 4)) * Math.PI * 2
    const r = i % 4 < 2 ? 0.62 : 0.5
    if (i === 0) shape.moveTo(Math.cos(a) * r, Math.sin(a) * r)
    else shape.lineTo(Math.cos(a) * r, Math.sin(a) * r)
  }
  const hole = new THREE.Path()
  hole.absarc(0, 0, 0.2, 0, Math.PI * 2, true)
  shape.holes.push(hole)
  const big = new THREE.ExtrudeGeometry(shape, { depth: 0.2, bevelEnabled: false, curveSegments: 24 }).translate(0, 0, -0.1)
  const small = big.clone().scale(0.55, 0.55, 1).translate(0.72, 0.62, -0.05)
  return { geos: [big, small], spin: true }
}

function database(): Made {
  return { geos: [0, 1, 2].map((i) => new THREE.CylinderGeometry(0.55, 0.55, 0.32, 48).translate(0, -0.45 + i * 0.42, 0)) }
}

function chart(): Made {
  const bars = [0.4, 0.7, 0.55, 1.0, 1.25].map((h, i) => new THREE.BoxGeometry(0.18, h, 0.18).translate(-0.5 + i * 0.25, -0.8 + h / 2, 0))
  return { geos: [...bars, new THREE.BoxGeometry(1.4, 0.02, 0.3).translate(0, -0.8, 0)] }
}

export type Kind = "microphone" | "brain" | "library" | "speaker" | "laptop" | "server" | "gears" | "database" | "chart" | "car"

export const MAKERS: Record<Exclude<Kind, "car">, () => Made> = {
  microphone,
  brain,
  library,
  speaker,
  laptop,
  server,
  gears,
  database,
  chart,
}

/** The shape files store positions as small integers (KHR_mesh_quantization): plain floats here. */
export async function loadCar(url: string): Promise<THREE.BufferGeometry | null> {
  const gltf = await new GLTFLoader().loadAsync(url).catch(() => null)
  if (!gltf) return null
  let mesh: THREE.Mesh | null = null
  gltf.scene.updateMatrixWorld(true)
  gltf.scene.traverse((o) => {
    if (!mesh && (o as THREE.Mesh).isMesh) mesh = o as THREE.Mesh
  })
  if (!mesh) return null
  const found: THREE.Mesh = mesh
  const pos = found.geometry.attributes.position
  const out = new Float32Array(pos.count * 3)
  const t = new THREE.Vector3()
  for (let i = 0; i < pos.count; i++) {
    t.fromBufferAttribute(pos, i).applyMatrix4(found.matrixWorld)
    out.set([t.x, t.y, t.z], i * 3)
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute("position", new THREE.BufferAttribute(out, 3))
  if (found.geometry.index) g.setIndex(Array.from(found.geometry.index.array))
  g.computeBoundingBox()
  const box = g.boundingBox!
  const size = box.getSize(new THREE.Vector3())
  const centre = box.getCenter(new THREE.Vector3())
  g.translate(-centre.x, -centre.y, -centre.z)
  const s = 3.6 / Math.max(size.x, size.z)
  g.scale(s, s, s)
  g.computeVertexNormals()
  return g
}


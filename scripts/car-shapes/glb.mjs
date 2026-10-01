// Reading a generated car (GLB) and writing the slim shape the hologram uses: one
// mesh, positions and normals only (the glass look never shows the photo texture).
import * as THREE from "three"
import { mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js"
import { SimplifyModifier } from "three/examples/jsm/modifiers/SimplifyModifier.js"

const COMPONENTS = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }
const ARRAYS = { 5121: Uint8Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array }

/** The geometry in a GLB (every primitive, merged), with node transforms ignored: TRELLIS writes one mesh at the origin. */
export function readGeometry(buffer) {
  if (buffer.readUInt32LE(0) !== 0x46546c67) throw new Error("not a GLB")
  const jsonLength = buffer.readUInt32LE(12)
  const json = JSON.parse(buffer.subarray(20, 20 + jsonLength).toString("utf8"))
  const binStart = 20 + jsonLength + 8
  const bin = buffer.subarray(binStart, binStart + buffer.readUInt32LE(20 + jsonLength))

  const read = (index) => {
    const acc = json.accessors[index]
    const view = json.bufferViews[acc.bufferView]
    const n = COMPONENTS[acc.type]
    const Array = ARRAYS[acc.componentType]
    const offset = (view.byteOffset ?? 0) + (acc.byteOffset ?? 0)
    const stride = view.byteStride ?? 0
    const size = n * Array.BYTES_PER_ELEMENT
    const out = new Array(acc.count * n)
    if (!stride || stride === size) {
      out.set(new Array(bin.buffer.slice(bin.byteOffset + offset, bin.byteOffset + offset + acc.count * size)))
    } else {
      for (let i = 0; i < acc.count; i++) {
        const row = new Array(bin.buffer.slice(bin.byteOffset + offset + i * stride, bin.byteOffset + offset + i * stride + size))
        out.set(row, i * n)
      }
    }
    return out
  }

  const positions = []
  const indices = []
  let base = 0
  for (const mesh of json.meshes) {
    for (const prim of mesh.primitives) {
      const pos = read(prim.attributes.POSITION)
      positions.push(pos)
      const idx = prim.indices != null ? read(prim.indices) : Uint32Array.from({ length: pos.length / 3 }, (_, i) => i)
      indices.push(Uint32Array.from(idx, (i) => i + base))
      base += pos.length / 3
    }
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute("position", new THREE.BufferAttribute(concat(Float32Array, positions), 3))
  geometry.setIndex(new THREE.BufferAttribute(concat(Uint32Array, indices), 1))
  return geometry
}

function concat(Type, parts) {
  const out = new Type(parts.reduce((n, p) => n + p.length, 0))
  let at = 0
  for (const p of parts) {
    out.set(p, at)
    at += p.length
  }
  return out
}

/**
 * The car at its real size: along x (front at +x when the photo showed it front-first),
 * wheels on the floor, centred, `lengthM` long. Then cut to about `triangles`.
 */
export function slim(geometry, { triangles = 20000, lengthM = 4.5 } = {}) {
  let g = mergeVertices(geometry.deleteAttribute("normal") ?? geometry, 1e-4)
  g.computeBoundingBox()
  const size = g.boundingBox.getSize(new THREE.Vector3())
  // Generated cars lie along z: turn them to lie along x, as the hologram's stand-in does.
  if (size.z > size.x) g.rotateY(Math.PI / 2)
  g.computeBoundingBox()
  const box = g.boundingBox
  const centre = box.getCenter(new THREE.Vector3())
  g.translate(-centre.x, -box.min.y, -centre.z)
  const s = lengthM / box.getSize(new THREE.Vector3()).x
  g.scale(s, s, s)

  const now = g.index.count / 3
  if (now > triangles) {
    // Removing a vertex removes about two triangles.
    const remove = Math.floor(g.attributes.position.count * (1 - triangles / now))
    g = new SimplifyModifier().modify(g, remove)
    g = mergeVertices(g, 1e-5)
  }
  g.computeVertexNormals()
  g.computeBoundingBox()
  return g
}

/**
 * Where the wheels are, from where the shape touches the floor: the axles' x (front is
 * the end with the larger x after `slim`, checked by eye per car) and the track (z).
 */
export function findWheels(geometry) {
  const p = geometry.attributes.position
  const height = geometry.boundingBox.max.y
  const low = []
  for (let i = 0; i < p.count; i++) if (p.getY(i) < height * 0.06) low.push([p.getX(i), p.getZ(i)])
  if (low.length < 8) return null
  const median = (xs) => xs.sort((a, b) => a - b)[Math.floor(xs.length / 2)]
  const front = low.filter(([x]) => x > 0).map(([x]) => x)
  const rear = low.filter(([x]) => x < 0).map(([x]) => x)
  const zs = low.map(([, z]) => Math.abs(z))
  if (!front.length || !rear.length) return null
  const r = (n) => Math.round(n * 1000) / 1000
  // The floor contact reaches the tyre's outer wall; the wheel's centre is about half a tyre in.
  const TYRE_HALF = 0.1
  return { axleFront: r(median(front)), axleRear: r(median(rear)), halfTrack: r(median(zs) - TYRE_HALF) }
}

/**
 * A small GLB: one mesh, no materials. Positions are stored as 16-bit integers and
 * normals as 8-bit (KHR_mesh_quantization, which three.js reads), about a third the size.
 */
export function writeGlb(geometry, { name = "car", extras = {} } = {}) {
  const pos = geometry.attributes.position.array
  const nor = geometry.attributes.normal.array
  const count = geometry.attributes.position.count
  const box = geometry.boundingBox
  const lo = box.min.toArray()
  const span = box.getSize(new THREE.Vector3()).toArray().map((s) => s || 1)
  // Positions: 0..65535 across the box, padded to 8 bytes per vertex (4-byte alignment).
  const qpos = new Uint16Array(count * 4)
  for (let i = 0; i < count; i++) {
    for (let k = 0; k < 3; k++) qpos[i * 4 + k] = Math.round(((pos[i * 3 + k] - lo[k]) / span[k]) * 65535)
  }
  const qnor = new Int8Array(count * 4)
  for (let i = 0; i < count; i++) for (let k = 0; k < 3; k++) qnor[i * 4 + k] = Math.round(nor[i * 3 + k] * 127)
  const idx = count < 65536 ? Uint16Array.from(geometry.index.array) : Uint32Array.from(geometry.index.array)
  const pad = (n) => (n + 3) & ~3
  const posBytes = qpos.byteLength
  const norBytes = qnor.byteLength
  const idxBytes = idx.byteLength
  const binLength = pad(posBytes) + pad(norBytes) + pad(idxBytes)
  const bin = Buffer.alloc(binLength)
  Buffer.from(qpos.buffer).copy(bin, 0)
  Buffer.from(qnor.buffer).copy(bin, pad(posBytes))
  Buffer.from(idx.buffer, idx.byteOffset, idx.byteLength).copy(bin, pad(posBytes) + pad(norBytes))
  const json = {
    asset: { version: "2.0", generator: "phronesis car-shapes" },
    extensionsUsed: ["KHR_mesh_quantization"],
    extensionsRequired: ["KHR_mesh_quantization"],
    scene: 0,
    scenes: [{ nodes: [0] }],
    // The node turns 0..65535 back into metres.
    nodes: [{ mesh: 0, name, translation: lo, scale: span.map((s) => s / 65535) }],
    meshes: [{ name, primitives: [{ attributes: { POSITION: 0, NORMAL: 1 }, indices: 2 }], extras }],
    buffers: [{ byteLength: binLength }],
    bufferViews: [
      { buffer: 0, byteOffset: 0, byteLength: posBytes, byteStride: 8, target: 34962 },
      { buffer: 0, byteOffset: pad(posBytes), byteLength: norBytes, byteStride: 4, target: 34962 },
      { buffer: 0, byteOffset: pad(posBytes) + pad(norBytes), byteLength: idxBytes, target: 34963 },
    ],
    accessors: [
      { bufferView: 0, componentType: 5123, count, type: "VEC3", min: [0, 0, 0], max: [65535, 65535, 65535] },
      { bufferView: 1, componentType: 5120, normalized: true, count, type: "VEC3" },
      { bufferView: 2, componentType: idx instanceof Uint16Array ? 5123 : 5125, count: idx.length, type: "SCALAR" },
    ],
  }
  let jsonBuf = Buffer.from(JSON.stringify(json), "utf8")
  jsonBuf = Buffer.concat([jsonBuf, Buffer.alloc(pad(jsonBuf.length) - jsonBuf.length, 0x20)])
  const header = Buffer.alloc(12)
  header.writeUInt32LE(0x46546c67, 0)
  header.writeUInt32LE(2, 4)
  header.writeUInt32LE(12 + 8 + jsonBuf.length + 8 + binLength, 8)
  const chunk = (len, type) => {
    const b = Buffer.alloc(8)
    b.writeUInt32LE(len, 0)
    b.writeUInt32LE(type, 4)
    return b
  }
  return Buffer.concat([header, chunk(jsonBuf.length, 0x4e4f534a), jsonBuf, chunk(binLength, 0x004e4942), bin])
}

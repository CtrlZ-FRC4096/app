/** Draws a game's field. Each game pack has its own drawing here, listed in FIELDS. */
import * as THREE from 'three'
import type { Match } from '../engine/match.ts'
import type { Alliance, GamePack } from '../engine/pack.ts'
import { BUMP_HALF, BUMP_TOP, HUB_TOP, HUB_U, OUTPOST_V, PER_OUTPOST, hubOn, outpostLeft, own } from '../engine/rebuilt.ts'
import { ALLIANCE_COLORS } from './robot.ts'

export interface FieldPicture {
  root: THREE.Group
  /** The driver station walls, blue's then red's, so the nearest one can be hidden. */
  walls: THREE.Object3D[]
  /** Called every frame, for lights and anything else on the field that changes. */
  update(match: Match): void
}

const FIELDS: Record<string, (pack: GamePack) => FieldPicture> = { rebuilt: rebuiltField }

/** The field for a game, or plain boxes for a game nobody has drawn yet. */
export function drawField(pack: GamePack): FieldPicture {
  return (FIELDS[pack.id] ?? plainField)(pack)
}

const flat = (color: string, more: THREE.MeshStandardMaterialParameters = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.75, ...more })
const clear = flat('#cfe6ee', { transparent: true, opacity: 0.16, depthWrite: false, side: THREE.DoubleSide })
const metal = flat('#c3c8cd', { metalness: 0.4, roughness: 0.45 })

function box(to: THREE.Object3D, x: number, y: number, z: number, sx: number, sy: number, sz: number, material: THREE.Material): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), material)
  mesh.position.set(x, y, z)
  mesh.castShadow = !material.transparent
  mesh.receiveShadow = true
  to.add(mesh)
  return mesh
}

/** The carpet, the walls around it, and lines painted by the game. */
function ground(pack: GamePack, lines: (c: CanvasRenderingContext2D, scale: number) => void): Pick<FieldPicture, 'root' | 'walls'> {
  const root = new THREE.Group()
  const walls: THREE.Object3D[] = []
  const { length: L, width: W } = pack
  const scale = 100
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(L * scale)
  canvas.height = Math.round(W * scale)
  const c = canvas.getContext('2d')!
  c.fillStyle = '#767c84'
  c.fillRect(0, 0, canvas.width, canvas.height)
  for (let i = 0; i < 20000; i++) {
    c.fillStyle = i % 2 ? '#70767e' : '#7d838b'
    c.fillRect((i * 7919) % canvas.width, (i * 104729) % canvas.height, 2, 2)
  }
  lines(c, scale)
  const map = new THREE.CanvasTexture(canvas)
  map.colorSpace = THREE.SRGBColorSpace
  map.anisotropy = 8
  const carpet = new THREE.Mesh(new THREE.PlaneGeometry(L, W), new THREE.MeshStandardMaterial({ map, roughness: 0.95 }))
  carpet.position.set(L / 2, W / 2, 0)
  carpet.receiveShadow = true
  root.add(carpet)
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(60, 50), flat('#22252b'))
  floor.position.set(L / 2, W / 2, -0.02)
  floor.receiveShadow = true
  root.add(floor)
  for (const y of [-0.03, W + 0.03]) {
    box(root, L / 2, y, 0.25, L, 0.03, 0.5, clear)
    box(root, L / 2, y, 0.5, L, 0.05, 0.04, metal)
    box(root, L / 2, y, 0.03, L, 0.05, 0.06, metal)
  }
  for (const a of [0, 1] as const) {
    const x = a ? L + 0.03 : -0.03
    const wall = new THREE.Group()
    box(wall, x, W / 2, 0.45, 0.05, W, 0.9, metal)
    box(wall, x, W / 2, 1.45, 0.02, W, 1.1, clear)
    box(wall, x, W / 2, 2, 0.06, W, 0.06, flat(ALLIANCE_COLORS[a]))
    root.add(wall)
    walls.push(wall)
  }
  return { root, walls }
}

function plainField(pack: GamePack): FieldPicture {
  const { root, walls } = ground(pack, () => {})
  for (const s of pack.solids) box(root, (s.x0 + s.x1) / 2, (s.y0 + s.y1) / 2, (s.z0 + s.z1) / 2, s.x1 - s.x0, s.y1 - s.y0, s.z1 - s.z0, flat(ALLIANCE_COLORS[s.alliance]))
  return { root, walls, update: () => {} }
}

function rebuiltField(pack: GamePack): FieldPicture {
  const { length: L, width: W } = pack
  const { root, walls } = ground(pack, (c, k) => {
    c.fillStyle = '#fff'
    c.fillRect((L / 2) * k - 2.5, 0, 5, W * k)
    for (const a of [0, 1] as const) {
      const [x] = own(a, 4.028, 0)
      c.fillStyle = ALLIANCE_COLORS[a]
      c.fillRect(x * k - 2.5, 0, 5, W * k)
      c.globalAlpha = 0.16
      c.fillRect(a ? x * k : 0, 0, 4.028 * k, W * k)
      c.globalAlpha = 1
    }
  })
  const lights: THREE.MeshStandardMaterial[] = []
  for (const s of pack.solids) {
    const x = (s.x0 + s.x1) / 2
    const y = (s.y0 + s.y1) / 2
    const size = [s.x1 - s.x0, s.y1 - s.y0, s.z1 - s.z0] as const
    const team = flat(ALLIANCE_COLORS[s.alliance])
    if (s.kind === 'post') box(root, x, y, (s.z0 + s.z1) / 2, ...size, team)
    if (s.kind === 'roof') {
      // See-through, so you can follow a robot underneath
      box(root, x, y, s.z1 - 0.06, size[0], size[1], 0.12, flat(ALLIANCE_COLORS[s.alliance], { transparent: true, opacity: 0.4, depthWrite: false }))
      box(root, x, y, s.z0 + 0.02, 0.1, size[1], 0.04, metal)
      box(root, x, y, (s.z0 + s.z1) / 2, 0.04, size[1], size[2] - 0.1, clear)
    }
    if (s.kind === 'upright') box(root, x, y, (s.z0 + s.z1) / 2, ...size, metal)
    if (s.kind === 'tower') {
      box(root, x, y, 0.02, ...size, team)
      for (const z of [0.69, 1.14, 1.6]) {
        const rung = new THREE.Mesh(new THREE.CylinderGeometry(0.021, 0.021, 1.2, 14), metal)
        rung.position.set(own(s.alliance, 1.1, 0)[0], y, z)
        rung.castShadow = true
        root.add(rung)
      }
    }
    if (s.kind === 'hub') {
      const body = box(root, x, y, (HUB_TOP - 0.45) / 2, size[0], size[1], HUB_TOP - 0.45, flat('#8d939a'))
      body.castShadow = true
      // The funnel: a six-sided cone, open at the top
      const funnel = new THREE.Mesh(new THREE.CylinderGeometry(0.61, 0.42, 0.45, 6, 1, true), flat('#4b5058', { side: THREE.DoubleSide }))
      funnel.rotation.x = Math.PI / 2
      funnel.rotation.y = Math.PI / 6
      funnel.position.set(x, y, HUB_TOP - 0.225)
      funnel.castShadow = true
      root.add(funnel)
      // The lit band, which shows whether the hub is on
      const light = new THREE.MeshStandardMaterial({ color: '#333', emissive: ALLIANCE_COLORS[s.alliance], emissiveIntensity: 1 })
      lights[s.alliance] = light
      const band = new THREE.Mesh(new THREE.CylinderGeometry(0.635, 0.635, 0.09, 6, 1, true), light)
      light.side = THREE.DoubleSide
      band.rotation.x = Math.PI / 2
      band.rotation.y = Math.PI / 6
      band.position.set(x, y, HUB_TOP - 0.03)
      root.add(band)
      for (const v of [-0.447, -0.149, 0.149, 0.447]) box(root, own(s.alliance, HUB_U + 0.6, 0)[0], y + v, 0.28, 0.02, 0.24, 0.24, flat('#17181c'))
    }
    if (s.kind === 'net') box(root, x, y, (s.z0 + s.z1) / 2, 0.01, size[1], size[2], clear)
  }
  for (const a of [0, 1] as Alliance[]) {
    for (const side of [0, 1]) {
      const v0 = side ? W / 2 + 0.597 : 1.584
      const v1 = side ? W - 1.584 : W / 2 - 0.597
      const shape = new THREE.Shape([new THREE.Vector2(-BUMP_HALF, 0), new THREE.Vector2(BUMP_HALF, 0), new THREE.Vector2(0, BUMP_TOP)])
      const bump = new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { depth: v1 - v0, bevelEnabled: false }), flat(ALLIANCE_COLORS[a], { roughness: 0.9 }))
      bump.rotation.x = Math.PI / 2
      bump.position.set(own(a, HUB_U, 0)[0], v1, 0.002)
      bump.receiveShadow = true
      root.add(bump)
    }
  }
  // The fuel each human player is holding, on a rack behind the wall
  const racks = ([0, 1] as Alliance[]).map((a) => {
    const rack = new THREE.InstancedMesh(new THREE.SphereGeometry(pack.pieceRadius, 14, 10), flat('#ffd21f'), PER_OUTPOST)
    const m = new THREE.Matrix4()
    for (let k = 0; k < PER_OUTPOST; k++) {
      const row = k % 4
      const deep = Math.floor(k / 4) % 3
      const [x, y] = own(a, -0.16 - deep * 0.16, OUTPOST_V + (row - 1.5) * 0.16)
      rack.setMatrixAt(k, m.makeTranslation(x, y, 0.83 + deep * 0.05 + Math.floor(k / 12) * 0.15))
    }
    rack.castShadow = true
    const [x, y] = own(a, -0.33, OUTPOST_V)
    box(root, x, y, 0.72, 0.54, 0.7, 0.04, metal)
    root.add(rack)
    return rack
  })
  return {
    root,
    walls,
    update(match) {
      lights.forEach((light, a) => {
        light.emissiveIntensity = hubOn(match, a as Alliance) ? 1.6 : 0.03
      })
      for (const rack of racks) rack.count = outpostLeft(match)
    },
  }
}

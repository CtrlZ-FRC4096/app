/** Draws a robot from its design: an automatic body from the numbers, or the design's own shapes. */
import * as THREE from 'three'
import { heightWith, needsFront, type Design, type Part } from '../engine/design.ts'
import { wheelSpots } from '../engine/drivetrain.ts'
import { INCH, wrap } from '../engine/match.ts'
import type { Alliance } from '../engine/pack.ts'

export const ALLIANCE_COLORS = ['#1f6be0', '#d8263a'] as const
const ALUMINUM = '#b9bec4'
const DARK = '#3a3d42'
const CLEAR = '#cfe6ee'
const FUEL = '#ffd21f'
const PILE = 200
/** Inches from the frame to the outside of the bumper. */
const BUMPER = 3.3

/** What the picture needs to know each frame. */
export interface Pose {
  x: number
  y: number
  z: number
  heading: number
  turret: number
  intake: number
  held: number
  climbed: number
  /** How far it leans, in radians, and the way each wheel faces. */
  noseUp: number
  leftUp: number
  steer: number[]
}

const materials = new Map<string, THREE.MeshStandardMaterial>()
function paint(color: string): THREE.MeshStandardMaterial {
  let m = materials.get(color)
  if (!m) {
    const clear = color.toLowerCase() === CLEAR
    const metal = color === ALUMINUM
    m = new THREE.MeshStandardMaterial({ color, roughness: metal ? 0.42 : 0.65, metalness: metal ? 0.5 : 0.05, transparent: clear, opacity: clear ? 0.22 : 1, depthWrite: !clear, side: clear ? THREE.DoubleSide : THREE.FrontSide })
    materials.set(color, m)
  }
  return m
}

const unitBox = new THREE.BoxGeometry(1, 1, 1)
const unitRod = new THREE.CylinderGeometry(0.5, 0.5, 1, 20)
const ball = new THREE.SphereGeometry(0.075, 14, 10)

/** Adds a shape, in inches. A rod points along x, y or z. */
function add(to: THREE.Object3D, shape: 'box' | 'x' | 'y' | 'z', at: number[], size: number[], color: string, tilt = 0): THREE.Mesh {
  const mesh = new THREE.Mesh(shape === 'box' ? unitBox : unitRod, paint(color))
  const holder = new THREE.Group()
  holder.position.set(at[0], at[1], at[2])
  holder.rotation.y = (tilt * Math.PI) / 180
  if (shape === 'box') mesh.scale.set(size[0], size[1], size[2])
  else {
    // The cylinder is drawn along its own y, so turn it to point the right way.
    mesh.scale.set(size[0], size[2], size[1])
    if (shape === 'x') mesh.rotation.z = -Math.PI / 2
    if (shape === 'z') mesh.rotation.x = Math.PI / 2
  }
  mesh.castShadow = color.toLowerCase() !== CLEAR
  mesh.receiveShadow = true
  holder.add(mesh)
  to.add(holder)
  return mesh
}

export class RobotPicture {
  root = new THREE.Group()
  private design: Design
  private intakes: { group: THREE.Group; way: number }[] = []
  /** One, or two side by side. Custom bodies use the first. */
  private turrets: THREE.Group[] = [new THREE.Group()]
  /** The top of a hopper that expands. */
  private lid = new THREE.Group()
  /** Where each piece sits in the hopper, and how the whole pile is leaning. */
  private spots: THREE.Vector3[] = []
  /** The same with the front of the hopper slid out. */
  private spread: THREE.Vector3[] = []
  private lean = { x: 0, y: 0, vx: 0, vy: 0 }
  private was = { x: 0, y: 0, vx: 0, vy: 0, fresh: true }
  private climber = new THREE.Group()
  /** What spins about the robot's middle to feed the shooter. */
  private rotor = new THREE.Group()
  private wheels: THREE.Mesh[] = []
  private spokes: [number, number][]
  private spinners: THREE.Mesh[] = []
  private fuel: THREE.InstancedMesh
  private name: THREE.Sprite | null = null

  constructor(design: Design, alliance: Alliance, label?: string) {
    this.design = design
    // Everything below is in inches; this turns it into metres.
    const body = new THREE.Group()
    body.scale.setScalar(INCH)
    this.root.add(body)
    const { length: L, width: W } = design
    const bumper = ALLIANCE_COLORS[alliance]
    for (const s of [-1, 1]) {
      add(body, 'box', [s * (L / 2 + 1.65), 0, 5], [3.3, W + 6.6, 5], bumper)
      add(body, 'box', [0, s * (W / 2 + 1.65), 5], [L, 3.3, 5], bumper)
    }
    this.spokes = wheelSpots(design)
    for (const [x, y] of this.spokes) {
      this.wheels.push(add(body, 'y', [x / INCH, y / INCH, 2], [4, 4, 1.5], DARK))
      add(body, 'z', [x / INCH, y / INCH, 7], [2.4, 2.4, 4], DARK)
    }
    // Turn first, then lean.
    this.root.rotation.order = 'ZYX'
    if (design.shooter.kind === 'turret' && design.shooter.turrets === 2 && design.parts.length === 0) this.turrets.push(new THREE.Group())
    body.add(...this.turrets, this.climber, this.lid, this.rotor)
    for (const way of design.intake.sides === 'both' ? [1, -1] : [1]) {
      const group = new THREE.Group()
      body.add(group)
      this.intakes.push({ group, way })
    }
    if (design.parts.length > 0) this.customBody(body, design.parts)
    else this.automaticBody(body)

    this.fuel = new THREE.InstancedMesh(ball, paint(FUEL), PILE)
    this.fuel.castShadow = true
    this.fuel.frustumCulled = false
    this.stackFuel()
    this.root.add(this.fuel)
    if (label) this.root.add((this.name = nameTag(label, bumper)))
  }

  private customBody(body: THREE.Group, parts: Part[]) {
    for (const p of parts) {
      const to = p.moves === 'intake' ? this.intakes[0].group : p.moves === 'turret' ? this.turrets[0] : p.moves === 'climber' ? this.climber : p.moves === 'rotor' ? this.rotor : body
      add(to, p.shape === 'box' ? 'box' : p.axis, p.at, p.size, p.color, p.tilt)
    }
  }

  private automaticBody(body: THREE.Group) {
    const { length: L, width: W, height: H, color, shooter, intake, climb } = this.design
    // Frame and belly
    for (const s of [-1, 1]) {
      add(body, 'box', [0, s * (W / 2 - 0.5), 4], [L, 1, 2], ALUMINUM)
      add(body, 'box', [s * (L / 2 - 0.5), 0, 4], [1, W - 2, 2], ALUMINUM)
    }
    add(body, 'box', [0, 0, 3.2], [L - 2, W - 2, 0.2], ALUMINUM)
    // Hopper: corner posts, a top rail and clear walls
    const back = -L / 2 + 1
    const front = L / 2 - 6
    const top = shooter.kind === 'turret' ? H - 7 : H - 1
    const mid = (back + front) / 2
    for (const s of [-1, 1]) {
      const y = s * (W / 2 - 1)
      for (const x of [back, front]) add(body, 'box', [x, y, (5 + top) / 2], [1, 1, top - 5], ALUMINUM)
      add(body, 'box', [mid, y, top], [front - back, 1, 1], ALUMINUM)
      add(body, 'box', [mid, y, (6 + top) / 2], [front - back, 0.15, top - 6], CLEAR)
      const brace = Math.hypot(front - back, top - 6)
      add(body, 'box', [mid, y - s * 0.4, (6 + top) / 2], [brace, 0.5, 0.7], ALUMINUM, (Math.atan2(top - 6, front - back) * 180) / Math.PI)
    }
    add(body, 'box', [back, 0, (6 + top) / 2], [0.15, W - 2, top - 6], CLEAR)
    // The front of a hopper that slides out with the intake: three clear walls, just inside the fixed ones
    if (intake.hopper) {
      const long = Math.min(L - 3, intake.reach + BUMPER + 1)
      const x = L / 2 - 0.5
      const tall = top - 9.5
      for (const { group, way } of this.intakes) {
        add(group, 'box', [way * x, 0, top - tall / 2], [0.2, W - 3, tall], CLEAR)
        add(group, 'box', [way * x, 0, top], [0.8, W - 3, 0.8], color)
        for (const s of [-1, 1]) {
          add(group, 'box', [way * (x - long / 2), s * (W / 2 - 1.6), top - tall / 2], [long, 0.2, tall], CLEAR)
          add(group, 'box', [way * (x - long / 2), s * (W / 2 - 1.6), top], [long, 0.8, 0.8], color)
        }
      }
    }
    // The part of the hopper that goes up: a clear ring inside the fixed one
    if (this.design.expands > 0) {
      const tall = Math.min(top - 6, this.design.expands + 1)
      const z = top - tall / 2 - 0.6
      for (const s of [-1, 1]) {
        const y = s * (W / 2 - 2)
        add(this.lid, 'box', [mid, y, z], [front - back - 2, 0.15, tall], CLEAR)
        add(this.lid, 'box', [mid, y, top - 0.6], [front - back - 2, 0.8, 0.8], color)
        add(this.lid, 'box', [mid + s * ((front - back) / 2 - 1), 0, z], [0.15, W - 4, tall], CLEAR)
        add(this.lid, 'box', [mid + s * ((front - back) / 2 - 1), 0, top - 0.6], [0.8, W - 4, 0.8], color)
      }
    }
    // Shooter
    const way = shooter.faces === 'back' && shooter.kind === 'fixed' ? -1 : 1
    if (shooter.kind === 'turret') {
      this.turrets.forEach((t, k) => {
        // Two have to be smaller to fit side by side.
        const n = this.turrets.length === 2 ? 0.82 : 1
        t.position.y = this.turrets.length === 2 ? (k ? 6 : -6) : 0
        add(t, 'z', [0, 0, H - 6.4], [13 * n, 13 * n, 0.7], ALUMINUM)
        for (const s of [-1, 1]) add(t, 'box', [0.5, s * 4 * n, H - 3.2], [8 * n, 0.4, 6], ALUMINUM)
        this.spinners.push(add(t, 'y', [-1, 0, H - 3.4], [4, 4, 7 * n], color))
        add(t, 'y', [3 * n, 0, H - 1.4], [2, 2, 7 * n], color)
        add(t, 'box', [3.5 * n, 0, H - 4.6], [2, 3, 1.4], DARK)
      })
    } else {
      const x = way < 0 ? back + 3 : front - 1
      const wide = Math.max(10, Math.min(W - 3, intake.width))
      for (const s of [-1, 1]) add(body, 'box', [x, s * (wide / 2 + 0.6), H - 4], [8, 0.4, 7.6], ALUMINUM)
      this.spinners.push(add(body, 'y', [x, 0, H - 5], [4, 4, wide], color))
      add(body, 'y', [x + way * 3, 0, H - 1.5], [2, 2, wide], color)
    }
    // Intake: side arms and two rollers, folded against the front
    for (const { group, way: side } of this.intakes) {
      const x = side * (L / 2 - 2)
      for (const s of [-1, 1]) {
        add(group, 'box', [x - side * 3, s * (intake.width / 2 + 0.4), 8.5], [13, 0.4, 3], ALUMINUM)
      }
      this.spinners.push(add(group, 'y', [x + side * 3, 0, 8.5], [2.2, 2.2, intake.width], color))
      this.spinners.push(add(group, 'y', [x, 0, 9], [1.8, 1.8, intake.width], color))
      add(group, 'box', [x - side * 2, intake.width / 2 - 2, 10.6], [2.4, 3, 2.4], DARK)
    }
    // Climber: two posts that go up, with hooks
    if (climb.level > 0) {
      for (const s of [-1, 1]) {
        const y = s * (W / 2 - 2.6)
        add(body, 'box', [2, y, H / 2 + 2], [2, 1.5, H - 6], ALUMINUM)
        add(this.climber, 'box', [2, y, H / 2 + 2], [1.4, 1, H - 6], DARK)
        add(this.climber, 'box', [3.4, y, H - 1.4], [3.6, 0.6, 0.8], color)
        add(this.climber, 'box', [4.9, y, H - 2.2], [0.8, 0.6, 1.6], color)
      }
    }
  }

  /** Where the next piece lands on the pile, in metres from the robot's middle. */
  pileTop(held: number, intake: number): THREE.Vector3 {
    const i = Math.max(0, Math.min(PILE - 1, held - 1))
    return this.spots[i].clone().lerp(this.spread[i], intake)
  }

  /** Piles fuel in the hopper, layer by layer. The same pile every time, so it doesn't jump around. */
  private stackFuel() {
    const { length: L, width: W, intake } = this.design
    const step = 6.05 * INCH
    const nx = Math.max(1, Math.floor(((L - 6) * INCH) / step))
    const ny = Math.max(1, Math.floor(((W - 2) * INCH) / step))
    const edge = ((nx / 2) * step) / INCH - 2
    const more = intake.hopper ? Math.max(0, Math.floor((L / 2 + BUMPER + intake.reach - edge) / 6.05)) : 0
    // With the hopper in, everything is inside the frame. Out, each layer spreads over the bumper too.
    const place = (i: number, columns: number) => {
      const layer = Math.floor(i / (columns * ny))
      const k = i % (columns * ny)
      const shift = layer % 2 ? step * 0.25 : -step * 0.25
      const column = k % columns
      const x = (column - (nx - 1) / 2) * step - 2 * INCH + shift
      const y = (Math.floor(k / columns) - (ny - 1) / 2) * step - shift * 0.6
      return new THREE.Vector3(x, y, ((column < nx ? 6.6 : 10.6) + layer * 6.05 * 0.82) * INCH)
    }
    for (let i = 0; i < PILE; i++) {
      this.spots.push(place(i, nx))
      this.spread.push(place(i, nx + more))
    }
  }

  /** Leans the pile the way the fuel gets thrown when the robot speeds up, stops or gets hit. The top moves most. */
  private slosh(p: Pose, dt: number) {
    const { was, lean } = this
    if (dt > 0) {
      const vx = (p.x - was.x) / dt
      const vy = (p.y - was.y) / dt
      if (!was.fresh && Math.hypot(vx, vy) < 12) {
        const ax = (vx - was.vx) / dt
        const ay = (vy - was.vy) / dt
        const c = Math.cos(p.heading)
        const s = Math.sin(p.heading)
        const push = (a: number) => Math.max(-18, Math.min(18, a))
        lean.vx += (-push(ax * c + ay * s) * 0.9 - lean.x * 160 - lean.vx * 11) * dt
        lean.vy += (-push(-ax * s + ay * c) * 0.9 - lean.y * 160 - lean.vy * 11) * dt
        lean.x = Math.max(-0.07, Math.min(0.07, lean.x + lean.vx * dt))
        lean.y = Math.max(-0.07, Math.min(0.07, lean.y + lean.vy * dt))
      }
      Object.assign(was, { x: p.x, y: p.y, vx, vy, fresh: false })
    }
    const m = new THREE.Matrix4()
    const at = new THREE.Vector3()
    const count = Math.min(PILE, p.held)
    for (let i = 0; i < count; i++) {
      at.lerpVectors(this.spots[i], this.spread[i], p.intake)
      const k = Math.min(1.4, (at.z - 0.1) * 3.2)
      this.fuel.setMatrixAt(i, m.makeTranslation(at.x + lean.x * k, at.y + lean.y * k, at.z))
    }
    this.fuel.count = count
    this.fuel.instanceMatrix.needsUpdate = true
  }

  update(p: Pose, dt: number, busy: boolean) {
    // Each wheel faces its own way, and rolls as far as it moved that way.
    const c = Math.cos(p.heading)
    const s = Math.sin(p.heading)
    const dx = p.x - this.root.position.x
    const dy = p.y - this.root.position.y
    const turned = wrap(p.heading - this.root.rotation.z)
    this.wheels.forEach((w, k) => {
      const [x, y] = this.spokes[k]
      w.parent!.rotation.z = p.steer[k]
      w.rotation.y += ((dx * c + dy * s - turned * y) * Math.cos(p.steer[k]) + (-dx * s + dy * c + turned * x) * Math.sin(p.steer[k])) / (2 * INCH)
    })
    this.root.position.set(p.x, p.y, p.z)
    this.root.rotation.set(p.leftUp, -p.noseUp, p.heading)
    for (const t of this.turrets) t.rotation.z = this.design.shooter.kind === 'turret' ? p.turret : 0
    const up = heightWith(this.design, p.held) - this.design.height
    this.lid.position.z += (up - this.lid.position.z) * Math.min(1, dt * 8)
    for (const { group, way } of this.intakes) {
      if (this.design.intake.hopper) {
        // Straight out, walls and all
        group.position.x = way * p.intake * (BUMPER + this.design.intake.reach)
        continue
      }
      // Out over the bumper, then down in front of it
      group.position.x = way * p.intake * (4 + this.design.intake.reach * 0.35)
      group.position.z = -Math.max(0, p.intake - 0.5) * 2 * 4
    }
    this.climber.position.z = Math.min(1, p.climbed * 3) * 14
    if (busy || (p.intake > 0.5 && !needsFront(this.design, p.held))) this.rotor.rotation.z -= dt * (busy ? 13 : 4)
    if (p.intake > 0.5 || busy) for (const s of this.spinners) s.rotation.y += dt * 25
    this.slosh(p, dt)
    if (this.name) this.name.position.z = this.design.height * INCH + 0.28
  }

  dispose() {
    this.fuel.dispose()
    this.name?.material.map?.dispose()
    this.name?.material.dispose()
  }
}

function nameTag(text: string, color: string): THREE.Sprite {
  const canvas = document.createElement('canvas')
  const c = canvas.getContext('2d')!
  const font = '600 40px Barlow, system-ui, sans-serif'
  c.font = font
  canvas.width = Math.ceil(c.measureText(text).width) + 36
  canvas.height = 58
  c.font = font
  c.fillStyle = color
  c.beginPath()
  c.roundRect(0, 0, canvas.width, canvas.height, 14)
  c.fill()
  c.fillStyle = '#fff'
  c.textBaseline = 'middle'
  c.fillText(text, 18, 31)
  const map = new THREE.CanvasTexture(canvas)
  map.colorSpace = THREE.SRGBColorSpace
  const tag = new THREE.Sprite(new THREE.SpriteMaterial({ map, depthTest: false, transparent: true }))
  tag.scale.set((canvas.width / canvas.height) * 0.17, 0.17, 1)
  tag.renderOrder = 5
  return tag
}

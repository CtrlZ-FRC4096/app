/** The 3D picture of a match. */
import * as THREE from 'three'
import { needsFront, type Design } from '../engine/design.ts'
import type { Session } from './session.ts'
import { drawField, type FieldPicture } from './field.ts'
import { RobotPicture } from './robot.ts'

/** A piece that has just left the field, on its way into a robot or down into a goal. */
interface Leaving {
  at: THREE.Vector3
  speed: THREE.Vector3
  /** Which robot picked it up, or -1. */
  robot: number
  age: number
}
/** Seconds from the intake to the hopper, and falling out of sight in a goal. */
const INTO_ROBOT = 0.28
const INTO_GOAL = 0.4

export const CAMERAS = ['Follow', 'Driver station', 'Overhead'] as const

const UP = new THREE.Vector3(0, 0, 1)
const still = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches

export class Scene {
  camera = 0
  /** The way the camera looks across the field, for the controls. */
  facing = 0
  private renderer: THREE.WebGLRenderer
  private scene = new THREE.Scene()
  private eye = new THREE.PerspectiveCamera(52, 1, 0.05, 70)
  private look = new THREE.Vector3()
  private field: FieldPicture | null = null
  private robots: RobotPicture[] = []
  private pieces: THREE.InstancedMesh | null = null
  private seen = new Float32Array(0)
  private leaving: Leaving[] = []
  private number = -1
  private settled = false
  private sun = new THREE.DirectionalLight('#fff4e2', 2.7)
  private m = new THREE.Matrix4()

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' })
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap
    this.scene.background = new THREE.Color('#15171b')
    this.scene.fog = new THREE.Fog('#15171b', 18, 38)
    this.eye.up.set(0, 0, 1)
    this.scene.add(new THREE.HemisphereLight('#ffffff', '#6a6560', 2.2), this.sun, this.sun.target)
  }

  private start(session: Session) {
    const { pack, lineup } = session
    if (!pack) return
    this.clear()
    this.number = session.number
    this.settled = false
    this.field = drawField(pack)
    this.scene.add(this.field.root)
    const { length: L, width: W } = pack
    this.sun.position.set(L / 2 - 3, W / 2 - 5, 12)
    this.sun.target.position.set(L / 2, W / 2, 0)
    this.sun.castShadow = true
    this.sun.shadow.mapSize.set(2048, 2048)
    Object.assign(this.sun.shadow.camera, { left: -10, right: 10, top: 7.5, bottom: -7.5, near: 2, far: 24 })
    this.sun.shadow.camera.updateProjectionMatrix()
    this.sun.shadow.bias = -0.0006
    this.sun.shadow.normalBias = 0.02
    this.robots = lineup.map((r, k) => new RobotPicture(r.design, r.alliance, k === session.mine ? undefined : r.driver))
    for (const r of this.robots) this.scene.add(r.root)
    this.pieces = new THREE.InstancedMesh(new THREE.SphereGeometry(pack.pieceRadius, 14, 10), new THREE.MeshStandardMaterial({ color: '#ffd21f', roughness: 0.75 }), pack.pieceCount * 2)
    this.pieces.castShadow = this.pieces.receiveShadow = true
    this.pieces.frustumCulled = false
    this.scene.add(this.pieces)
    this.seen = new Float32Array(pack.pieceCount * 3).fill(-1)
    this.leaving = []
  }

  draw(session: Session, dt: number) {
    const { pack, match } = session
    if (!pack || !match) return
    if (session.number !== this.number) this.start(session)
    const at = session.pieces
    let shown = 0
    for (let i = 0; i < at.length; i += 3) {
      if (at[i + 2] < 0) {
        if (this.seen[i + 2] >= 0) this.follow(session, i)
      } else {
        this.pieces!.setMatrixAt(shown++, this.m.makeTranslation(at[i], at[i + 1], at[i + 2]))
      }
      for (let j = 0; j < 3; j++) this.seen[i + j] = at[i + j]
    }
    const coming = this.robots.map(() => 0)
    this.leaving = this.leaving.filter((p) => (p.age += dt) < (p.robot < 0 ? INTO_GOAL : INTO_ROBOT))
    for (const p of this.leaving) {
      if (p.robot < 0) {
        p.speed.z -= 9.8 * dt
        p.at.addScaledVector(p.speed, dt)
        this.m.makeTranslation(p.at.x, p.at.y, p.at.z)
      } else {
        // Up over the bumper, then back and down onto the pile.
        const pose = session.poses[p.robot]
        const f = p.age / INTO_ROBOT
        const top = this.robots[p.robot].pileTop(pose.held - coming[p.robot]++, pose.intake)
        const to = top.applyAxisAngle(UP, pose.heading).add(new THREE.Vector3(pose.x, pose.y, pose.z))
        to.lerpVectors(p.at, to, f)
        this.m.makeTranslation(to.x, to.y, to.z + Math.sin(f * Math.PI) * 0.22)
      }
      this.pieces!.setMatrixAt(shown++, this.m)
    }
    session.poses.forEach((p, k) => this.robots[k]?.update({ ...p, held: Math.max(0, p.held - coming[k]) }, dt, session.firing[k]))
    this.pieces!.count = shown
    this.pieces!.instanceMatrix.needsUpdate = true
    this.field!.update(match)
    this.aim(session, dt)
    this.resize()
    this.renderer.render(this.scene, this.eye)
  }

  /** Keeps showing a piece for a moment after it leaves the field, so it goes somewhere instead of vanishing. */
  private follow(session: Session, i: number) {
    const at = new THREE.Vector3(this.seen[i], this.seen[i + 1], this.seen[i + 2])
    let robot = -1
    if (at.z < 0.6) {
      let best = 1.2
      session.poses.forEach((p, k) => {
        const d = Math.hypot(p.x - at.x, p.y - at.y)
        if (d < best) [best, robot] = [d, k]
      })
      if (robot < 0) return
    }
    this.leaving.push({ at, speed: new THREE.Vector3(0, 0, -2.5), robot, age: 0 })
  }

  private aim(session: Session, dt: number) {
    const { pack, lineup, mine, poses } = session
    const { length: L, width: W } = pack!
    const side = mine >= 0 && lineup[mine].alliance === 1 ? -1 : 1
    this.facing = side > 0 ? 0 : Math.PI
    // Don't look through our own wall.
    this.field!.walls.forEach((wall, a) => (wall.visible = a !== (side > 0 ? 0 : 1)))
    const me = poses[mine]
    const mode = me ? this.camera : Math.max(1, this.camera)
    const eye = new THREE.Vector3()
    const look = new THREE.Vector3()
    if (mode === 0) {
      eye.set(me.x - side * 3.4, me.y + (W / 2 - me.y) * 0.12, 2.5)
      look.set(me.x + side * 1.6, me.y, 0.35)
    } else if (mode === 1) {
      eye.set(side > 0 ? -2.6 : L + 2.6, W / 2, 3.6)
      look.set(me ? L / 2 + (me.x - L / 2) * 0.35 : L / 2, me ? W / 2 + (me.y - W / 2) * 0.35 : W / 2, 0.2)
    } else {
      // High enough to fit the field, whatever the shape of the window.
      const half = Math.tan((this.eye.fov * Math.PI) / 360)
      eye.set(L / 2 - side * 0.01, W / 2, Math.max((L / 2 + 0.9) / half, (W / 2 + 0.6) / (half * this.eye.aspect)))
      look.set(L / 2, W / 2, 0)
    }
    const k = this.settled && !still() ? 1 - Math.exp(-dt * 7) : 1
    this.settled = true
    this.eye.position.lerp(eye, k)
    this.look.lerp(look, k)
    this.eye.lookAt(this.look)
  }

  private resize() {
    const { clientWidth: w, clientHeight: h } = this.renderer.domElement
    const ratio = Math.min(window.devicePixelRatio, 2)
    if (this.renderer.domElement.width === Math.floor(w * ratio) && this.renderer.domElement.height === Math.floor(h * ratio)) return
    this.renderer.setPixelRatio(ratio)
    this.renderer.setSize(w, h, false)
    this.eye.aspect = w / Math.max(1, h)
    // Narrow windows see a taller slice, so the robot isn't cramped.
    this.eye.fov = this.eye.aspect < 1 ? 68 : 52
    this.eye.updateProjectionMatrix()
  }

  private clear() {
    if (this.field) {
      this.scene.remove(this.field.root)
      freeUp(this.field.root)
    }
    for (const r of this.robots) {
      this.scene.remove(r.root)
      r.dispose()
    }
    if (this.pieces) {
      this.scene.remove(this.pieces)
      this.pieces.dispose()
    }
  }

  dispose() {
    this.clear()
    this.renderer.dispose()
  }
}

function freeUp(root: THREE.Object3D) {
  root.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return
    o.geometry.dispose()
    for (const m of [o.material].flat() as THREE.MeshStandardMaterial[]) m.map?.dispose()
  })
}

/** One robot on its own, turning slowly, for the Robots page. */
export class Turntable {
  private renderer: THREE.WebGLRenderer
  private scene = new THREE.Scene()
  private eye = new THREE.PerspectiveCamera(32, 1, 0.05, 20)
  private robot: RobotPicture | null = null
  private design: Design | null = null
  private turn = 0.6
  private time = 0
  private frame = 0
  private last = 0

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true })
    this.renderer.shadowMap.enabled = true
    this.eye.up.set(0, 0, 1)
    const sun = new THREE.DirectionalLight('#fff4e2', 2.6)
    sun.position.set(2, -2, 4)
    sun.castShadow = true
    Object.assign(sun.shadow.camera, { left: -1.2, right: 1.2, top: 1.2, bottom: -1.2 })
    const floor = new THREE.Mesh(new THREE.CircleGeometry(0.95, 64), new THREE.MeshStandardMaterial({ color: '#767c84', roughness: 0.95 }))
    floor.receiveShadow = true
    this.scene.add(new THREE.HemisphereLight('#fff', '#667', 1.9), sun, floor)
    const loop = (now: number) => {
      this.frame = requestAnimationFrame(loop)
      const dt = Math.min(0.05, (now - this.last) / 1000)
      this.last = now
      this.draw(dt)
    }
    this.frame = requestAnimationFrame(loop)
  }

  show(design: Design) {
    if (this.robot) {
      this.scene.remove(this.robot.root)
      this.robot.dispose()
    }
    this.design = design
    this.robot = new RobotPicture(design, 0)
    this.scene.add(this.robot.root)
  }

  private draw(dt: number) {
    if (!this.robot) return
    if (!still()) {
      this.turn += dt * 0.4
      this.time += dt
    }
    // Slide the intake out and back, and look left and right.
    const out = Math.max(0, Math.min(1, Math.sin(this.time * 0.9) * 2))
    const { capacity, shooter } = this.design!
    const swing = Math.min(1, (shooter.turretRange * Math.PI) / 360)
    // Fill it all the way up and empty it, so you can see how much it holds.
    const fill = Math.max(0, Math.min(1, 0.65 - Math.cos(this.time * 0.6)))
    const held = Math.round(capacity * fill)
    this.robot.update({ x: 0, y: 0, z: 0, heading: this.turn, turret: (shooter.faces === 'back' ? Math.PI : 0) + Math.sin(this.time * 0.6) * swing, intake: needsFront(this.design!, held) ? 1 : out, held, climbed: Math.max(0, -Math.sin(this.time * 0.45) - 0.6), noseUp: 0, leftUp: 0, steer: [0, 0, 0, 0] }, dt, false)
    const canvas = this.renderer.domElement
    const ratio = Math.min(window.devicePixelRatio, 2)
    if (canvas.width !== Math.floor(canvas.clientWidth * ratio)) {
      this.renderer.setPixelRatio(ratio)
      this.renderer.setSize(canvas.clientWidth, canvas.clientHeight, false)
      this.eye.aspect = canvas.clientWidth / Math.max(1, canvas.clientHeight)
      this.eye.updateProjectionMatrix()
    }
    const far = this.eye.aspect < 1.4 ? 3.4 : 2.7
    this.eye.position.set(far * 0.86, 0, far * 0.5)
    this.eye.lookAt(0, 0, 0.18)
    this.renderer.render(this.scene, this.eye)
  }

  dispose() {
    cancelAnimationFrame(this.frame)
    this.robot?.dispose()
    this.renderer.dispose()
  }
}

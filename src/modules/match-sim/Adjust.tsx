/** Sliders for a robot's numbers: a few that matter most for its type, or all of them. */
import { useState } from 'react'
import { Pick } from '../../core/ui'
import { ROLES, getNumber, openFuel, rangeOf, setNumber, type Archetype, type Design, type NumberField } from './engine/design.ts'

/** What to call each number, its unit, and how big a step is. */
const FIELDS: Record<NumberField, [string, string, number]> = {
  capacity: ['Fuel it holds', '', 1],
  expands: ['Hopper rises', 'in', 0.5],
  preload: ['Starts with', 'fuel', 1],
  'intake.width': ['Intake width', 'in', 1],
  'intake.reach': ['Intake reach', 'in', 0.5],
  'intake.perSecond': ['Picks up', 'a second', 1],
  'intake.deploy': ['Intake comes out in', 's', 0.05],
  'shooter.perSecond': ['Shoots', 'a second', 1],
  'shooter.minRange': ['Closest shot', 'm', 0.1],
  'shooter.maxRange': ['Farthest shot', 'm', 0.1],
  'shooter.spread': ['Shot spread', '°', 0.1],
  'shooter.spinUp': ['Shooter spin-up', 's', 0.1],
  'shooter.turrets': ['Turrets', '', 1],
  'shooter.turretSpeed': ['Turret speed', '°/s', 10],
  'shooter.turretRange': ['Turret turns through', '°', 10],
  speed: ['Top speed', 'm/s', 0.1],
  accel: ['Acceleration', 'm/s²', 0.5],
  turnSpeed: ['Turning speed', '°/s', 15],
  length: ['Frame length', 'in', 0.5],
  width: ['Frame width', 'in', 0.5],
  height: ['Height', 'in', 0.5],
  weight: ['Weight', 'lb', 1],
  'climb.level': ['Climb level', '', 1],
  'climb.seconds': ['Climb time', 's', 0.5],
}
const TURRET: NumberField[] = ['shooter.turrets', 'shooter.turretSpeed', 'shooter.turretRange']

const GROUPS: { title: string; fields: NumberField[] }[] = [
  { title: 'Fuel', fields: ['capacity', 'expands', 'preload', 'intake.width', 'intake.reach', 'intake.perSecond', 'intake.deploy'] },
  { title: 'Shooter', fields: ['shooter.perSecond', 'shooter.minRange', 'shooter.maxRange', 'shooter.spread', 'shooter.spinUp', ...TURRET] },
  { title: 'Drive', fields: ['speed', 'accel', 'turnSpeed'] },
  { title: 'Size', fields: ['length', 'width', 'height', 'weight'] },
  { title: 'Climb', fields: ['climb.level', 'climb.seconds'] },
]

/** The numbers worth trying first on each type, after the four that matter on all of them. */
const FIRST: NumberField[] = ['capacity', 'intake.perSecond', 'shooter.perSecond', 'speed']
const THEN: Record<Archetype, NumberField[]> = {
  'Turret shooter': ['shooter.maxRange', 'shooter.turretSpeed', 'shooter.turretRange', 'climb.level'],
  'Wide dumper': ['intake.reach', 'intake.width', 'shooter.spread', 'shooter.spinUp'],
  'Fixed shooter': ['turnSpeed', 'shooter.maxRange', 'shooter.spread', 'climb.level'],
  Shuttle: ['shooter.maxRange', 'shooter.spread', 'intake.width', 'accel'],
  Climber: ['climb.level', 'climb.seconds', 'shooter.maxRange', 'weight'],
  'Double turret': ['shooter.turrets', 'shooter.turretSpeed', 'shooter.turretRange', 'shooter.spinUp'],
  'Long-range turret': ['shooter.maxRange', 'shooter.minRange', 'shooter.spread', 'shooter.spinUp'],
  'Turret feeder': ['shooter.maxRange', 'shooter.spread', 'shooter.turretSpeed', 'intake.width'],
  'Low dumper': ['height', 'intake.width', 'shooter.spread', 'shooter.spinUp'],
  'Expanding hopper': ['expands', 'height', 'shooter.spinUp', 'intake.width'],
  'Fast cycler': ['accel', 'turnSpeed', 'intake.deploy', 'shooter.spinUp'],
  Defender: ['weight', 'accel', 'turnSpeed', 'height'],
  'Home scorer': ['shooter.maxRange', 'shooter.turretSpeed', 'intake.width', 'climb.level'],
  'All-rounder': ['shooter.maxRange', 'climb.level', 'climb.seconds', 'height'],
  'Dye rotor': ['intake.reach', 'shooter.maxRange', 'shooter.turretSpeed', 'shooter.spinUp'],
  'Simple shooter': ['shooter.maxRange', 'shooter.spread', 'intake.width', 'shooter.spinUp'],
}

interface Props {
  design: Design
  onChange: (design: Design) => void
}

export function QuickAdjust(props: Props) {
  return (
    <div className="ms-sliders">
      {[...FIRST, ...THEN[props.design.archetype]].map((field) => <Slider key={field} field={field} {...props} />)}
    </div>
  )
}

export function AdjustAll(props: Props) {
  const { design: d, onChange } = props
  const { shooter, intake } = d
  return GROUPS.map((group) => (
    <fieldset key={group.title}>
      <legend>{group.title}</legend>
      <div className="ms-sliders">
        {group.fields.filter((f) => shooter.kind === 'turret' || !TURRET.includes(f)).map((field) => <Slider key={field} field={field} {...props} />)}
      </div>
      <div className="ms-picks">
        {group.title === 'Fuel' && (
          <>
            <Choice label="Picks up from" options={['front', 'both']} value={intake.sides} onChange={(sides) => onChange({ ...d, intake: { ...intake, sides } })} />
            <Choice label="Hopper slides out with the intake" options={['Yes', 'No']} value={intake.hopper ? 'Yes' : 'No'} onChange={(v) => onChange({ ...d, intake: { ...intake, hopper: v === 'Yes' } })} />
          </>
        )}
        {group.title === 'Shooter' && (
          <>
            <Choice label="Aims with" options={['turret', 'fixed']} value={shooter.kind} onChange={(kind) => onChange({ ...d, shooter: { ...shooter, kind } })} />
            <Choice label={shooter.kind === 'fixed' ? 'Shoots out the' : 'Turret faces the'} options={['front', 'back']} value={shooter.faces} onChange={(faces) => onChange({ ...d, shooter: { ...shooter, faces } })} />
            <Choice label="Shoots while driving" options={['Yes', 'No']} value={shooter.moving ? 'Yes' : 'No'} onChange={(v) => onChange({ ...d, shooter: { ...shooter, moving: v === 'Yes' } })} />
          </>
        )}
        {group.title === 'Drive' && (
          <>
            <Choice label="Crosses the bump" options={['Yes', 'No']} value={d.bump ? 'Yes' : 'No'} onChange={(v) => onChange({ ...d, bump: v === 'Yes' })} />
            <Choice label="A bot uses it to" options={[...ROLES]} value={d.role} onChange={(role) => onChange({ ...d, role })} />
          </>
        )}
      </div>
    </fieldset>
  ))
}

function Choice<T extends string>(props: { label: string; options: T[]; value: T; onChange: (value: T) => void }) {
  return <div className="field">{props.label}<Pick {...props} /></div>
}

function Slider(props: Props & { field: NumberField }) {
  const { design, field, onChange } = props
  const [label, unit, step] = FIELDS[field]
  const [lo, hi] = rangeOf(design, field)
  const value = getNumber(design, field)
  // What's being typed, until it's finished: a half-typed number shouldn't change the robot.
  const [typing, setTyping] = useState<string | null>(null)
  const finish = () => {
    if (typing !== null && typing.trim() !== '' && Number.isFinite(Number(typing))) onChange(setNumber(design, field, Math.round(Number(typing) / step) * step))
    setTyping(null)
  }
  return (
    <div className="ms-slider">
      <span id={`ms-l-${field}`}>{label}</span>
      <span className="ms-value">
        <input
          className="input"
          inputMode="decimal"
          aria-labelledby={`ms-l-${field}`}
          value={typing ?? String(value)}
          onChange={(e) => setTyping(e.target.value)}
          onBlur={finish}
          onKeyDown={(e) => { if (e.key === 'Enter') finish() }}
        />
        {unit}
      </span>
      <input type="range" aria-labelledby={`ms-l-${field}`} min={lo} max={hi} step={step} value={value} onChange={(e) => onChange(setNumber(design, field, e.target.valueAsNumber))} />
      {field === 'capacity' && value > openFuel(design) && <span className="ms-hint">About {openFuel(design)} would really fit{design.intake.hopper ? '' : ', or more if the hopper slides out with the intake'}.</span>}
    </div>
  )
}

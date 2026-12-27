import { Fragment, useEffect, useRef, useState, type FormEvent } from 'react'
import { plural, shortDate } from '../../core/format'
import { useMemberNames, useMembers } from '../../core/members'
import { useSession } from '../../core/session'
import { toast } from '../../core/toast'
import { Callout, InView, PageHead, Panel, Pick, Pill, Stepper } from '../../core/ui'
import {
  PART_FILTERS, addPart, addRobot, addSystem, applyOnshapeImport, canEditRobotsAndParts, changePart, changeSystem, filterParts, getOnshapeBom, kindChangeWarning, kindLabel, makeRobotFirst,
  nextPartNumber, numberParts, partCountText, partNumberPrefix, partsForOnshape, partsWithoutTeamNumber, removePart, removeSystem, renameRobot, shelfText, shortageFor, shortages, toOrder, toOrderCsv, useParts, useRobotParts, useRobots, useSystems,
  systemsTable, useCounters, writePartNumbersToOnshape,
  type Shortage, type VendorOrder,
  type BomSystem, type Part, type PartFilter, type PartKind, type Robot,
} from './data'
import {
  MACHINES, MACHINE_NAMES, STAGES, STAGE_HINTS, STAGE_NAMES, STATUS_NAMES, addStep, advance, changeDone, isProcess, moveBack, removeStep,
  stationName, stationQueue, stepName, stepsFor, useSteps, type Machine, type Stage, type Station, type Step,
} from './data'
import { assignStep, dueText, isOverdue } from './data'
import { assignWholePart } from './work'
import { MyWork } from './MyWork'
import { planImport, type OnshapeImportPlan } from './onshape'
import { Dashboard } from './Dashboard'
import { href, useRoute } from '../../core/router'
import { useItems, type Item } from '../inventory/data'
import { arrivalText, isLate, statusOf, useItems as usePurchaseItems, useRequestsByBomPart, type PurchaseItem } from '../purchasing/data'
import { camStockFor, markReadyToCam, shapesTable, useOnBoard, useStock, type CamStock } from '../cnc/data'
// The CNC module's material and thickness picker, so flagging a part looks the same here and on the CNC board.
import { CamStockPicker } from '../cnc/CamStockPicker'
import { usePrintQueueParts } from '../printing/data'
// Slack reminders (#22): your daily reminder switch, and a mentor's Remind now on a stage.
import { DailyReminderSwitch, RemindNow } from './ReminderControls'
import { PartDownloads, QueueDownloads } from './Downloads'
import { canAddToCatalog, catalogEntryFor, useCatalog, type CatalogEntry } from './catalog'
import { CatalogForm, CatalogList, CatalogName } from './CatalogPanel'

// The form open at the top of the page, if any. A null robot, system or
// part means adding a new one; otherwise it's the one being changed.
type Editing =
  | { form: 'robot'; robot: Robot | null }
  | { form: 'system'; system: BomSystem | null }
  | { form: 'part'; part: Part | null }
  | { form: 'cnc'; part: Part }
  | { form: 'stages'; part: Part }
  | { form: 'assign'; part: Part; step: Step }
  // Adding to the catalog from a part, adding by hand (both null), or changing an entry.
  | { form: 'catalog'; part: Part | null; entry: CatalogEntry | null }

const INTRO = 'The parts in each system of the robot: what we make in the shop, and what we buy (COTS).'
/** A 95-second video: My work, moving stages along, assigning them, bought parts, To order and the Dashboard. */
export const BOM_VIDEO = 'https://drive.google.com/file/d/1nDKBfXNGASluQWGoL43ktbjTSrmaKL6E/view?usp=sharing'
// The how-to video, after the intro. Tall enough to tap on a phone.
const VIDEO_LINK = (
  <a href={BOM_VIDEO} target="_blank" rel="noopener" style={{ display: 'inline-block', padding: '10px 0' }}>
    Watch the how-to video ↗
  </a>
)

// The page reads rows with hooks from data.ts and saves through its
// functions (addPart, changeSystem, ...). It never saves anything itself.
// Anyone on the team can add and change systems, and add, remove, move
// along and assign stages. Only student leaders, mentors and admins see the
// buttons to add and rename robots, add, change and delete parts, import
// from Onshape, and delete a system (canEditRobotsAndParts in data.ts).
/** The system a link like #/bom/system/<id> points at, if it's on the BOM. */
function useLinkedSystem(): BomSystem | undefined {
  const { rest } = useRoute()
  const all = systemsTable.useRows()
  return rest[0] === 'system' ? all.find((s) => s.id === rest[1]) : undefined
}

export default function BomPage() {
  const user = useSession()
  const leader = canEditRobotsAndParts(user.role)
  const robots = useRobots()
  // A link like #/bom/system/<id> (from a Task board project) opens that system,
  // until someone picks another robot or system.
  const linked = useLinkedSystem()
  const [robotId, setRobotId] = useState<string>()
  const robot = robots.find((r) => r.id === (robotId ?? linked?.robot_id)) ?? robots[0]
  const systems = useSystems(robot?.id)
  const [systemId, setSystemId] = useState<string>()
  const system = systems.find((s) => s.id === (systemId ?? linked?.id)) ?? systems[0]
  const parts = useParts(system?.id)
  const [filter, setFilter] = useState<PartFilter>('All')
  const steps = useSteps()
  const [station, setStation] = useState<Station>({ kind: 'all' })
  const queue = stationQueue(parts, steps, station)
  // At one station, only the parts waiting there, with only their stages there.
  const shown = station.kind === 'all' ? filterParts(parts, filter) : queue.map((q) => q.part)
  const stagesShown = (p: Part) => (station.kind === 'all' ? stepsFor(p, steps) : (queue.find((q) => q.part.id === p.id)?.steps ?? []))
  // Parts shows one system's parts; Dashboard shows how far along every system is (#23).
  const [view, setView] = useState<'Parts' | 'Dashboard'>('Parts')
  const [editing, setEditing] = useState<Editing | null>(null)
  const close = () => setEditing(null)
  // An import from Onshape waiting to be confirmed, and whether Onshape is being read.
  const [importing, setImporting] = useState<{ system: BomSystem; plan: OnshapeImportPlan } | null>(null)
  const [reading, setReading] = useState(false)
  // Whether part numbers are being written into Onshape (#21).
  const [writing, setWriting] = useState(false)
  const withoutNumber = partsWithoutTeamNumber(parts)
  const onBoard = useOnBoard()
  const printQueue = usePrintQueueParts()
  // Each COTS part's request in Purchasing, if it has one.
  const requests = useRequestsByBomPart()
  const purchases = usePurchaseItems()
  // Inventory's parts, to show how many of each COTS part are on the shelf.
  const items = useItems()
  // Each COTS part added up across the robot's systems, so a part two systems share isn't counted as enough twice.
  const short = shortages(useRobotParts(robot?.id), items)
  // The catalog of bought parts, for each COTS line's name and link to buy (#20).
  const catalog = useCatalog()

  async function readOnshape(s: BomSystem) {
    setReading(true)
    const answer = await getOnshapeBom(s)
    setReading(false)
    if (!answer.ok) {
      toast(answer.error)
      return
    }
    close()
    setImporting({ system: s, plan: planImport(s, answer.value) })
  }

  // Give custom parts with no team number one (#21). Their old numbers are replaced, so ask first.
  async function giveNumbers(s: BomSystem) {
    const replaced = withoutNumber.length === 1
      ? `Its number now, ${withoutNumber[0].part_number}, is replaced.`
      : `Their numbers now (${withoutNumber[0].part_number}, ${withoutNumber[1].part_number}${withoutNumber.length > 2 ? ', …' : ''}) are replaced.`
    if (!window.confirm(`Give ${plural(withoutNumber.length, 'custom part', 'custom parts')} in ${s.name} a team number? ${replaced}`)) return
    const result = await numberParts(s)
    toast(result.ok ? result.value : result.error)
  }

  // Write the team numbers into each part's Part number property in Onshape (#21). It changes CAD, so ask first.
  async function writeNumbers(s: BomSystem) {
    const count = partsForOnshape(parts).length
    if (count > 0 && !window.confirm(`Write team part numbers into Onshape for ${plural(count, 'custom part', 'custom parts')} in ${s.name}? This changes each part's Part number property in the Onshape workspace.`)) return
    setWriting(true)
    const result = await writePartNumbersToOnshape(s)
    setWriting(false)
    toast(result.ok ? result.value : result.error)
  }

  if (!robot) {
    return (
      <>
        <PageHead title="BOM">{INTRO}{' '}{VIDEO_LINK}</PageHead>
        {leader ? (
          <RobotForm robot={null} intro="Start the BOM by naming the robot. Then add its systems, like Intake, and the parts in each." onDone={(saved) => saved && setRobotId(saved.id)} />
        ) : (
          <Panel>
            <p className="panel-body muted">No robot yet. Ask a student leader or mentor to add one, then you can add its systems.</p>
          </Panel>
        )}
      </>
    )
  }

  return (
    <>
      <PageHead title="BOM">{INTRO}{' '}{VIDEO_LINK}</PageHead>
      <div className="toolbar">
        <Pick label="View" options={['Parts', 'Dashboard']} value={view} onChange={setView} />
        {robots.length > 1 && (
          <Pick
            label="Robot"
            options={robots.map((r) => r.name)}
            value={robot.name}
            onChange={(name) => {
              setRobotId(robots.find((r) => r.name === name)?.id)
              setSystemId(undefined)
              close()
            }}
          />
        )}
        {leader && (
          <>
            <button type="button" className="btn btn-sm" onClick={() => setEditing({ form: 'robot', robot })}>Rename robot</button>
            {/* The BOM opens on the first robot, and lists it first everywhere. */}
            {robots.length > 1 && robots[0].id !== robot.id && (
              <button
                type="button"
                className="btn btn-sm"
                onClick={async () => {
                  const result = await makeRobotFirst(robot)
                  toast(result.ok ? `${robot.name} is first now. The BOM opens on it.` : result.error)
                }}
              >
                Make first robot
              </button>
            )}
            <button type="button" className="btn btn-sm" onClick={() => setEditing({ form: 'robot', robot: null })}>Add a robot</button>
          </>
        )}
        <button type="button" className="btn btn-sm" onClick={() => setEditing({ form: 'system', system: null })}>Add a system</button>
      </div>

      {/* The signed-in person's stages (#16). Show part picks the part's system, showing every part (and the Parts view, not the Dashboard), so its row is there to scroll to. */}
      <MyWork
        onOpen={(item) => {
          setView('Parts')
          setRobotId(item.system.robot_id)
          setSystemId(item.system.id)
          setStation({ kind: 'all' })
          setFilter('All')
          if (editing?.form !== 'robot') close()
        }}
      />

      {/* Each form scrolls into view when it opens (InView), because it's drawn up here, above the parts list. */}
      {editing?.form === 'robot' && (
        <InView key={editing.robot?.id ?? 'new'}>
          <RobotForm
            robot={editing.robot}
            onDone={(saved) => {
              if (saved && !editing.robot) {
                setRobotId(saved.id)
                setSystemId(undefined)
              }
              close()
            }}
          />
        </InView>
      )}
      {(editing?.form === 'system' || (!system && !editing)) && (
        <InView key={editing?.form === 'system' ? (editing.system?.id ?? 'new') : 'first'}>
          <SystemForm
            robot={robot}
            system={editing?.form === 'system' ? editing.system : null}
            partCount={editing?.form === 'system' && editing.system ? parts.length : 0}
            canCancel={editing?.form === 'system'}
            canDelete={leader}
            onDone={(saved) => {
              if (saved) setSystemId(saved.id)
              close()
            }}
          />
        </InView>
      )}
      {editing?.form === 'part' && system && (
        <InView key={editing.part?.id ?? `new-${system.id}`}>
          <PartForm
            system={system}
            parts={parts}
            part={editing.part}
            steps={steps}
            onBoard={editing.part ? (onBoard.get(editing.part.id) ?? 0) : 0}
            onDone={close}
          />
        </InView>
      )}
      {editing?.form === 'cnc' && (
        <InView key={editing.part.id}>
          <CncForm part={editing.part} onDone={close} />
        </InView>
      )}
      {editing?.form === 'stages' && (
        <InView key={editing.part.id}>
          <StagesForm part={editing.part} steps={stepsFor(editing.part, steps)} onDone={close} />
        </InView>
      )}
      {editing?.form === 'assign' && (
        <InView key={editing.step.id}>
          <AssignForm part={editing.part} step={editing.step} onDone={close} />
        </InView>
      )}
      {editing?.form === 'catalog' && (
        <InView key={editing.entry?.id ?? editing.part?.id ?? 'new'}>
          <CatalogForm part={editing.part} entry={editing.entry} onDone={close} />
        </InView>
      )}
      {importing && importing.system.id === system?.id && (
        <ImportPreview system={importing.system} plan={importing.plan} onDone={() => setImporting(null)} />
      )}

      {view === 'Dashboard' ? (
        // Tapping "3 waiting for Lathe" on a system's card shows those parts.
        <Dashboard robot={robot} onOpen={(s, at) => { setSystemId(s.id); setStation(at); setView('Parts') }} />
      ) : !system ? (
        <Panel>
          <p className="panel-body muted">No systems in {robot.name} yet. Add one above, or they'll come from Onshape later.</p>
        </Panel>
      ) : (
        <Panel title={system.name} aside={<span className="note">{partCountText(parts)}</span>}>
          <div className="panel-body">
            <Pick
              label="System"
              options={systems.map((s) => s.name)}
              value={system.name}
              onChange={(name) => {
                setSystemId(systems.find((s) => s.name === name)?.id)
                if (editing?.form !== 'robot') close()
              }}
            />
            <div className="toolbar">
              {station.kind === 'all' && <Pick label="Show" options={[...PART_FILTERS]} value={filter} onChange={setFilter} />}
              <StationPicker value={station} onChange={setStation} />
              <button type="button" className="btn btn-sm" onClick={() => setEditing({ form: 'system', system })}>Change system</button>
              {leader && system.onshape_url && (
                <button type="button" className="btn btn-sm" disabled={reading} onClick={() => void readOnshape(system)}>
                  {reading ? 'Reading Onshape…' : 'Import from Onshape'}
                </button>
              )}
              {leader && system.onshape_url && (
                <button type="button" className="btn btn-sm" disabled={writing} onClick={() => void writeNumbers(system)}>
                  {writing ? 'Writing to Onshape…' : 'Write part numbers to Onshape'}
                </button>
              )}
              {leader && withoutNumber.length > 0 && (
                <button type="button" className="btn btn-sm" onClick={() => void giveNumbers(system)}>Give team numbers</button>
              )}
              {/* The database only accepts https:// links here, so it's safe to open. */}
              {system.onshape_url && <a href={system.onshape_url} target="_blank" rel="noopener noreferrer">Open in Onshape</a>}
              {leader && !(editing?.form === 'part' && !editing.part) && (
                <button type="button" className="btn btn-primary" style={{ marginLeft: 'auto' }} onClick={() => setEditing({ form: 'part', part: null })}>Add a part</button>
              )}
            </div>
            <p className="note">
              {system.onshape_url
                ? system.onshape_imported_at
                  ? `Last imported from Onshape ${shortDate(system.onshape_imported_at)}. `
                  : 'Not imported from Onshape yet. '
                : "To import this system's parts from Onshape, add its assembly's link with Change system. "}
              {shown.length > 0 && leader && "Use a part's Edit button to change or delete it."}
            </p>
            {/* At one machine's station: download every file in its queue (#24). */}
            {station.kind === 'machine' && <QueueDownloads queue={queue} machine={station.machine} />}
          </div>
          {shown.length === 0 ? (
            <p className="panel-body muted">
              {parts.length === 0
                ? `No parts in ${system.name} yet.`
                : station.kind !== 'all'
                  ? `Nothing in ${system.name} is waiting for ${station.kind === 'machine' ? `the ${MACHINE_NAMES[station.machine]}` : STAGE_NAMES[station.stage].toLowerCase()}. Pick Every stage to see every part.`
                  : `No ${kindLabel(filter === 'Custom' ? 'made' : 'cots')} parts in ${system.name}. Pick All to see every part.`}
            </p>
          ) : (
            // Three columns, so the table fits on a phone. The revision and
            // the Custom / COTS pill sit under the part number, and the
            // material (or vendor) under the name.
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Part number</th>
                    <th>Part</th>
                    <th className="num">Qty</th>
                  </tr>
                </thead>
                <tbody>
                  {shown.map((p) => {
                    // Made parts get a second row with their stages, the table's full width.
                    const hasStages = p.kind === 'made' && !p.removed_in_onshape
                    const under = hasStages ? { borderBottom: 0 } : undefined
                    const entry = catalogEntryFor(p, catalog)
                    return (
                      <Fragment key={p.id}>
                        <tr id={`part-${p.id}`} aria-selected={editing?.form === 'part' && editing.part?.id === p.id}>
                          <td style={under}>
                            <span className="mono" style={{ whiteSpace: 'nowrap' }}>{p.part_number}</span>
                            <br />
                            <Pill tone={p.kind === 'made' ? 'info' : 'plain'}>{kindLabel(p.kind)}</Pill>
                            {p.revision && <span className="note"> Rev {p.revision}</span>}
                          </td>
                          <td style={under}>
                            {leader
                              ? <button type="button" className="name-btn" onClick={() => setEditing({ form: 'part', part: p })}>{p.name}</button>
                              : <span>{p.name}</span>}
                            {p.removed_in_onshape && <> <Pill tone="warn">Removed in Onshape</Pill></>}
                            <br />
                            <span className="note">
                              {p.kind === 'made' ? p.material : [p.vendor, p.vendor_part_number].filter(Boolean).join(' · ')}
                            </span>
                            <CatalogName entry={entry} />
                            {p.kind === 'cots' && !p.removed_in_onshape && <Shelf part={p} items={items} request={requests.get(p.id)} shortage={shortageFor(p, short)} />}
                            <PartActions
                              part={p}
                              request={requests.get(p.id)}
                              machines={stepsFor(p, steps).map((s) => s.machine)}
                              onBoard={onBoard.get(p.id) ?? 0}
                              inPrintQueue={printQueue.has(p.id)}
                              canEdit={leader}
                              catalogLink={entry?.product_url}
                              onAddToCatalog={leader && canAddToCatalog(p, catalog) ? () => setEditing({ form: 'catalog', part: p, entry: null }) : undefined}
                              onCam={() => setEditing({ form: 'cnc', part: p })}
                              onEdit={() => setEditing({ form: 'part', part: p })}
                            />
                          </td>
                          <td className="num" style={under}>{p.quantity}</td>
                        </tr>
                        {hasStages && (
                          <tr>
                            <td colSpan={3} style={{ paddingTop: 0 }}>
                              <StageList
                                part={p}
                                steps={stagesShown(p)}
                                canChange={station.kind === 'all'}
                                onChange={() => setEditing({ form: 'stages', part: p })}
                                onAssign={(step) => setEditing({ form: 'assign', part: p, step })}
                              />
                              {/* Its files for the machines (#24): only this machine's at a machine's station. */}
                              <PartDownloads part={p} steps={station.kind === 'machine' ? stagesShown(p) : stepsFor(p, steps)} />
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
      )}
      {systems.length > 0 && <ToOrder robot={robot} orders={toOrder(short, purchases)} />}
      <CatalogList
        canEdit={leader}
        onAdd={() => setEditing({ form: 'catalog', part: null, entry: null })}
        onEdit={(entry) => setEditing({ form: 'catalog', part: null, entry })}
      />
      <DailyReminderSwitch />
    </>
  )
}

/** The robot's To order list: the COTS parts it's short of, by vendor, with a button to copy them as CSV. */
function ToOrder(props: { robot: Robot; orders: VendorOrder[] }) {
  const { orders } = props

  async function copy() {
    try {
      await navigator.clipboard.writeText(toOrderCsv(orders))
      toast('Copied. Paste it into a spreadsheet or an order.')
    } catch {
      toast("Couldn't copy the list. Check the browser is allowed to use the clipboard, then try again.")
    }
  }

  return (
    <Panel
      title="To order"
      aside={orders.length > 0 && <button type="button" className="btn btn-sm" onClick={() => void copy()}>Copy as CSV</button>}
    >
      {orders.length === 0 ? (
        <p className="panel-body muted">Nothing to order: the shelf and Purchasing cover every COTS part in {props.robot.name}.</p>
      ) : (
        <>
          <p className="panel-body note">
            COTS parts {props.robot.name} needs more of than Inventory has, added up across its systems, less what's already in Purchasing.
          </p>
          {/* Two columns, so the table fits on a phone. The numbers behind each line sit under the part's name. */}
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Part</th>
                  <th className="num">To order</th>
                </tr>
              </thead>
              <tbody>
                {orders.map((order) => (
                  <Fragment key={order.vendor}>
                    <tr>
                      <th colSpan={2} scope="rowgroup">{order.vendor}</th>
                    </tr>
                    {order.lines.map((line) => (
                      <tr key={line.parts[0].id}>
                        <td>
                          {line.name}
                          <br />
                          <span className="note">
                            {line.vendor_part_number && `${line.vendor_part_number} · `}
                            Robot needs {line.needed} · On the shelf: {line.on_shelf}
                            {line.in_purchasing > 0 && ` · In Purchasing: ${line.in_purchasing}`}
                          </span>
                        </td>
                        <td className="num">{line.to_order}</td>
                      </tr>
                    ))}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </Panel>
  )
}

/** What an import from Onshape will change, to check before anything is saved. */
function ImportPreview(props: { system: BomSystem; plan: OnshapeImportPlan; onDone: () => void }) {
  const { system, plan } = props
  const [saving, setSaving] = useState(false)
  const changed = plan.change.filter((c) => c.what.length > 0)
  const nothing = plan.add.length === 0 && plan.change.length === 0 && plan.removed.length === 0
  const ref = useRef<HTMLDivElement>(null)
  // Braces, so the effect returns nothing. Newer Chrome returns a Promise from
  // scrollIntoView(), and React would try to call it as a cleanup (#173).
  useEffect(() => {
    ref.current?.scrollIntoView({ block: 'nearest' })
  }, [])

  async function apply() {
    setSaving(true)
    const result = await applyOnshapeImport(system, plan)
    setSaving(false)
    toast(result.ok ? result.value : result.error)
    if (result.ok) props.onDone()
  }

  return (
    <div ref={ref}>
      <Panel title={`Import ${system.name} from Onshape`} aside={<span className="note">From {plan.source}</span>}>
        {nothing ? (
          <p className="panel-body muted">Everything already matches Onshape. There's nothing to import.</p>
        ) : (
          <ul className="goal-list">
            {plan.add.length > 0 && (
              <li>
                Add {plural(plan.add.length, 'part', 'parts')}: {plan.add.map((p) => `${p.name} (${p.quantity})`).join(', ')}
              </li>
            )}
            {changed.map((c) => (
              <li key={c.part.id}>
                Change {c.part.name}: {c.what.join(', ')}
              </li>
            ))}
            {plan.removed.length > 0 && (
              <li>
                Mark {plural(plan.removed.length, 'part', 'parts')} as removed in Onshape (they stay in the list):{' '}
                {plan.removed.map((p) => p.name).join(', ')}
              </li>
            )}
            {plan.unchanged > 0 && <li>{plural(plan.unchanged, 'part already matches', 'parts already match')}</li>}
          </ul>
        )}
        <div className="panel-body toolbar">
          {!nothing && (
            <button type="button" className="btn btn-primary" disabled={saving} onClick={() => void apply()}>
              {saving ? 'Importing…' : 'Import'}
            </button>
          )}
          <button type="button" className="btn" onClick={props.onDone}>{nothing ? 'Close' : 'Cancel'}</button>
        </div>
      </Panel>
    </div>
  )
}

/** Put the cursor in a form's first box when it opens. InView does the scrolling. */
function useFocusOnOpen() {
  const ref = useRef<HTMLFormElement>(null)
  useEffect(() => {
    ref.current?.querySelector<HTMLInputElement>('input')?.focus({ preventScroll: true })
  }, [])
  return ref
}

/** Name a new robot, or rename one. */
function RobotForm(props: { robot: Robot | null; intro?: string; onDone: (saved: Robot | null) => void }) {
  const [name, setName] = useState(props.robot?.name ?? '')
  const [saving, setSaving] = useState(false)
  const form = useFocusOnOpen()

  async function save(event: FormEvent) {
    event.preventDefault()
    setSaving(true)
    const result = props.robot ? await renameRobot(props.robot, name) : await addRobot(name)
    setSaving(false)
    if (!result.ok) {
      toast(result.error)
      return
    }
    toast(props.robot ? 'Renamed.' : `Added ${result.value.name}.`)
    props.onDone(result.value)
  }

  return (
    <Panel title={props.robot ? `Rename ${props.robot.name}` : 'Add a robot'}>
      <form ref={form} className="panel-body" onSubmit={save}>
        {props.intro && <p className="muted">{props.intro}</p>}
        <label className="field" htmlFor="robot-name">
          Robot name
          <input id="robot-name" className="input" value={name} maxLength={100} onChange={(e) => setName(e.target.value)} placeholder="2027 competition robot" />
        </label>
        <div className="toolbar">
          <button type="submit" className="btn btn-primary" disabled={saving}>{props.robot ? 'Save' : 'Add robot'}</button>
          {!props.intro && <button type="button" className="btn" onClick={() => props.onDone(null)}>Cancel</button>}
        </div>
      </form>
    </Panel>
  )
}

/** Add a system to a robot, or change one. Student leaders and mentors can also delete it, with its parts. */
function SystemForm(props: {
  robot: Robot
  system: BomSystem | null
  partCount: number
  canCancel: boolean
  canDelete: boolean
  onDone: (saved: BomSystem | null) => void
}) {
  const { system } = props
  const [name, setName] = useState(system?.name ?? '')
  const [code, setCode] = useState(system?.code ?? '')
  const [link, setLink] = useState(system?.onshape_url ?? '')
  const [saving, setSaving] = useState(false)
  const form = useFocusOnOpen()

  async function save(event: FormEvent) {
    event.preventDefault()
    setSaving(true)
    const fields = { name, code, onshape_url: link }
    const result = system ? await changeSystem(system, fields) : await addSystem(props.robot.id, fields)
    setSaving(false)
    if (!result.ok) {
      toast(result.error)
      return
    }
    toast(system ? 'Saved.' : `Added ${result.value.name}.`)
    props.onDone(result.value)
  }

  async function remove() {
    if (!system) return
    const parts = props.partCount === 1 ? '1 part' : `${props.partCount} parts`
    if (!window.confirm(`Delete ${system.name} and its ${parts}? This can't be undone.`)) return
    const result = await removeSystem(system)
    toast(result.ok ? `Deleted ${system.name}.` : result.error)
    if (result.ok) props.onDone(null)
  }

  return (
    <Panel title={system ? `Change ${system.name}` : `Add a system to ${props.robot.name}`}>
      <form ref={form} className="panel-body" onSubmit={save}>
        <label className="field" htmlFor="system-name">
          Name
          <input id="system-name" className="input" value={name} maxLength={100} onChange={(e) => setName(e.target.value)} placeholder="Intake" />
        </label>
        <label className="field" htmlFor="system-code">
          Code: 2 to 4 letters, used in part numbers{system && ' (parts already numbered keep their numbers)'}
          <input id="system-code" className="input mono" value={code} maxLength={4} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="INT" />
        </label>
        <label className="field" htmlFor="system-link">
          Onshape link (optional)
          <input id="system-link" className="input" type="url" value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://cad.onshape.com/documents/..." />
        </label>
        <div className="toolbar">
          <button type="submit" className="btn btn-primary" disabled={saving}>{system ? 'Save' : 'Add system'}</button>
          {props.canCancel && <button type="button" className="btn" onClick={() => props.onDone(null)}>Cancel</button>}
          {system && props.canDelete && (
            <button type="button" className="btn" style={{ marginLeft: 'auto' }} onClick={() => void remove()}>Delete system</button>
          )}
        </div>
      </form>
    </Panel>
  )
}

const KINDS: Record<string, PartKind> = { Custom: 'made', COTS: 'cots' }

/**
 * The form for adding a part to one system, or changing one. `parts` are that system's parts,
 * `steps` every stage, and `onBoard` how many of the part are on the CNC board.
 */
function PartForm(props: { system: BomSystem; parts: Part[]; part: Part | null; steps: Step[]; onBoard: number; onDone: () => void }) {
  const { system, part } = props
  const [kind, setKind] = useState<PartKind>(part?.kind ?? 'made')
  // Null until someone types one: until then, use the next free number.
  const [partNumber, setPartNumber] = useState<string | null>(part?.part_number ?? null)
  const [name, setName] = useState(part?.name ?? '')
  // Null until someone types one: made parts start at revision A, COTS parts have none.
  const [revision, setRevision] = useState<string | null>(part ? (part.revision ?? '') : null)
  const shownRevision = revision ?? (kind === 'made' ? 'A' : '')
  const [material, setMaterial] = useState(part?.material ?? '')
  const [vendor, setVendor] = useState(part?.vendor ?? '')
  const [vendorPartNumber, setVendorPartNumber] = useState(part?.vendor_part_number ?? '')
  const [productUrl, setProductUrl] = useState(part?.product_url ?? '')
  const [quantity, setQuantity] = useState(part?.quantity ?? 1)
  const [saving, setSaving] = useState(false)
  // The next number never repeats one used before, even by a deleted part (#21).
  const counters = useCounters()
  const shownPartNumber = partNumber ?? nextPartNumber(system, props.parts, counters, partNumberPrefix(system))
  const form = useFocusOnOpen()
  // Changing a Custom part to COTS removes its stages: say so before saving (#169).
  const warning = part && kindChangeWarning(part, kind, props.steps, props.onBoard)

  async function save(event: FormEvent) {
    event.preventDefault()
    setSaving(true)
    const fields = {
      system_id: system.id, part_number: shownPartNumber, name, revision: shownRevision, kind, material, quantity, vendor, vendor_part_number: vendorPartNumber,
      product_url: productUrl,
    }
    const result = part ? await changePart(part, fields) : await addPart(fields)
    setSaving(false)
    if (!result.ok) {
      toast(result.error)
      return
    }
    if (part) {
      toast(`Saved ${result.value.part_number}.`)
      props.onDone()
      return
    }
    // Stay open, ready for the next part.
    toast(`Added ${result.value.part_number}.`)
    setPartNumber(null)
    setName('')
    setRevision(null)
    setMaterial('')
    setVendor('')
    setVendorPartNumber('')
    setProductUrl('')
    setQuantity(1)
  }

  async function remove() {
    if (!part || !window.confirm(`Delete ${part.part_number} ${part.name}?`)) return
    const result = await removePart(part)
    toast(result.ok ? `Deleted ${part.part_number}.` : result.error)
    if (result.ok) props.onDone()
  }

  return (
    <Panel title={part ? `Change ${part.part_number}` : `Add a part to ${system.name}`}>
      <form ref={form} className="panel-body" onSubmit={save}>
        {part?.onshape_id && (
          <p className="note">
            From Onshape: importing again sets its name, quantity and material back to what Onshape has. Change them in CAD to keep them.
            {' '}A team part number (4096-…) stays what it is here: use Write part numbers to Onshape to put it in CAD.
            {' '}A part you make COTS here stays COTS, and keeps the vendor details and product page you type.
          </p>
        )}
        <Pick label="Custom or COTS" options={Object.keys(KINDS)} value={kindLabel(kind)} onChange={(label) => setKind(KINDS[label])} />
        {warning && <Callout title="Changing it to COTS">{warning}</Callout>}
        {part?.kind === 'cots' && kind === 'made' && (
          <p className="note">It starts with no stages. After saving, choose them with Add stages.</p>
        )}
        <label className="field" htmlFor="part-number">
          Part number
          <input id="part-number" className="input mono" value={shownPartNumber} onChange={(e) => setPartNumber(e.target.value)} />
        </label>
        <label className="field" htmlFor="part-name">
          Name
          <input id="part-name" className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder={kind === 'made' ? 'Side plate' : 'Brushless motor'} />
        </label>
        <label className="field" htmlFor="part-revision">
          Revision (optional)
          <input id="part-revision" className="input" value={shownRevision} onChange={(e) => setRevision(e.target.value)} />
        </label>
        {kind === 'made' ? (
          <label className="field" htmlFor="part-material">
            Material
            <input id="part-material" className="input" value={material} onChange={(e) => setMaterial(e.target.value)} placeholder="6061 aluminum, 1/4 in plate" />
          </label>
        ) : (
          <>
            <label className="field" htmlFor="part-vendor">
              Vendor
              <input id="part-vendor" className="input" value={vendor} onChange={(e) => setVendor(e.target.value)} placeholder="WCP" />
            </label>
            <label className="field" htmlFor="part-vendor-number">
              Vendor part number (optional)
              <input id="part-vendor-number" className="input" value={vendorPartNumber} onChange={(e) => setVendorPartNumber(e.target.value)} />
            </label>
            <label className="field" htmlFor="part-product-url">
              Product page (optional)
              <input id="part-product-url" className="input" type="url" value={productUrl} onChange={(e) => setProductUrl(e.target.value)} placeholder="https://..." />
            </label>
          </>
        )}
        <div className="field">
          Quantity
          <Stepper id="part-quantity" label="Quantity" min={1} value={quantity} onChange={setQuantity} />
        </div>
        <div className="toolbar">
          <button type="submit" className="btn btn-primary" disabled={saving}>{saving ? 'Saving…' : part ? 'Save' : 'Add part'}</button>
          <button type="button" className="btn" onClick={props.onDone}>{part ? 'Cancel' : 'Done'}</button>
          {part && <button type="button" className="btn" style={{ marginLeft: 'auto' }} onClick={() => void remove()}>Delete part</button>}
        </div>
      </form>
    </Panel>
  )
}

/** Flag a made part ready to CAM on the CNC board: how many, and what it's cut from (guessed from its material and its shape in Onshape). */
function CncForm(props: { part: Part; onDone: () => void }) {
  const { part } = props
  const stocks = useStock()
  const shape = shapesTable.useRows().find((s) => s.part_id === part.id)
  const [quantity, setQuantity] = useState(part.quantity)
  const [cutFrom, setCutFrom] = useState<CamStock>(() => camStockFor(part, shape, stocks))
  const [saving, setSaving] = useState(false)
  const form = useFocusOnOpen()

  async function flag(event: FormEvent) {
    event.preventDefault()
    setSaving(true)
    const result = await markReadyToCam(part, quantity, cutFrom)
    setSaving(false)
    if (!result.ok) {
      toast(result.error)
      return
    }
    toast(result.value.added ? `Flagged ${part.name} ×${quantity} ready to CAM.` : `${part.name} was already waiting for CAM: now ${result.value.job.quantity}.`)
    props.onDone()
  }

  return (
    <Panel title={`${part.name}: ready to CAM`}>
      <form ref={form} className="panel-body" onSubmit={flag}>
        <p className="note">{part.material ? `${part.material}.` : 'No material in the BOM yet.'} The robot needs {part.quantity}. It goes on the CNC board.</p>
        <div className="field">
          How many to cut
          <Stepper id="cnc-quantity" label="How many to cut" min={1} value={quantity} onChange={setQuantity} />
        </div>
        <CamStockPicker id="cnc-cut-from" value={cutFrom} onChange={setCutFrom} />
        <div className="toolbar">
          <button type="submit" className="btn btn-primary" disabled={saving}>{saving ? 'Flagging…' : 'Ready to CAM'}</button>
          <button type="button" className="btn" onClick={props.onDone}>Cancel</button>
        </div>
      </form>
    </Panel>
  )
}

const STATUS_TONES = { todo: 'plain', in_progress: 'info', done: 'ok' } as const

/** The station filter: every stage, or one stage's or one machine's queue. */
function StationPicker(props: { value: Station; onChange: (station: Station) => void }) {
  const encode = (s: Station) => (s.kind === 'stage' ? `stage:${s.stage}` : s.kind === 'machine' ? `machine:${s.machine}` : 'all')
  const stations: Station[] = [
    { kind: 'all' },
    ...STAGES.filter((stage) => !isProcess(stage)).map((stage): Station => ({ kind: 'stage', stage })),
    ...MACHINES.map((machine): Station => ({ kind: 'machine', machine })),
  ]
  return (
    <select
      className="input"
      aria-label="Station"
      value={encode(props.value)}
      onChange={(e) => props.onChange(stations.find((s) => encode(s) === e.target.value) ?? { kind: 'all' })}
    >
      {stations.map((s) => <option key={encode(s)} value={encode(s)}>{stationName(s)}</option>)}
    </select>
  )
}

/** How many of a COTS part Inventory has and where, and how many are missing or being ordered. */
function Shelf(props: { part: Part; items: Item[]; request: PurchaseItem | undefined; shortage: Shortage | undefined }) {
  const text = shelfText(props.part, props.items, props.request, props.shortage)
  if (!text) return null
  return (
    <>
      <br />
      <span className="note">{text}</span>
    </>
  )
}

/**
 * A part's buttons, in one row, always in the same order (#172):
 * 1. COTS: its order status from Purchasing and Open in Purchasing, or Purchase.
 *    Custom: Add to print queue, if it has a 3D printer stage; and how many are
 *    on the CNC board and Ready to CAM, unless it's only printed.
 *    (Neither for a part removed in Onshape.)
 * 2. COTS: Product page ↗, from the part, else its catalog entry (#20), else its Purchasing request (#169).
 *    Then Add to catalog, for student leaders and mentors, if it isn't in the catalog yet.
 * 3. Open CAD ↗, if it has an Onshape link.
 * 4. Edit, for student leaders, mentors and admins.
 * A button that doesn't apply is left out. On a phone the row wraps.
 */
function PartActions(props: {
  part: Part
  request: PurchaseItem | undefined
  /** The machine of each of its stages. */
  machines: (Machine | null)[]
  onBoard: number
  inPrintQueue: boolean
  canEdit: boolean
  /** The link to buy it from its catalog entry, if it has one. */
  catalogLink: string | undefined
  /** Given when the part can be added to the catalog (student leaders and mentors only). */
  onAddToCatalog: (() => void) | undefined
  onCam: () => void
  onEdit: () => void
}) {
  const { part, request } = props
  const status = request && statusOf(request.status)
  const active = !part.removed_in_onshape
  const printed = props.machines.includes('3d_printer')
  // These are only ever https:// links (the database checks), so they're safe to open. Checked again here to be sure.
  const productPage = part.kind === 'cots' ? [part.product_url, props.catalogLink, request?.link].find((link) => link?.startsWith('https://')) : undefined
  if (!active && !productPage && !part.onshape_url && !props.canEdit) return null
  return (
    <span className="toolbar" style={{ marginTop: 6, gap: 6 }}>
      {active && part.kind === 'cots' && (request && status ? (
        <>
          <Pill tone={status.tone}>{status.label}</Pill>
          {isLate(request) && <Pill tone="warn">Late</Pill>}
          {arrivalText(request) && <span className="note">{arrivalText(request)}</span>}
          <a className="btn btn-sm" href={href('purchasing', 'item', request.id)}>Open in Purchasing</a>
        </>
      ) : (
        <a className="btn btn-sm" href={href('purchasing', 'from-bom', part.id)}>Purchase</a>
      ))}
      {active && part.kind === 'made' && printed && (
        props.inPrintQueue
          ? <a className="btn btn-sm" href={href('printing')}>On the print board</a>
          : <a className="btn btn-sm" href={href('printing', 'add', part.id)}>Add to print queue</a>
      )}
      {active && part.kind === 'made' && (!printed || props.machines.includes('cnc_router') || props.onBoard > 0) && (
        <>
          {props.onBoard > 0 && <span className="note">{props.onBoard} on the CNC board</span>}
          <button type="button" className="btn btn-sm" onClick={props.onCam}>Ready to CAM</button>
        </>
      )}
      {productPage && <a className="btn btn-sm" href={productPage} target="_blank" rel="noopener noreferrer">Product page ↗</a>}
      {props.onAddToCatalog && <button type="button" className="btn btn-sm" onClick={props.onAddToCatalog}>Add to catalog</button>}
      {/* The database only accepts https:// links here, so it's safe to open. */}
      {part.onshape_url && <a className="btn btn-sm" href={part.onshape_url} target="_blank" rel="noopener noreferrer">Open CAD ↗</a>}
      {props.canEdit && <button type="button" className="btn btn-sm" onClick={props.onEdit}>Edit</button>}
    </span>
  )
}

/** A custom part's stages: each one's status, how many are through it, who has it and when it's due, and buttons to move it along. */
function StageList(props: { part: Part; steps: Step[]; canChange: boolean; onChange: () => void; onAssign: (step: Step) => void }) {
  const { part } = props
  const nameOf = useMemberNames()

  async function run(action: Promise<{ ok: true } | { ok: false; error: string }>) {
    const result = await action
    if (!result.ok) toast(result.error)
  }

  return (
    <div style={{ display: 'grid', gap: 6 }}>
      {/* Two columns, so the buttons line up and fit on a phone: the stage on the left, its buttons on the right. */}
      {props.steps.map((s) => (
        <div key={s.id} style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) auto', alignItems: 'center', gap: 8 }}>
          <span>
            <Pill tone={STATUS_TONES[s.status]}>{stepName(s)}</Pill>
            <br />
            <span className="note">{STATUS_NAMES[s.status]} · {Math.min(s.quantity_done, part.quantity)} of {part.quantity}</span>
            <br />
            <span className="note">
              {s.assigned_to ? nameOf(s.assigned_to) : 'Nobody yet'}
              {s.due_date && ` · due ${dueText(s.due_date)}`}
              {isOverdue(s) && <> <Pill tone="warn">Late</Pill></>}
              {' · '}
              <button type="button" className="link-btn" onClick={() => props.onAssign(s)}>{s.assigned_to ? 'Change' : 'Assign'}</button>
              <RemindNow step={s} name={nameOf(s.assigned_to)} />
            </span>
          </span>
          <span style={{ display: 'flex', gap: 6 }}>
            <button type="button" className="btn" style={{ minWidth: 40 }} aria-label={`${stepName(s)}: one fewer done`} onClick={() => void run(changeDone(s, -1))}>−</button>
            <button type="button" className="btn" style={{ minWidth: 40 }} aria-label={`${stepName(s)}: one more done`} onClick={() => void run(changeDone(s, 1))}>+</button>
            <button type="button" className="btn" style={{ minWidth: 96 }} onClick={() => void run(s.status === 'done' ? moveBack(s) : advance(s))}>
              {s.status === 'todo' ? 'Start' : s.status === 'in_progress' ? 'Mark done' : 'Undo'}
            </button>
          </span>
        </div>
      ))}
      <span className="note">
        {props.steps.length === 0 && 'No stages yet. '}
        {props.canChange && (
          <button type="button" className="link-btn" onClick={props.onChange}>{props.steps.length ? 'Change stages' : 'Add stages'}</button>
        )}
      </span>
    </div>
  )
}

/** Say whose job a stage is and when it's due. Both can be left empty. */
function AssignForm(props: { part: Part; step: Step; onDone: () => void }) {
  const { part, step } = props
  // People whose access is off can't be given work, but stay listed if they already have this stage.
  const members = useMembers().filter((m) => m.active || m.id === step.assigned_to)
  const [assignedTo, setAssignedTo] = useState(step.assigned_to ?? '')
  const [dueDate, setDueDate] = useState(step.due_date ?? '')
  const [saving, setSaving] = useState(false)
  // Assign every stage of the part at once (assignWholePart() in work.ts). Done stages keep who did them.
  const partSteps = stepsFor(part, useSteps())
  const notDone = partSteps.filter((s) => s.status !== 'done').length
  const [wholePart, setWholePart] = useState(false)

  async function save(event: FormEvent) {
    event.preventDefault()
    setSaving(true)
    const assignment = { assigned_to: assignedTo || null, due_date: dueDate || null }
    const result = wholePart ? await assignWholePart(part, partSteps, assignment) : await assignStep(step, assignment)
    setSaving(false)
    if (!result.ok) return toast(result.error)
    toast(wholePart ? `Saved who has ${part.name}'s stages.` : `Saved who has ${part.name}'s ${stepName(step)}.`)
    props.onDone()
  }

  return (
    <Panel title={wholePart ? `${part.name}: every stage` : `${part.name}: ${stepName(step)}`}>
      <form className="panel-body" onSubmit={save}>
        {notDone > 1 && (
          <label className="check" style={{ minHeight: 44 }}>
            <input type="checkbox" checked={wholePart} onChange={(e) => setWholePart(e.target.checked)} />
            <span>
              Assign every stage that isn't done ({notDone})
              <br />
              <span className="note">Done stages keep who did them.</span>
            </span>
          </label>
        )}
        <div className="field">
          <label htmlFor="assign-person">Who's doing it</label>
          <select id="assign-person" className="input" value={assignedTo} onChange={(e) => setAssignedTo(e.target.value)}>
            <option value="">Nobody yet</option>
            {members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
          </select>
        </div>
        <div className="field">
          <label htmlFor="assign-due">Due date <span className="note">(leave empty for none)</span></label>
          <input id="assign-due" className="input" type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
        </div>
        <div className="toolbar">
          <button type="submit" className="btn btn-primary" disabled={saving}>{saving ? 'Saving…' : 'Save'}</button>
          <button type="button" className="btn" onClick={props.onDone}>Cancel</button>
        </div>
      </form>
    </Panel>
  )
}

/** Choose which stages a made part goes through, and the machine for each process stage. */
function StagesForm(props: { part: Part; steps: Step[]; onDone: () => void }) {
  const { part, steps } = props
  const has = (stage: Stage) => steps.find((s) => s.stage === stage)
  const [chosen, setChosen] = useState<Set<Stage>>(() => new Set(steps.map((s) => s.stage)))
  const [machines, setMachines] = useState<Record<string, Machine>>(() =>
    Object.fromEntries(steps.filter((s) => s.machine).map((s) => [s.stage, s.machine!])),
  )
  const [saving, setSaving] = useState(false)

  function toggle(stage: Stage) {
    const next = new Set(chosen)
    if (next.has(stage)) next.delete(stage)
    else next.add(stage)
    setChosen(next)
  }

  async function save(event: FormEvent) {
    event.preventDefault()
    const noMachine = STAGES.find((stage) => isProcess(stage) && chosen.has(stage) && !machines[stage])
    if (noMachine) return toast(`Pick the machine for ${STAGE_NAMES[noMachine]}.`)
    // A stage whose machine changed is removed and added again, starting over.
    const keep = (s: Step) => chosen.has(s.stage) && (!s.machine || s.machine === machines[s.stage])
    const removing = steps.filter((s) => !keep(s))
    const adding = STAGES.filter((stage) => chosen.has(stage) && !steps.some((s) => keep(s) && s.stage === stage))
    const losing = removing.filter((s) => s.quantity_done > 0 || s.status !== 'todo')
    if (losing.length && !window.confirm(`This clears the progress on ${losing.map(stepName).join(', ')}. Go ahead?`)) return
    setSaving(true)
    for (const s of removing) {
      const result = await removeStep(s)
      if (!result.ok) return finish(result.error)
    }
    for (const stage of adding) {
      const result = await addStep(part, stage, isProcess(stage) ? (machines[stage] ?? null) : null)
      if (!result.ok) return finish(result.error)
    }
    finish(`Saved ${part.name}'s stages.`, true)
  }

  function finish(message: string, done = false) {
    setSaving(false)
    toast(message)
    if (done) props.onDone()
  }

  return (
    <Panel title={`${part.name}: stages`}>
      <form className="panel-body" onSubmit={save}>
        <p className="note">Tick the stages this part goes through. A part only needs the ones it has.</p>
        {STAGES.map((stage) => (
          <div key={stage} className="field">
            <label className="check">
              <input type="checkbox" checked={chosen.has(stage)} onChange={() => toggle(stage)} />
              {STAGE_NAMES[stage]} <span className="note">({STAGE_HINTS[stage]}{has(stage) ? `, ${STATUS_NAMES[has(stage)!.status].toLowerCase()}` : ''})</span>
            </label>
            {isProcess(stage) && chosen.has(stage) && (
              <select
                className="input"
                aria-label={`Machine for ${STAGE_NAMES[stage]}`}
                value={machines[stage] ?? ''}
                onChange={(e) => setMachines({ ...machines, [stage]: e.target.value as Machine })}
              >
                <option value="" disabled>Pick the machine</option>
                {MACHINES.map((m) => <option key={m} value={m}>{MACHINE_NAMES[m]}</option>)}
              </select>
            )}
          </div>
        ))}
        <div className="toolbar">
          <button type="submit" className="btn btn-primary" disabled={saving}>{saving ? 'Saving…' : 'Save stages'}</button>
          <button type="button" className="btn" onClick={props.onDone}>Cancel</button>
        </div>
      </form>
    </Panel>
  )
}

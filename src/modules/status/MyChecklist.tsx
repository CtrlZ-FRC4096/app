import { useState } from 'react'
import { href } from '../../core/router'
import { useSession } from '../../core/session'
import { Bar, Callout, Panel, Pill } from '../../core/ui'
import { canCheck, checkedIds, myItems, setPitItemCompleted, usePitChecklist, usePitChecks, type PitItem, type PitMatch } from './data'

/** A student's view: only the items assigned to them, checked for the chosen match. */
export function MyChecklist({ match }: { match: PitMatch }) {
  const { id } = useSession()
  const mine = myItems(usePitChecklist(), id)
  const checked = checkedIds(usePitChecks(), match.key)
  const done = mine.filter((item) => checked.has(item.id)).length
  const [error, setError] = useState('')

  if (mine.length === 0) {
    return (
      <Panel title="Your items">
        <p className="panel-body muted" style={{ margin: 0 }}>Nothing on the pit checklist is assigned to you. Ask a student leader or mentor if you should have something.</p>
      </Panel>
    )
  }

  return (
    <>
      {done === mine.length && (
        <Callout title={`You're done for ${match.label}`}>
          <span>Every item assigned to you is checked. Thanks!</span>
        </Callout>
      )}
      <Panel title={`Your items for ${match.label}`} aside={<Pill tone={done === mine.length ? 'ok' : 'plain'}>{done} of {mine.length} done</Pill>}>
        <div className="panel-body">
          <Bar value={done / mine.length} label={`Your items for ${match.label}`} />
        </div>
        <ul className="pit-checklist pit-my-list">
          {mine.map((item) => (
            <ItemRow key={item.id} item={item} match={match} checked={checked.has(item.id)} onError={setError} />
          ))}
        </ul>
      </Panel>
      {error && <p role="alert">{error}</p>}
    </>
  )
}

/** One item from a link, #/status/item/<id>, on its own at the top of the page, checked for the chosen match. */
export function LinkedItem({ id, match }: { id: string; match: PitMatch }) {
  const item = usePitChecklist().find((row) => row.id === id)
  const checked = checkedIds(usePitChecks(), match.key)
  const [error, setError] = useState('')
  return (
    <Panel title="The item you opened" aside={<a className="btn pit-add" href={href('status')}>Close</a>}>
      {item ? (
        <ul className="pit-checklist pit-my-list">
          <ItemRow item={item} match={match} checked={checked.has(item.id)} onError={setError} />
        </ul>
      ) : (
        <p className="panel-body muted" style={{ margin: 0 }}>That item is no longer on the checklist. Someone may have removed it.</p>
      )}
      {error && <p className="panel-body" role="alert">{error}</p>}
    </Panel>
  )
}

/** An item with its check box. Someone it isn't assigned to, who doesn't run the checklist, can't check it. */
function ItemRow(props: { item: PitItem; match: PitMatch; checked: boolean; onError: (error: string) => void }) {
  const { item, checked } = props
  const user = useSession()
  return (
    <li>
      <label className="check pit-item">
        <input type="checkbox" checked={checked} disabled={!canCheck(item, user)} onChange={async (event) => {
          const result = await setPitItemCompleted(item.id, props.match.key, event.target.checked)
          props.onError(result.ok ? '' : result.error)
        }} />
        <span className={checked ? 'pit-item-done' : undefined}>{item.text}</span>
        <span className="pit-subgroup-tag" data-subgroup={item.subgroup}>{item.subgroup}</span>
      </label>
    </li>
  )
}

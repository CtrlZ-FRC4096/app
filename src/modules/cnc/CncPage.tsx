import { useState } from 'react'
import { PageHead, Pick } from '../../core/ui'
import { Board } from './Board'
import { Sheets } from './Sheets'
import { StockList } from './StockList'

/** An 85-second video: the board, Ready to CAM, cutting, sheets, Find room and stock. */
export const CNC_VIDEO = 'https://drive.google.com/file/d/11623cAvOXTyLq0Sa172L_7QMxXB2POVT/view?usp=sharing'

const TABS = ['Board', 'Sheets', 'Stock'] as const
type Tab = (typeof TABS)[number]

// The page reads rows with hooks from data.ts and saves through its
// functions. It never saves anything itself. Three views:
//   Board   parts waiting to be cut, grouped by stock (Board.tsx)
//   Sheets  the sheets on the rack, each drawn with what's cut from it (Sheets.tsx)
//   Stock   the kinds of stock and their router settings (StockList.tsx)
export default function CncPage() {
  const [tab, setTab] = useState<Tab>('Board')
  // The sheet open on the Sheets tab. The board can open one too.
  const [sheetId, setSheetId] = useState<string | null>(null)

  return (
    <>
      <PageHead title="CNC">
        What needs cutting on the router, grouped by stock, and every sheet on the rack with what's been cut from it.{' '}
        <a href={CNC_VIDEO} target="_blank" rel="noopener" style={{ display: 'inline-block', padding: '10px 0' }}>
          Watch the how-to video ↗
        </a>
      </PageHead>
      <Pick label="View" options={[...TABS]} value={tab} onChange={setTab} />
      {tab === 'Board' && (
        <Board
          onOpenSheet={(id) => {
            setSheetId(id)
            setTab('Sheets')
          }}
        />
      )}
      {tab === 'Sheets' && <Sheets openId={sheetId} onOpen={setSheetId} />}
      {tab === 'Stock' && <StockList />}
    </>
  )
}

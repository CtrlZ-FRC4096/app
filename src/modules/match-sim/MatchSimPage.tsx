import { useState } from 'react'
import { useRoute } from '../../core/router'
import { useSession } from '../../core/session'
import { toast } from '../../core/toast'
import Arena from './Arena'
import type { Design } from './engine/design.ts'
import { matchServer, matchToken } from './data'
import PlayPage from './PlayPage'
import RobotsPage from './RobotsPage'
import { Session } from './view/session.ts'
import './match-sim.css'

/** Opens the page in the address, and the match over the top of it while one is on. */
export default function MatchSimPage() {
  const { rest } = useRoute()
  const { name } = useSession()
  const [session, setSession] = useState<Session | null>(null)

  function playAlone(design: Design, bots: boolean) {
    setSession(Session.alone(name, design, bots))
  }
  async function playTogether(design: Design, code: string) {
    if (!matchServer) return
    const token = await matchToken()
    setSession(Session.online(matchServer, code, name, token, design))
  }

  if (session) {
    return (
      <Arena
        session={session}
        onLeave={(problem) => {
          session.close()
          setSession(null)
          if (problem) toast(problem)
        }}
      />
    )
  }
  if (rest[0] === 'robots' || rest[0] === 'add') {
    return <RobotsPage added={rest[0] === 'add' ? rest.slice(1).join('/') : null} onDrive={(design) => playAlone(design, true)} />
  }
  return <PlayPage code={rest[0] === 'join' ? (rest[1] ?? '') : ''} onAlone={playAlone} onTogether={(design, code) => void playTogether(design, code)} />
}

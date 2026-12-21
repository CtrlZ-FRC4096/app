import { PageHead } from '../../core/ui'
import { EveryonesProgress } from './EveryonesProgress'
import { SignOffRequests } from './SignOffRequests'
import './training.css'

// For mentors and admins, in the Admin menu: sign-offs waiting, and how far
// everyone has got. Only they can open it (roles in index.ts), but that's
// tidiness: the database's rules are what stop anyone else reading or
// changing other people's training.
export default function TeamTrainingPage() {
  return (
    <>
      <PageHead title="Team training">Sign people off on hands-on skills, and see how far everyone has got with the lessons.</PageHead>
      <SignOffRequests />
      <EveryonesProgress />
    </>
  )
}

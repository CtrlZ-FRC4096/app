// Tells the app about this module. It's listed in src/modules/index.ts.
import type { ModuleDefinition } from '../../core/registry'
import { useRobotSummary } from './data'

export const matchSim: ModuleDefinition = {
  id: 'match-sim',
  name: 'Match simulator',
  purpose: 'Drive robot ideas in a full match, alone or with teammates, before we build one.',
  group: 'competition',
  pages: [
    { name: 'Play', path: '' },
    { name: 'Robots', path: 'robots' },
  ],
  load: () => import('./MatchSimPage'),
  useSummary: useRobotSummary,
}

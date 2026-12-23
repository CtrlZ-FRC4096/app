// Tells the app about this module. It's listed in src/modules/index.ts.
import type { ModuleDefinition } from '../../core/registry'
import { useGrantAttention, useGrantSummary } from './data'

export const grants: ModuleDefinition = {
  id: 'grants',
  name: 'Fundraising',
  purpose: 'Grants, sponsors and other funding we could apply to, their deadlines, and who is following each up.',
  group: 'team',
  roles: ['leader', 'mentor', 'admin'],
  load: () => import('./GrantsPage'),
  useSummary: useGrantSummary,
  useAttention: useGrantAttention,
}

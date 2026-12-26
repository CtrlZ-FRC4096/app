// Tells the app about this module. It's listed in src/modules/index.ts.
import type { ModuleDefinition } from '../../core/registry'
import { usePrintSummary } from './data'

export const printing: ModuleDefinition = {
  id: 'printing',
  name: '3D printing',
  purpose: "What's on the 3D printer, what to print next, and the filament and settings for each part.",
  group: 'build',
  load: () => import('./PrintingPage'),
  useSummary: usePrintSummary,
}

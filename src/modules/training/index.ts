import type { ModuleDefinition } from '../../core/registry'
import { useLessonSummary, useSignOffAttention, useSignOffSummary } from './data'

export const training: ModuleDefinition = {
  id: 'training',
  name: 'Training',
  purpose: 'How-to videos for the app, lessons from the wiki, your progress, and hands-on skills to get signed off.',
  group: 'team',
  load: () => import('./TrainingPage'),
  useSummary: useLessonSummary,
  // For mentors and admins: "3 sign-offs waiting."
}

/** Sign-offs and everyone's progress, for mentors and admins: its own page in the Admin menu. */
export const teamTraining: ModuleDefinition = {
  id: 'team-training',
  name: 'Team training',
  purpose: "Sign people off on hands-on skills, and see everyone's progress.",
  group: 'admin',
  roles: ['mentor', 'admin'],
  load: () => import('./TeamTrainingPage'),
  useSummary: useSignOffSummary,
  useAttention: useSignOffAttention,
}

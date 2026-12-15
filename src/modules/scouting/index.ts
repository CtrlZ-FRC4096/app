import type { ModuleDefinition } from '../../core/registry'
import { useEntrySummary, useHiddenScoutingPages } from './data'

export const scouting: ModuleDefinition = {
  id: 'scouting',
  name: 'Scouting',
  purpose: 'Match scouting that works without Wi-Fi.',
  group: 'competition',
  load: () => import('./ScoutingPage'),
  // In the Competition menu, under Scouting. ScoutingPage reads which is open.
  // Tapping Scouting opens the first one the person can see: the Overview
  // for the strategy team and mentors, Prescouting for everyone else.
  pages: [
    { name: 'Overview', path: '' },
    { name: 'Prescouting', path: 'prescouting' },
    { name: 'Match', path: 'match' },
    { name: 'Pit', path: 'pit' },
    { name: 'Schedule', path: 'schedule' },
    { name: 'Rankings', path: 'rankings' },
    { name: 'Teams', path: 'team' },
    { name: 'Picklist', path: 'picklist' },
    { name: 'My picklist', path: 'my-picklist' },
    { name: 'Team picklist', path: 'team-picklist' },
    { name: 'Final picklist', path: 'shared-picklist' },
    { name: 'Simulator', path: 'simulate' },
    { name: 'Stats', path: 'stats' },
    { name: 'Assign scouts', path: 'assign' },
  ],
  // Sent by the scouting-reminders server function (#286). `on` must match
  // default_on in send_scouting_reminder() (..._scouting_match_reminders.sql).
  notifications: [
    { key: 'scouting.match_reminders', name: 'My scouting matches', description: "About 10 minutes before each match you're assigned to scout.", on: true },
  ],
  useSummary: useEntrySummary,
  // Strategy-only pages (#167) aren't in the menu for anyone else.
  useHiddenPages: useHiddenScoutingPages,
}

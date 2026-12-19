import type { ModuleDefinition } from '../../core/registry'
import { useAttendanceAttention, useAttendanceSummary } from './data'

export const attendance: ModuleDefinition = {
  id: 'attendance',
  name: 'Attendance',
  purpose: 'Your points and hours, from the Slack poll and Jibble.',
  group: 'team',
  // Everyone can open it, but only mentors and admins see other people's
  // attendance: it's personal information. The database's rules enforce that.
  load: () => import('./AttendancePage'),
  useSummary: useAttendanceSummary,
  useAttention: useAttendanceAttention,
  notifications: [
    {
      key: 'attendance.absence_requests',
      name: 'Monday off requests',
      description: 'When a student asks for a required Monday off, or says why they missed one.',
      on: true,
      // Must match notify_admins_of_absence() in ..._attendance_absence_approval.sql.
      roles: ['admin'],
    },
  ],
}

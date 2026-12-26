// Tells the app about this module. It's listed in src/modules/index.ts.
import type { ModuleDefinition } from '../../core/registry'
import { usePurchasingAttention, usePurchasingSummary } from './data'

export const purchasing: ModuleDefinition = {
  id: 'purchasing',
  name: 'Purchasing',
  purpose: 'What the team needs to buy, from asking for it to it being in the shop. Replaces the BOM List in Slack.',
  group: 'build',
  load: () => import('./PurchasingPage'),
  useSummary: usePurchasingSummary,
  useAttention: usePurchasingAttention,
  // Sent by supabase/migrations/..._notification_settings.sql.
  notifications: [
    { key: 'purchasing.request_updates', name: 'My requests', description: 'When something you asked for is ordered or arrives.', on: true },
    // Both must match notify_purchasers() in ..._purchaser_notifications.sql:
    // on for purchasers, off for mentors and admins until they switch it on.
    { key: 'purchasing.to_order', name: 'Items to order', description: "If you're a purchaser: when someone adds something to order, or raises its priority.", on: true, roles: ['student', 'leader'] },
    { key: 'purchasing.to_order_mentors', name: 'Items to order', description: 'When someone adds something to order, or raises its priority.', on: false, roles: ['mentor', 'admin'] },
  ],
}

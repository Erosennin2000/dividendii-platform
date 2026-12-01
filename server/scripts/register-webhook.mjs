// Registers this platform's webhook with Bluum, once per environment.
//
//   BLUUM_MODE=live BLUUM_API_KEY=... BLUUM_API_SECRET=... \
//   WEBHOOK_URL=https://app.dividendii.com/api/webhooks/bluum \
//   node scripts/register-webhook.mjs
//
// It first reads Bluum's own list of event names and refuses to register any
// name that is not on it, because Bluum has no wildcards and a wrong name is
// silently never delivered. The signing secret is printed once: put it in
// BLUUM_WEBHOOK_SECRET.

import { webhooks } from '../src/bluum/api.js'
import { SUBSCRIBED_EVENTS } from '../src/routes/webhooks.js'

const url = process.env.WEBHOOK_URL
if (!url || !url.startsWith('https://')) {
  console.error('Set WEBHOOK_URL to the public https address of /api/webhooks/bluum.')
  process.exit(1)
}

const catalog = await webhooks.eventTypes()
const known = new Set((catalog.data || []).map((e) => e.name))
const unknown = SUBSCRIBED_EVENTS.filter((n) => !known.has(n))
if (unknown.length) {
  console.error('Bluum does not list these event names, so they would never arrive:')
  for (const n of unknown) console.error('  ' + n)
  console.error('\nFix SUBSCRIBED_EVENTS in src/routes/webhooks.js, then run this again.')
  process.exit(1)
}

const created = await webhooks.create({
  name: 'Dividendii Investments',
  url,
  description: 'Account, money, order and offer events for the Dividendii platform.',
  event_type_names: SUBSCRIBED_EVENTS,
})
console.log(`Registered ${created.id} with ${created.event_types?.length ?? SUBSCRIBED_EVENTS.length} events.`)
console.log(`Signing secret (shown once): ${created.secret}`)

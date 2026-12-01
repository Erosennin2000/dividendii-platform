// Read-only check of the Bluum sandbox. Creates nothing and moves no money.
//
//   BLUUM_MODE=live node scripts/live-check.mjs      (reads server/.env)
//
// Each line says what was called and what came back. Send the output to
// whoever is fixing mismatches: a failing line is the exact thing to fix.

import { bluumRequest } from '../src/bluum/client.js'
import { config } from '../src/config.js'

if (config.bluum.mode !== 'live') {
  console.error('Set BLUUM_MODE=live, BLUUM_API_KEY and BLUUM_API_SECRET in server/.env first.')
  process.exit(1)
}
if (config.bluum.env === 'production') {
  console.error('Refusing to run against production.')
  process.exit(1)
}
console.log(`Checking ${config.bluum.baseUrl}\n`)

let failed = 0
async function check(label, path, query, show) {
  try {
    const r = await bluumRequest({ method: 'GET', path, query })
    console.log(`ok    ${label}  ${show ? show(r) : ''}`)
    return r
  } catch (e) {
    failed += 1
    console.log(`FAIL  ${label}  ${e.status || ''} ${e.code || ''} ${e.message}`)
  }
}

const n = (r) => `(${(r?.data || []).length} returned)`
await check('Credentials: tradable US equities', '/assets', { class: 'equity', country: 'us', tradable: 'true', limit: 3 }, n)
await check('Nigerian assets', '/assets', { class: 'equity', country: 'ng', limit: 3 }, n)
await check('Kenyan assets', '/assets', { class: 'equity', country: 'ke', limit: 3 }, n)
await check('Market status', '/markets/status', undefined, (r) => JSON.stringify(r).slice(0, 120))
await check('Banks list (Nigeria)', '/banks', { country: 'NG' }, n)
await check('Disclosures, onboarding step', '/disclosures', { step: 'onboarding' }, n)
await check('Offerings', '/offerings', undefined, n)
await check('Webhook event names', '/webhooks/event-types', undefined, n)
await check('Registered webhooks', '/webhooks', undefined, n)

console.log(failed ? `\n${failed} check(s) failed.` : '\nEvery check passed.')
process.exit(failed ? 1 : 0)

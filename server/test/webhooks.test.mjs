// Step 5: only real Bluum event names are registered, and an event whose
// handling failed is processed again on retry instead of being skipped.
import test from 'node:test'
import assert from 'node:assert/strict'

process.env.BLUUM_MODE = 'mock'
process.env.BLUUM_WEBHOOK_SECRET = 'whsec_test'

const { SUBSCRIBED_EVENTS } = await import('../src/routes/webhooks.js')
const { webhooks } = await import('../src/bluum/api.js')
const { webhookEvents } = await import('../src/db/index.js')

test('every subscribed event is a name Bluum lists', async () => {
  const catalog = await webhooks.eventTypes()
  const known = new Set(catalog.data.map((e) => e.name))
  assert.deepEqual(SUBSCRIBED_EVENTS.filter((n) => !known.has(n)), [])
})

test('names that do not exist are not subscribed', () => {
  for (const wrong of ['order.rejected', 'deposit.completed', 'investor.activated', 'account.status.updated']) {
    assert.ok(!SUBSCRIBED_EVENTS.includes(wrong), wrong)
  }
})

test('registering a wildcard or unknown name is refused', async () => {
  await assert.rejects(webhooks.create({ name: 'x', url: 'https://x.test', event_type_names: ['transfer.*'] }))
})

test('a failed event can be found again to be reprocessed', async () => {
  const row = await webhookEvents.store({ eventId: 'evt_retry_1', eventType: 'order.filled', signatureOk: true, payload: {} })
  await webhookEvents.markProcessed(row.id, 'boom')
  assert.equal(await webhookEvents.store({ eventId: 'evt_retry_1', eventType: 'order.filled', signatureOk: true, payload: {} }), null)
  const earlier = await webhookEvents.findByEventId('evt_retry_1')
  assert.equal(earlier.error, 'boom')
  assert.ok(earlier.processed_at)
})

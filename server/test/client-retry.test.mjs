// Step 1 defect: a write sent without an idempotency key must never be sent
// twice after a timeout or dropped connection, because the first one may have
// reached Bluum. Reads and keyed writes may retry.
import test from 'node:test'
import assert from 'node:assert/strict'

process.env.BLUUM_MODE = 'live'
process.env.BLUUM_API_KEY = 'k'
process.env.BLUUM_API_SECRET = 's'
process.env.BLUUM_TIMEOUT_MS = '200'

const { bluumRequest } = await import('../src/bluum/client.js')

function stubFetch() {
  const calls = []
  globalThis.fetch = async (url, init) => {
    calls.push({ url, method: init.method })
    throw Object.assign(new Error('socket hang up'), { name: 'TypeError' })
  }
  return calls
}

test('POST without idempotency key is sent once, outcome flagged unknown', async () => {
  const calls = stubFetch()
  await assert.rejects(
    bluumRequest({ method: 'POST', path: '/investors/inv_1/orders', body: {} }),
    (e) => e.outcomeUnknown === true,
  )
  assert.equal(calls.length, 1)
})

test('POST with idempotency key may retry', async () => {
  const calls = stubFetch()
  await assert.rejects(
    bluumRequest({ method: 'POST', path: '/investors/inv_1/deposits', body: {}, idempotencyKey: 'k1' }),
  )
  assert.ok(calls.length > 1)
})

test('GET may retry', async () => {
  const calls = stubFetch()
  await assert.rejects(bluumRequest({ method: 'GET', path: '/investors/inv_1' }))
  assert.ok(calls.length > 1)
})

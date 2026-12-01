// Step 1 defects in the order body: wallet currency, decimals, explicit
// extended_hours, and selling a holding that is closed to new buying.
import test from 'node:test'
import assert from 'node:assert/strict'

process.env.BLUUM_MODE = 'mock'
const { buildOrderBody } = await import('../src/routes/trade.js')

const build = (b) => buildOrderBody({ symbol: 'DANGCEM', side: 'buy', type: 'market', ...b })

test('a naira share is funded from the naira wallet by default', async () => {
  const { out } = await build({ quantity: '10' })
  assert.equal(out.funding_currency, 'NGN')
})

test('a US share is funded from the dollar wallet', async () => {
  const { out } = await build({ symbol: 'AAPL', quantity: '1' })
  assert.equal(out.funding_currency, 'USD')
})

test('an unsupported wallet currency is refused', async () => {
  await assert.rejects(build({ quantity: '1', funding_currency: 'JPY' }), /wallet currency/)
})

test('amount over 2 decimals and quantity over 9 decimals are refused', async () => {
  await assert.rejects(build({ notional: '10.123' }), /2 decimal/)
  await assert.rejects(build({ quantity: '0.1234567891' }), /9 decimal/)
  const { out } = await build({ quantity: '0.123456789' })
  assert.equal(out.quantity, '0.123456789')
})

test('extended_hours is always sent, false by default', async () => {
  assert.equal((await build({ quantity: '1' })).out.extended_hours, false)
  assert.equal((await build({ quantity: '1', extended_hours: true })).out.extended_hours, true)
})

test('a sell cannot use an amount', async () => {
  await assert.rejects(build({ side: 'sell', notional: '100' }), /market buy/)
})

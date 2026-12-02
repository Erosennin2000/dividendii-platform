// Held money, cancelling, portfolios, market hours and converting, as found in
// on-screen testing: money must move, and must come back.
import test from 'node:test'
import assert from 'node:assert/strict'
import { mockRequest, mockState } from '../src/bluum/mock.js'
import { isMarketOpen } from '../src/market-hours.js'

process.env.MOCK_MARKET_HOURS = 'off'
let n = 0
const key = () => `t${++n}`

function account() {
  const inv = `inv_holds_${++n}`
  const call = (method, path, body) => mockRequest({ method, path: `/investors/${inv}${path}`, body, idempotencyKey: key() })
  const dep = call('POST', '/deposits', { currency: 'NGN', amount: '100000.00', method: 'manual_bank_transfer' })
  call('POST', `/deposits/${dep.id}/simulate`, {})
  const naira = () => call('GET', '/wallets').data.find((w) => w.currency === 'NGN')
  const order = (extra) => call('POST', '/orders', { symbol: 'MTNN', side: 'buy', type: 'market', ...extra })
  return { inv, call, naira, order }
}

test('a waiting limit order holds the money and cancelling gives it all back', () => {
  const a = account()
  const o = a.order({ type: 'limit', limit_price: '300', quantity: '10' })
  assert.equal(o.status, 'pending')
  assert.equal(a.naira().balance, '100000.00')
  assert.equal(a.naira().reserved_balance, o.held.amount)
  assert.equal(a.call('POST', `/orders/${o.id}/cancel`, {}).status, 'pending_cancel')
  assert.equal(a.call('GET', '/orders').data[0].status, 'cancelled')
  assert.equal(a.naira().available_balance, '100000.00')
  assert.equal(a.naira().reserved_balance, '0.00')
})

test('an order stuck on cancelling from before this fix is finished and refunded', () => {
  const a = account()
  const w = mockState.wallets.get(a.inv).find((x) => x.currency === 'NGN')
  w.available_balance = '96949.10'
  w.balance = '96949.10'
  mockState.orders.set(a.inv, [{ id: 'ord_old', side: 'buy', symbol: 'MTNN', status: 'pending_cancel', quantity: '10', held: { currency: 'NGN', amount: '3050.90' } }])
  assert.equal(a.naira().available_balance, '100000.00')
  assert.equal(a.call('GET', '/orders').data[0].status, 'cancelled')
})

test('filling a held order spends exactly what was held', () => {
  const a = account()
  const o = a.order({ type: 'limit', limit_price: '300', quantity: '10' })
  const held = Number(o.held.amount)
  a.call('POST', `/orders/${o.id}/simulate`, {})
  assert.equal(a.naira().reserved_balance, '0.00')
  assert.equal(Number(a.naira().balance), Number((100000 - held).toFixed(2)))
})

test('a cancelled order cannot then be filled', () => {
  const a = account()
  const o = a.order({ type: 'limit', limit_price: '300', quantity: '10' })
  a.call('POST', `/orders/${o.id}/cancel`, {})
  assert.equal(a.call('POST', `/orders/${o.id}/simulate`, {}).status, 'cancelled')
  assert.equal(a.call('GET', '/positions').data.length, 0)
})

test('the same shares cannot be put in two sell orders', () => {
  const a = account()
  const buy = a.order({ quantity: '10' })
  a.call('POST', `/orders/${buy.id}/simulate`, {})
  a.order({ side: 'sell', type: 'limit', limit_price: '999', quantity: '10' })
  assert.throws(() => a.order({ side: 'sell', quantity: '1' }), /more than you hold/)
})

test('a portfolio bought today shows no gain, and a tiny amount is refused', () => {
  const a = account()
  const ptf = mockRequest({ method: 'GET', path: '/ptfs' }).data.find((p) => p.currency === 'NGN')
  assert.throws(() => a.call('POST', '/ptf-orders', { ptf_id: ptf.id, amount: '100' }), /smallest investment/)
  a.call('POST', '/ptf-orders', { ptf_id: ptf.id, amount: '10000' })
  const h = a.call('GET', '/ptf-holdings').data[0]
  assert.equal(h.market_value, '10000.00')
  assert.equal(h.total_cost_basis, '10000.00')
})

test('converting moves money out of one wallet and into the other', () => {
  const a = account()
  const q = a.call('POST', '/conversions/quote', { from: 'NGN', to: 'USD', amount: '15124' })
  a.call('POST', '/conversions', { from: 'NGN', to: 'USD', amount: '15124' })
  assert.equal(a.naira().available_balance, '84876.00')
  const usd = a.call('GET', '/wallets').data.find((w) => w.currency === 'USD')
  assert.equal(usd.available_balance, q.receive_amount)
  assert.throws(() => a.call('POST', '/conversions', { from: 'NGN', to: 'USD', amount: '999999' }), /not enough cash/)
})

test('market hours: open in the session, closed at night and at the weekend', () => {
  assert.equal(isMarketOpen('NG', new Date('2026-12-02T10:00:00Z')), true) // 11:00 Lagos
  assert.equal(isMarketOpen('NG', new Date('2026-12-02T13:30:00Z')), false) // 14:30 Lagos
  assert.equal(isMarketOpen('US', new Date('2026-12-02T14:29:00Z')), false) // 09:29 New York
  assert.equal(isMarketOpen('US', new Date('2026-12-02T14:30:00Z')), true)
  assert.equal(isMarketOpen('KE', new Date('2026-12-05T08:00:00Z')), false) // Saturday
})

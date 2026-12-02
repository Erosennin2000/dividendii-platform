import test from 'node:test'
import assert from 'node:assert/strict'
import { mockRequest } from '../src/bluum/mock.js'

test('an investor id the sample service has never seen is taken on as an approved sample account', () => {
  const id = 'inv_unknown_from_live_database'
  const wallets = mockRequest({ method: 'GET', path: `/investors/${id}/wallets` })
  assert.equal(wallets.data.length, 3)
  const dep = mockRequest({ method: 'POST', path: `/investors/${id}/deposits`, body: { currency: 'NGN', amount: '500000.00', method: 'manual_bank_transfer' }, idempotencyKey: 'a1' })
  assert.ok(dep.id)
})

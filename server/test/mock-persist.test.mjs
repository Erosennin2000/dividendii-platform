import test from 'node:test'
import assert from 'node:assert/strict'
import { mockRequest, snapshotMock, restoreMock, resetMock } from '../src/bluum/mock.js'

test('the sample Bluum survives being forgotten and restored, as on a host with no memory between requests', () => {
  const inv = 'inv_persist_test_account'
  // A deposit is created and received.
  const dep = mockRequest({ method: 'POST', path: `/investors/${inv}/deposits`, body: { currency: 'NGN', amount: '500000.00', method: 'manual_bank_transfer' }, idempotencyKey: 'p1' })
  mockRequest({ method: 'POST', path: `/investors/${inv}/deposits/${dep.id}/simulate`, body: { action: 'complete' } })
  const saved = snapshotMock()

  // The host forgets everything (a new instance starts).
  resetMock()
  const wallet = (id) => mockRequest({ method: 'GET', path: `/investors/${id}/wallets` }).data.find((w) => w.currency === 'NGN')
  assert.equal(wallet(inv).balance, '0.00', 'a forgotten account starts empty')

  // The next request loads what was saved.
  restoreMock(saved)
  assert.equal(wallet(inv).balance, '500000.00')
  const list = mockRequest({ method: 'GET', path: `/investors/${inv}/deposits` }).data
  assert.equal(list.length, 1)
  assert.equal(list[0].status, 'completed')
})

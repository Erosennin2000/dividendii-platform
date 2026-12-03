// Wallets, bank details, deposits and withdrawals.
//
// Bluum creates a USD, an NGN and a KES wallet for every investor. Deposits
// and withdrawals need an Idempotency-Key, which this server generates per
// attempt so a customer tapping twice cannot pay twice.

import { Router } from 'express'
import { wallets, fundingSources, deposits, withdrawals, investors, conversions } from '../bluum/api.js'
import { newIdempotencyKey, bluumMode } from '../bluum/client.js'
import { tellSample, money } from '../notify.js'
import { route, badRequest } from '../errors.js'
import { requireInvestor, idempotent, ok, logAction } from '../middleware.js'
import { MARKETS, MAX_AMOUNT } from '../config.js'

const router = Router()

const CURRENCIES = ['USD', 'NGN', 'KES']

// Which payment methods make sense in which wallet. ACH and card are US-dollar
// rails; naira and shilling wallets are funded by bank transfer. The same
// table sits in the screens, so a customer is only offered what will work.
export const DEPOSIT_METHODS = {
  USD: ['ach', 'card', 'wire', 'international_wire'],
  NGN: ['manual_bank_transfer'],
  KES: ['manual_bank_transfer'],
}
export const WITHDRAWAL_METHODS = {
  USD: ['ach', 'wire', 'international_wire'],
  NGN: ['manual_bank_transfer'],
  KES: ['manual_bank_transfer'],
}

router.get(
  '/wallets',
  requireInvestor,
  route(async (req, res) => {
    const result = await wallets.list(req.user.investor_id)
    const items = result.data || []
    ok(res, items, {
      // Which market each currency buys, so the UI can explain it.
      currencies: items.map((w) => ({
        currency: w.currency,
        market: Object.values(MARKETS).find((m) => m.currency === w.currency)?.name || null,
        deposit_methods: DEPOSIT_METHODS[w.currency] || [],
        withdrawal_methods: WITHDRAWAL_METHODS[w.currency] || [],
      })),
    })
  }),
)

router.get(
  '/transactions',
  requireInvestor,
  route(async (req, res) => {
    const result = await investors.transactions(req.user.investor_id, {
      type: req.query?.type,
      limit: req.query?.limit || 50,
    })
    ok(res, result.data || [])
  }),
)

const SIGN = { NGN: '₦', USD: '$', KES: 'KSh' }
function checkCeiling(amount, currency) {
  const most = MAX_AMOUNT[currency]
  if (most && Number(amount) > most) {
    throw badRequest(`The most you can move at once is ${SIGN[currency]}${most.toLocaleString('en-NG')}.`)
  }
}

// Account number shapes: Nigeria's NUBAN is ten digits; the others vary.
const ACCOUNT_NUMBER = {
  NGN: [/^\d{10}$/, 'A Nigerian account number has exactly 10 digits.'],
  KES: [/^\d{6,16}$/, 'Enter the account number: 6 to 16 digits.'],
  USD: [/^\d{4,17}$/, 'Enter the account number: 4 to 17 digits.'],
}

// ---------------------------------------------------------------------------
// Converting between wallets. Sample only until Bluum or a partner offers it.
// ---------------------------------------------------------------------------
function conversionBody(body) {
  if (bluumMode() !== 'mock') throw badRequest('Converting between wallets is not available yet.')
  const { from, to, amount } = body || {}
  if (!CURRENCIES.includes(from) || !CURRENCIES.includes(to) || from === to) throw badRequest('Choose two different wallets.')
  if (!(Number(amount) > 0)) throw badRequest('Enter how much you want to convert.')
  return { from, to, amount: String(amount) }
}
router.post(
  '/conversions/quote',
  requireInvestor,
  route(async (req, res) => ok(res, await conversions.quote(req.user.investor_id, conversionBody(req.body)))),
)
router.post(
  '/conversions',
  requireInvestor,
  idempotent('conversions.create'),
  route(async (req, res) => {
    const body = conversionBody(req.body)
    const result = await conversions.create(req.user.investor_id, body, req.idempotencyKey || newIdempotencyKey())
    logAction(req, 'conversion.created', `${result.id} ${body.from} to ${body.to} ${body.amount}`)
    ok(res, result)
  }),
)

// ---------------------------------------------------------------------------
// Bank accounts
// ---------------------------------------------------------------------------
router.get(
  '/funding-sources',
  requireInvestor,
  route(async (req, res) => ok(res, (await fundingSources.list(req.user.investor_id)).data || [])),
)

router.get(
  '/banks',
  route(async (req, res) => ok(res, (await fundingSources.banks({ country: req.query?.country })).data || [])),
)

router.post(
  '/funding-sources',
  requireInvestor,
  route(async (req, res) => {
    const { currency } = req.body || {}
    if (currency && !CURRENCIES.includes(currency)) throw badRequest('That currency is not supported.')
    const b = req.body || {}
    // Only the fields Bluum documents, so nothing stray is passed through.
    const type = b.type === 'plaid' ? 'plaid' : 'manual'
    const payload =
      type === 'plaid'
        ? { type, public_token: b.public_token }
        : {
            type,
            bank_name: b.bank_name,
            account_holder_name: b.account_holder_name,
            account_number: b.account_number,
            bank_account_type: b.bank_account_type || undefined,
            routing_number: b.routing_number || undefined,
            swift_code: b.swift_code || undefined,
            iban: b.iban || undefined,
            bank_code: b.bank_code || undefined,
            country: b.country || undefined,
            currency: b.currency || undefined,
          }
    if (type === 'manual' && (!payload.bank_name || !payload.account_holder_name || !payload.account_number)) {
      throw badRequest('Enter the bank, the name on the account and the account number.')
    }
    if (type === 'manual') {
      const cur = payload.currency || 'USD'
      payload.account_holder_name = String(payload.account_holder_name).trim()
      payload.account_number = String(payload.account_number).trim()
      if (!/\p{L}{2}/u.test(payload.account_holder_name) || payload.account_holder_name.length > 70) {
        throw badRequest('Enter the name on the account, as the bank has it.')
      }
      const [shape, words] = ACCOUNT_NUMBER[cur] || ACCOUNT_NUMBER.USD
      if (!shape.test(payload.account_number)) throw badRequest(words)
      if (cur === 'USD' && !/^\d{9}$/.test(String(payload.routing_number || ''))) {
        throw badRequest('Enter the 9 digit routing number.')
      }
    }
    const created = await fundingSources.connect(req.user.investor_id, payload)
    logAction(req, 'funding_source.connected', created.id)
    ok(res, created)
  }),
)

router.patch(
  '/funding-sources/:id',
  requireInvestor,
  route(async (req, res) => {
    const updated = await fundingSources.update(req.user.investor_id, req.params.id, req.body || {})
    logAction(req, 'funding_source.updated', req.params.id)
    ok(res, updated)
  }),
)

router.delete(
  '/funding-sources/:id',
  requireInvestor,
  route(async (req, res) => {
    await fundingSources.remove(req.user.investor_id, req.params.id)
    logAction(req, 'funding_source.removed', req.params.id)
    ok(res, { removed: true })
  }),
)

// ---------------------------------------------------------------------------
// Deposits
// ---------------------------------------------------------------------------
router.get(
  '/deposits',
  requireInvestor,
  route(async (req, res) => ok(res, (await deposits.list(req.user.investor_id)).data || [])),
)

router.post(
  '/deposits',
  requireInvestor,
  idempotent('deposits.create'),
  route(async (req, res) => {
    const { amount, currency, method, funding_source_id, description } = req.body || {}
    if (!(Number(amount) > 0)) throw badRequest('Enter how much you want to add.')
    if (!CURRENCIES.includes(currency)) throw badRequest('Choose a currency.')
    checkCeiling(amount, currency)
    if (!(DEPOSIT_METHODS[currency] || []).includes(method)) throw badRequest('That way of paying is not available for this wallet.')
    if (method === 'ach' && !funding_source_id) throw badRequest('Choose the bank account to debit.')

    const deposit = await deposits.create(
      req.user.investor_id,
      {
        amount: String(amount),
        currency,
        method,
        funding_source_id: method === 'ach' ? funding_source_id : undefined,
        description: description || 'Deposit to Dividendii Investments',
      },
      // One key per attempt. Reusing it is only right when retrying the same
      // attempt, which the guard above handles.
      req.idempotencyKey || newIdempotencyKey(),
    )
    logAction(req, 'deposit.created', `${deposit.id} ${currency} ${amount} by ${method}`)
    await tellSample(req.user.id, deposit.status === 'completed'
      ? { kind: 'money', title: 'Your deposit has arrived', body: `${money(amount, currency)} is now in your wallet.`, link: '/money/transactions' }
      : { kind: 'money', title: 'Deposit started', body: `We are waiting for ${money(amount, currency)} to arrive.`, link: '/money' })
    ok(res, deposit)
  }),
)

router.get(
  '/deposits/:id',
  requireInvestor,
  route(async (req, res) => ok(res, await deposits.get(req.user.investor_id, req.params.id))),
)

// The PDF of bank details for a manual transfer.
router.get(
  '/deposits/:id/wire-details',
  requireInvestor,
  route(async (req, res) => ok(res, await deposits.wireDetails(req.user.investor_id, req.params.id))),
)

router.post(
  '/deposits/:id/cancel',
  requireInvestor,
  route(async (req, res) => {
    const result = await deposits.cancel(req.user.investor_id, req.params.id)
    logAction(req, 'deposit.cancelled', req.params.id)
    await tellSample(req.user.id, { kind: 'money', title: 'Deposit cancelled', body: 'That deposit was cancelled.', link: '/money' })
    ok(res, result)
  }),
)

// Sandbox only: mark a pending deposit as received, so the rest of the flow
// can be tested without moving real money.
router.post(
  '/deposits/:id/simulate',
  requireInvestor,
  route(async (req, res) => {
    if (bluumMode() === 'live' && process.env.BLUUM_ENV === 'production') {
      throw badRequest('Simulating a deposit is only possible in the sandbox.')
    }
    const done = await deposits.simulate(req.user.investor_id, req.params.id, req.body || {})
    if (done?.status === 'completed') {
      await tellSample(req.user.id, { kind: 'money', title: 'Your deposit has arrived', body: `${money(done.amount, done.currency)} is now in your wallet.`, link: '/money/transactions' })
    }
    ok(res, done)
  }),
)

// ---------------------------------------------------------------------------
// Withdrawals. Always quote first so the fee is seen before confirming.
// ---------------------------------------------------------------------------
router.post(
  '/withdrawals/quote',
  requireInvestor,
  route(async (req, res) => {
    const { amount, currency, method } = req.body || {}
    if (!(Number(amount) > 0)) throw badRequest('Enter how much you want to withdraw.')
    if (!CURRENCIES.includes(currency)) throw badRequest('Choose a currency.')
    if (!(WITHDRAWAL_METHODS[currency] || []).includes(method)) throw badRequest('Choose how the money should be sent.')
    ok(res, await withdrawals.quote(req.user.investor_id, { amount: String(amount), currency, method }))
  }),
)

router.post(
  '/withdrawals',
  requireInvestor,
  idempotent('withdrawals.create'),
  route(async (req, res) => {
    const { amount, currency, funding_source_id, method } = req.body || {}
    if (!(Number(amount) > 0)) throw badRequest('Enter how much you want to withdraw.')
    if (!CURRENCIES.includes(currency)) throw badRequest('Choose a currency.')
    if (!(WITHDRAWAL_METHODS[currency] || []).includes(method)) throw badRequest('Choose how the money should be sent.')
    if (!funding_source_id) throw badRequest('Choose where the money should go.')

    const wd = await withdrawals.create(
      req.user.investor_id,
      { amount: String(amount), currency, method, funding_source_id },
      req.idempotencyKey || newIdempotencyKey(),
    )
    logAction(req, 'withdrawal.created', `${wd.id} ${currency} ${amount}`)
    await tellSample(req.user.id, { kind: 'money', title: 'Withdrawal requested', body: `${money(amount, currency)} is on its way out of your wallet.`, link: '/money/transactions' })
    ok(res, wd)
  }),
)

router.get(
  '/withdrawals/:id',
  requireInvestor,
  route(async (req, res) => ok(res, await withdrawals.get(req.user.investor_id, req.params.id))),
)

router.post(
  '/withdrawals/:id/cancel',
  requireInvestor,
  route(async (req, res) => {
    const result = await withdrawals.cancel(req.user.investor_id, req.params.id)
    logAction(req, 'withdrawal.cancelled', req.params.id)
    await tellSample(req.user.id, { kind: 'money', title: 'Withdrawal cancelled', body: 'That withdrawal was cancelled and the money is back in your wallet.', link: '/money' })
    ok(res, result)
  }),
)

router.get(
  '/withdrawals',
  requireInvestor,
  route(async (req, res) => ok(res, (await withdrawals.list(req.user.investor_id)).data || [])),
)

export default router

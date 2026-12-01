// Bluum's webhooks. This is how the platform learns that anything happened:
// an order filled, a deposit arrived, an account was approved, a coupon was
// paid. Nothing is polled.
//
// The order of work matters:
//   1. verify the signature on the raw body, before parsing
//   2. store the event, and stop if it has been seen before
//   3. answer 200 straight away, so Bluum does not retry
//   4. then act on it
//
// An event we have no handler for is still stored. It is not an error.

import { Router } from 'express'
import { verifyWebhookSignature } from '../bluum/signature.js'
import { webhookEvents, users, gifts, orderTags, notices } from '../db/index.js'
import { sendMail } from '../mail.js'
import { ok, requireStaff } from '../middleware.js'
import { config } from '../config.js'

const router = Router()

// The events this platform subscribes to. Bluum has no wildcards, so each
// name is registered exactly as Bluum spells it (GET /webhooks/event-types is
// the authority; the registration script checks against it).
export const SUBSCRIBED_EVENTS = [
  'investor.status.updated',
  'brokerage_account.status.updated',
  'kyc.verification.approved',
  'kyc.verification.rejected',
  'kyc.documents.requested',
  'kyc.documents.submitted',
  'transfer.deposit.initiated',
  'transfer.deposit.received',
  'transfer.deposit.completed',
  'transfer.deposit.failed',
  'transfer.deposit.canceled',
  'transfer.deposit.expired',
  'transfer.withdrawal.initiated',
  'transfer.withdrawal.submitted',
  'transfer.withdrawal.completed',
  'transfer.withdrawal.failed',
  'transfer.withdrawal.canceled',
  'transfer.withdrawal.returned',
  'order.pending',
  'order.filled',
  'order.partially_filled',
  'order.canceled',
  'order.failed',
  'order.expired',
  'subscription.created',
  'subscription.withdrawn',
  'subscription.partially_allotted',
  'subscription.fully_allotted',
  'subscription.rejected',
  'subscription.refunded',
]

router.post('/bluum', async (req, res) => {
  // req.rawBody is set in index.js by the JSON parser's verify hook.
  const raw = req.rawBody || Buffer.from('')
  const check = verifyWebhookSignature(raw, req.header('X-Bluum-Signature'))

  const payload = req.body || {}
  const eventType = payload.type || payload.event || 'unknown'
  const eventId = payload.id || payload.event_id || null

  // A bad signature is recorded and refused. It is never acted on.
  if (!check.ok) {
    await webhookEvents
      .store({ eventId, eventType, signatureOk: false, payload })
      .catch((e) => console.error('could not store rejected webhook', e))
    console.warn(`[webhook] rejected ${eventType}: ${check.reason}`)
    // 400 rather than 401, so Bluum does not retry a body we will never trust.
    return res.status(400).json({ error: { code: 'bad_signature', message: 'Signature check failed.' } })
  }

  let row = await webhookEvents.store({ eventId, eventType, signatureOk: true, payload })
  if (!row) {
    // Seen before. If it was handled, ignore it. If handling failed last time,
    // this retry is the chance to do the work, so it is processed again.
    const earlier = await webhookEvents.findByEventId(eventId)
    if (earlier && earlier.processed_at && !earlier.error) {
      return res.status(200).json({ received: true, duplicate: true })
    }
    row = earlier
  }
  if (!row) return res.status(200).json({ received: true })

  // The work is done before answering: a serverless instance can be frozen as
  // soon as the response is sent. Handlers are short. A failure answers 500 so
  // Bluum retries, and the retry is reprocessed because the failure is kept.
  try {
    await handleEvent(eventType, payload)
    await webhookEvents.markProcessed(row.id)
    return res.status(200).json({ received: true })
  } catch (error) {
    console.error(`[webhook] ${eventType} failed`, error)
    await webhookEvents.markProcessed(row.id, String(error?.message || error))
    return res.status(500).json({ error: { code: 'handler_failed', message: 'Stored, but not yet handled.' } })
  }
})

const SYMBOLS = { NGN: '₦', USD: '$', KES: 'KSh ', GBP: '£', EUR: '€', GHS: 'GH₵' }
const fmt = (amount, currency) =>
  amount === undefined || amount === null
    ? ''
    : `${SYMBOLS[currency] || `${currency || ''} `}${Number(amount).toLocaleString('en-NG', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

// What the customer is told, in plain words. null means nothing to say.
function noticeFor(type, d) {
  const money = fmt(d.amount, d.currency)
  switch (type) {
    case 'kyc.verification.approved':
      return { kind: 'account', title: 'Identity confirmed', body: 'Your identity check was approved. We will tell you as soon as your account is open.', link: '/account' }
    case 'kyc.verification.rejected':
      return { kind: 'account', title: 'We could not confirm your identity', body: 'The identity check was not approved. Please contact support so we can help.', link: '/open-account' }
    case 'kyc.documents.requested':
      return { kind: 'account', title: 'We need another document', body: 'Please open your account page to see what to send.', link: '/open-account' }
    case 'kyc.documents.submitted':
      return { kind: 'account', title: 'Document received', body: 'Thank you. We are checking it now.', link: '/open-account' }
    case 'transfer.deposit.completed':
      return { kind: 'money', title: 'Your deposit has arrived', body: `${money} is now in your wallet.`, link: '/money/transactions' }
    case 'transfer.deposit.failed':
      return { kind: 'money', title: 'Your deposit did not go through', body: `${money} was not received. Nothing has been added to your wallet.`, link: '/money' }
    case 'transfer.deposit.expired':
      return { kind: 'money', title: 'Your deposit reference has expired', body: 'The reference code is no longer valid. If you have not sent the money, start a new deposit.', link: '/money' }
    case 'transfer.deposit.canceled':
      return { kind: 'money', title: 'Deposit cancelled', body: 'That deposit was cancelled.', link: '/money' }
    case 'transfer.withdrawal.completed':
      return { kind: 'money', title: 'Your withdrawal has been sent', body: `${money} has been paid out.`, link: '/money/transactions' }
    case 'transfer.withdrawal.failed':
      return { kind: 'money', title: 'Your withdrawal did not go through', body: 'The money has not left your wallet. Please check your bank details and try again.', link: '/money' }
    case 'transfer.withdrawal.returned':
      return { kind: 'money', title: 'Your withdrawal came back', body: 'Your bank returned the payment. The money has been returned to your wallet.', link: '/money' }
    case 'transfer.withdrawal.canceled':
      return { kind: 'money', title: 'Withdrawal cancelled', body: 'That withdrawal was cancelled and the money is back in your wallet.', link: '/money' }
    case 'order.filled':
      return { kind: 'trade', title: 'Your order was filled', body: `${d.symbol || 'Your order'} was ${d.side === 'sell' ? 'sold' : 'bought'}.`, link: '/orders' }
    case 'order.partially_filled':
      return { kind: 'trade', title: 'Your order was partly filled', body: `Part of your ${d.symbol || ''} order has been filled. The rest is still open.`, link: '/orders' }
    case 'order.canceled':
      return { kind: 'trade', title: 'Your order was cancelled', body: `${d.symbol || 'Your order'} was cancelled. Nothing was bought or sold for the unfilled part.`, link: '/orders' }
    case 'order.expired':
      return { kind: 'trade', title: 'Your order expired', body: `${d.symbol || 'Your order'} was not filled before it expired, so it ended without trading.`, link: '/orders' }
    case 'order.failed':
      return { kind: 'trade', title: 'Your order could not be placed', body: `${d.symbol || 'Your order'} failed. Nothing was bought or sold.`, link: '/orders' }
    case 'subscription.fully_allotted':
      return { kind: 'offer', title: 'You were allotted your units', body: 'Your application for the public offer was fully allotted.', link: '/offers' }
    case 'subscription.partially_allotted':
      return { kind: 'offer', title: 'You were allotted some of your units', body: 'Your application was partly allotted. The rest of the money is returned to your wallet.', link: '/offers' }
    case 'subscription.rejected':
      return { kind: 'offer', title: 'Your application was not successful', body: 'You were not allotted any units. The money held for it is returned to your wallet.', link: '/offers' }
    case 'subscription.refunded':
      return { kind: 'offer', title: 'Money returned from an offer', body: 'The money held for your application is back in your wallet.', link: '/money' }
    default:
      return null
  }
}

async function tell(userId, notice) {
  if (!notice) return
  const user = await users.findById(userId)
  await notices.add({ userId, ...notice })
  // Email is best effort. A mail problem must not fail the webhook.
  if (user?.email) {
    sendMail({ to: user.email, subject: notice.title, text: `${notice.body}\n\nDividendii Investments` }).catch((e) =>
      console.error('[webhook] email failed', e.message),
    )
  }
}

async function handleEvent(type, payload) {
  const data = payload.data || payload
  const investorId = data.investor_id || data.id
  const user = investorId ? await users.findByInvestorId(investorId) : null

  switch (type) {
    case 'investor.status.updated':
    case 'brokerage_account.status.updated': {
      if (user && data.status) await users.update(user.id, { investor_status: String(data.status).toLowerCase() })
      if (user && type === 'investor.status.updated') {
        const status = String(data.status || '').toLowerCase()
        if (status === 'active') await tell(user.id, { kind: 'account', title: 'Your account is open', body: 'You can now add money and start investing.', link: '/' })
        if (status === 'suspended') await tell(user.id, { kind: 'account', title: 'Your account is on hold', body: 'You cannot trade or move money while it is on hold. Please contact support.', link: '/account' })
        if (status === 'declined') await tell(user.id, { kind: 'account', title: 'We could not open your account', body: 'Please contact support so we can look into it with you.', link: '/open-account' })
      }
      return
    }

    case 'kyc.documents.requested':
      if (user) await users.update(user.id, { investor_status: 'awaiting_documents' })
      break
    case 'kyc.documents.submitted':
      if (user) await users.update(user.id, { investor_status: 'under_review' })
      break

    case 'order.filled':
    case 'order.partially_filled': {
      // If this order was a gift, mark the gift delivered.
      const clientOrderId = data.client_order_id
      const tag = clientOrderId ? await orderTags.find(clientOrderId) : null
      if (tag?.gift_id && type === 'order.filled') await gifts.update(tag.gift_id, { status: 'delivered' })
      break
    }

    case 'order.canceled':
    case 'order.expired':
    case 'order.failed': {
      const clientOrderId = data.client_order_id
      const tag = clientOrderId ? await orderTags.find(clientOrderId) : null
      if (tag?.gift_id) await gifts.update(tag.gift_id, { status: 'awaiting_funding' })
      break
    }

    case 'order.pending':
    case 'transfer.deposit.initiated':
    case 'transfer.deposit.received':
    case 'transfer.withdrawal.initiated':
    case 'transfer.withdrawal.submitted':
    case 'subscription.created':
    case 'subscription.withdrawn':
      // The screens read the current state when they open. Nothing to say.
      return

    default:
      if (!noticeFor(type, data)) console.log(`[webhook] no handler for ${type}; stored only`)
  }

  if (user) await tell(user.id, noticeFor(type, data))
}

// For the staff page: what has arrived lately, and whether the secret is set.
router.get('/recent', requireStaff, async (_req, res) => {
  const events = await webhookEvents.recent(50)
  ok(
    res,
    events.map((e) => ({
      id: e.id,
      event_id: e.event_id,
      event_type: e.event_type,
      signature_ok: e.signature_ok,
      received_at: e.received_at,
      processed_at: e.processed_at,
      error: e.error,
    })),
    {
      secret_configured: Boolean(config.bluum.webhookSecret),
      subscribed_events: SUBSCRIBED_EVENTS,
    },
  )
})

export default router

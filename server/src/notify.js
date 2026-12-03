// Telling a customer something happened: a notice in the app, and an email if
// they have not switched that kind off in Preferences.
//
// With the real Bluum, the webhooks do this. The sample service sends no
// webhooks, so the routes call tellSample() themselves.

import { users, notices, userData } from './db/index.js'
import { sendMail } from './mail.js'
import { bluumMode } from './bluum/client.js'

const PREF_FOR_KIND = { money: 'money', trade: 'orders' }

export async function tell(userId, notice) {
  if (!notice) return
  const user = await users.findById(userId)
  await notices.add({ userId, ...notice })
  const key = PREF_FOR_KIND[notice.kind]
  if (key) {
    const prefs = await userData.get(userId, 'preferences')
    if (prefs?.notify?.[key] === false) return
  }
  // Email is best effort. A mail problem must not fail the action.
  if (user?.email) {
    await sendMail({ to: user.email, subject: notice.title, text: `${notice.body}\n\nDividendii Investments` }).catch((e) =>
      console.error('[notify] email failed', e.message),
    )
  }
}

const SYMBOLS = { NGN: '₦', USD: '$', KES: 'KSh ' }
export const money = (amount, currency) =>
  `${SYMBOLS[currency] || `${currency || ''} `}${Math.abs(Number(amount)).toLocaleString('en-NG', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

export async function tellSample(userId, notice) {
  if (bluumMode() !== 'mock') return
  await tell(userId, notice).catch((e) => console.error('[notify] failed', e.message))
}

export function orderNotice(order, event = 'placed') {
  const what = order?.symbol || 'Your order'
  const link = '/orders'
  if (event === 'cancelled') return { kind: 'trade', title: 'Your order was cancelled', body: `${what}: nothing more will be bought or sold on that order.`, link }
  if (order?.status === 'filled') return { kind: 'trade', title: 'Your order was filled', body: `${what} was ${order.side === 'sell' ? 'sold' : 'bought'}.`, link }
  return { kind: 'trade', title: 'Your order was placed', body: `${what}: your ${order?.side === 'sell' ? 'sell' : 'buy'} order is waiting to be filled.`, link }
}

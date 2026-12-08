// A stand-in for Bluum, used when BLUUM_MODE=mock.
//
// It exists so the whole platform can be built, run and demonstrated before
// sandbox keys arrive. It copies Bluum's shapes and rules closely enough that
// switching to live keys changes no screen and no route:
//
//   - money and quantities are strings, as Bluum returns them
//   - ids carry Bluum's prefixes (inv_, wlt_, dep_, ord_, pos_, off_, sub_)
//   - lists come back in the { object: 'list', data: [...], has_more } envelope
//   - sells use the settled quantity only, and refuse otherwise (BLUM-400-017)
//   - bonds refuse market orders and price in percent of par
//   - notional orders are market buys on fractionable assets only
//
// Everything in here is invented sample data. No real prices, no real
// companies' figures, no real bank details.

import { randomUUID } from 'node:crypto'
import { BluumError } from '../errors.js'
import { isMarketOpen } from '../market-hours.js'

const id = (prefix) => `${prefix}_${randomUUID().replace(/-/g, '').slice(0, 26)}`
const money = (n) => Number(n).toFixed(2)
const nowIso = () => new Date().toISOString()
const list = (data) => ({ object: 'list', data, has_more: false })

// ---------------------------------------------------------------------------
// Sample catalogue
// ---------------------------------------------------------------------------
const ASSET_SEED = [
  // Nigeria (XNSA, NGN)
  ['DANGCEM', 'Dangote Cement', 'equity', 'ng', 'NGN', 'XNSA', 480.0, true],
  ['SEPLAT', 'Seplat Energy', 'equity', 'ng', 'NGN', 'XNSA', 5420.0, true],
  ['STANBIC', 'Stanbic IBTC Holdings', 'equity', 'ng', 'NGN', 'XNSA', 78.4, true],
  ['MTNN', 'MTN Nigeria Communications', 'equity', 'ng', 'NGN', 'XNSA', 420.5, true],
  ['GTCO', 'Guaranty Trust Holding', 'equity', 'ng', 'NGN', 'XNSA', 61.9, true],
  ['ZENITHBANK', 'Zenith Bank', 'equity', 'ng', 'NGN', 'XNSA', 52.3, true],
  ['NESTLE', 'Nestle Nigeria', 'equity', 'ng', 'NGN', 'XNSA', 1210.0, true],
  ['SERESNGX30', 'Sample NGX 30 ETF', 'etf', 'ng', 'NGN', 'XNSA', 28.4, true],
  // United States (XNAS/XNYS, USD)
  ['AAPL', 'Apple Inc.', 'equity', 'us', 'USD', 'XNAS', 228.4, true],
  ['MSFT', 'Microsoft Corporation', 'equity', 'us', 'USD', 'XNAS', 412.6, true],
  ['NVDA', 'NVIDIA Corporation', 'equity', 'us', 'USD', 'XNAS', 142.8, true],
  ['KO', 'The Coca-Cola Company', 'equity', 'us', 'USD', 'XNYS', 62.15, true],
  ['VOO', 'Vanguard S&P 500 ETF', 'etf', 'us', 'USD', 'XNYS', 528.9, true],
  ['SCHD', 'Schwab US Dividend Equity ETF', 'etf', 'us', 'USD', 'XNYS', 27.85, true],
  // Kenya (XNAI, KES)
  ['SCOM', 'Safaricom', 'equity', 'ke', 'KES', 'XNAI', 17.65, true],
  ['EQTY', 'Equity Group Holdings', 'equity', 'ke', 'KES', 'XNAI', 44.9, true],
  ['KCB', 'KCB Group', 'equity', 'ke', 'KES', 'XNAI', 38.15, true],
]

// Bonds price in percent of par and trade in face value.
const BOND_SEED = [
  ['912797LK9', 'US Treasury Bill, sample 3-month', 'bill', 'us', 'USD', 99.42, 1000, 'treasury'],
  ['91282CJK8', 'US Treasury Note, sample 2-year', 'note', 'us', 'USD', 99.875, 1000, 'treasury'],
  ['037833EN2', 'Sample Corporate Note 2031', 'bond', 'us', 'USD', 101.25, 2000, 'corporate'],
  // Sample sovereign bonds in the other two currencies, so the bond shelf has
  // all three markets. Coupons, yields and dates are invented.
  ['FGN2034', 'Federal Government of Nigeria 2034', 'bond', 'ng', 'NGN', 98.4, 1000, 'treasury', { coupon: '18.500', maturity: '2034-03-15', ytm: '17.80', accrued: '1.85' }],
  ['FGN2031', 'Federal Government of Nigeria 2031', 'bond', 'ng', 'NGN', 96.2, 1000, 'treasury', { coupon: '16.250', maturity: '2031-04-18', ytm: '17.10', accrued: '0.95' }],
  ['FGN2027', 'Federal Government of Nigeria 2027', 'bond', 'ng', 'NGN', 99.1, 1000, 'treasury', { coupon: '17.000', maturity: '2027-01-18', ytm: '17.60', accrued: '3.10' }],
  ['UST2034', 'US Treasury Note 2034', 'note', 'us', 'USD', 99.6, 1000, 'treasury', { coupon: '4.250', maturity: '2034-02-15', ytm: '4.31', accrued: '0.31' }],
  ['GOK2031', 'Government of Kenya 2031', 'bond', 'ke', 'KES', 97.1, 50000, 'treasury', { coupon: '13.200', maturity: '2031-06-10', ytm: '13.90', accrued: '0.70' }],
]

function buildAssets() {
  const out = new Map()
  for (const [symbol, name, cls, country, currency, venue, price, fractionable] of ASSET_SEED) {
    out.set(symbol, {
      id: randomUUID(),
      object: 'asset',
      symbol,
      name,
      class: cls,
      country,
      currency,
      venue,
      status: 'active',
      tradable: true,
      fractionable,
      min_order_size: country === 'us' ? '1.00' : '100.00',
      price: money(price),
    })
  }
  for (const [symbol, name, cls, country, currency, cleanPrice, minIncrement, kind, extra = {}] of BOND_SEED) {
    out.set(symbol, {
      id: randomUUID(),
      object: 'asset',
      symbol,
      name,
      class: cls,
      country,
      currency,
      venue: 'OTC',
      status: 'active',
      tradable: true,
      fractionable: false,
      price: money(cleanPrice), // percent of par
      bond: {
        cusip: symbol,
        issuer_type: kind,
        min_increment: String(minIncrement),
        // A bill pays no coupon: it is bought below face value and redeemed
        // at face value. Notes and bonds pay one twice a year.
        coupon_rate: cls === 'bill' ? null : extra.coupon || (kind === 'treasury' ? '4.250' : '5.600'),
        yield_to_maturity: extra.ytm || null,
        coupon_frequency: cls === 'bill' ? null : 'semi_annual',
        maturity_date: extra.maturity ||
          (cls === 'bill'
            ? new Date(Date.now() + 90 * 864e5).toISOString().slice(0, 10)
            : cls === 'note'
              ? new Date(Date.now() + 2 * 365 * 864e5).toISOString().slice(0, 10)
              : '2031-05-15'),
        accrued_interest: extra.accrued || (cls === 'bill' ? '0.00' : '0.42'), // percent of par, illustrative
        settlement_convention: kind === 'treasury' && country === 'us' ? 'T+1' : 'T+2',
      },
    })
  }
  return out
}

// Same shape as GET /disclosures. The text is a placeholder: the real wording
// is regulated copy and must be shown exactly as Bluum sends it.
const SAMPLE = 'SAMPLE TEXT, NOT FOR USE. Placeholder from the mock service. Bluum returns the real wording, which must be shown word for word.'
const disclosure = (o) => ({
  object: 'disclosure',
  version: '2026-05-08',
  source: 'alpaca',
  kind: 'verbatim_text',
  route: 'all',
  requires_acknowledgement: true,
  agreement_key: null,
  text: SAMPLE,
  ...o,
})
const DISCLOSURES = [
  disclosure({ id: 'investor_agreement_ack', title: 'Customer agreement', step: 'step_9_broker_agreements', agreement_key: 'investor_agreement', text: `${SAMPLE} Customer agreement.` }),
  disclosure({ id: 'margin_disclosure_ack', title: 'Margin disclosure', step: 'step_9_broker_agreements', agreement_key: 'margin_disclosure_acknowledged', text: `${SAMPLE} Margin disclosure.` }),
  disclosure({ id: 'w8ben_certification_ack', title: 'W-8BEN tax certification', step: 'step_7_w8_certification', route: 'international', agreement_key: 'w8ben_certification', text: `${SAMPLE} W-8BEN certification.` }),
  disclosure({ id: 'alpaca_library_form_crs', title: 'Customer relationship summary (Form CRS)', step: 'step_12_post_account', kind: 'pdf_link', url: 'https://example.com/sample-form-crs.pdf', requires_acknowledgement: false, text: undefined }),
  disclosure({ id: 'bluum_platform_terms', title: 'Platform terms', source: 'bluum', step: 'platform_signup', text: `${SAMPLE} Platform terms.` }),
  disclosure({ id: 'fixed_income_risk_ack', title: 'Bond and treasury risk disclosure', step: 'step_fixed_income_enrollment', text: `${SAMPLE} Bonds carry interest rate, credit and liquidity risk.` }),
  disclosure({ id: 'extended_hours_ack', title: 'Extended hours trading', step: 'step_extended_hours', text: `${SAMPLE} Extended hours carry lower liquidity and wider spreads.` }),
]

// The USD wallet terms are not in the public catalogue. Bluum lists them as
// outstanding for an investor, as an html page with a single-use address. The
// customer accepts on Bridge's page, which sends back a signed_agreement_id.
const BRIDGE_TERMS = disclosure({
  id: 'bridge_wallet_tos',
  title: 'USD wallet terms of service',
  source: 'bluum',
  version: '2026-rev-1',
  kind: 'html',
  step: 'platform_signup',
  text: undefined,
})

// Bluum's onboarding routes: us for US tax residents, international for the rest.
const routeMatches = (d, route) => !route || route === 'all' || d.route === 'all' || d.route === route

function buildOfferings() {
  const open = {
    id: id('off'),
    object: 'offering',
    name: 'Sample Infrastructure Plc, initial public offer',
    type: 'ipo',
    status: 'OPEN',
    country: 'ng',
    currency: 'NGN',
    issuer: 'Sample Infrastructure Plc',
    offer_price: '12.50',
    min_subscription_units: '1000',
    max_units_per_investor: '50000',
    withdrawal_allowed: true,
    batch_size: '100',
    window_opens_at: new Date(Date.now() - 3 * 864e5).toISOString(),
    window_closes_at: new Date(Date.now() + 9 * 864e5).toISOString(),
    extended_closes_at: new Date(Date.now() + 9 * 864e5 + 864e5).toISOString(),
    eligible_countries: ['ng', 'ke'],
    summary:
      'Sample offering created by the mock Bluum service so the application flow can be built. Figures are invented.',
  }
  const rights = {
    id: id('off'),
    object: 'offering',
    name: 'Sample Bank Plc, rights issue',
    type: 'rights_issue',
    status: 'ANNOUNCED',
    country: 'ng',
    currency: 'NGN',
    issuer: 'Sample Bank Plc',
    offer_price: '8.00',
    min_subscription_units: '500',
    max_units_per_investor: '20000',
    withdrawal_allowed: true,
    batch_size: '100',
    window_opens_at: new Date(Date.now() + 6 * 864e5).toISOString(),
    window_closes_at: new Date(Date.now() + 20 * 864e5).toISOString(),
    extended_closes_at: new Date(Date.now() + 20 * 864e5 + 864e5).toISOString(),
    eligible_countries: ['ng'],
    summary: 'Sample rights issue from the mock service.',
  }
  const bondOffer = {
    id: id('off'),
    object: 'offering',
    name: 'Sample State Government bond, series III',
    type: 'public_bond',
    status: 'OPEN',
    country: 'ng',
    currency: 'NGN',
    issuer: 'Sample State Government',
    offer_price: '1000.00',
    min_subscription_units: '10',
    max_units_per_investor: '500',
    withdrawal_allowed: false,
    batch_size: '1',
    coupon_rate: '16.50',
    tenor: '7 years',
    window_opens_at: new Date(Date.now() - 1 * 864e5).toISOString(),
    window_closes_at: new Date(Date.now() + 14 * 864e5).toISOString(),
    extended_closes_at: new Date(Date.now() + 14 * 864e5 + 864e5).toISOString(),
    eligible_countries: ['ng'],
    summary: 'Sample public bond offer from the mock service.',
  }
  const allotted = {
    id: id('off'),
    object: 'offering',
    name: 'Sample Agritech Plc, initial public offer',
    type: 'ipo',
    status: 'ALLOTTED',
    country: 'ke',
    currency: 'KES',
    issuer: 'Sample Agritech Plc',
    offer_price: '22.00',
    min_subscription_units: '100',
    max_units_per_investor: '10000',
    withdrawal_allowed: true,
    batch_size: '100',
    window_opens_at: new Date(Date.now() - 40 * 864e5).toISOString(),
    window_closes_at: new Date(Date.now() - 20 * 864e5).toISOString(),
    extended_closes_at: new Date(Date.now() - 20 * 864e5 + 864e5).toISOString(),
    eligible_countries: ['ke'],
    summary: 'Sample closed and allotted offering from the mock service.',
  }
  return [open, bondOffer, rights, allotted]
}

function buildPortfolios() {
  return [
    {
      id: id('ptf'),
      object: 'ptf',
      name: 'Dividendii Nigerian Dividend Leaders',
      status: 'published',
      currency: 'NGN',
      unit_price: '112.40',
      minimum_investment: '5000.00',
      inception_date: '2026-03-02',
      constituents: [
        { symbol: 'DANGCEM', weight: '0.25' },
        { symbol: 'MTNN', weight: '0.25' },
        { symbol: 'GTCO', weight: '0.25' },
        { symbol: 'ZENITHBANK', weight: '0.25' },
      ],
      description: 'Sample curated basket from the mock service. Weights and prices are invented.',
    },
    {
      id: id('ptf'),
      object: 'ptf',
      name: 'Dividendii US Income',
      status: 'published',
      currency: 'USD',
      unit_price: '58.15',
      minimum_investment: '10.00',
      inception_date: '2026-03-02',
      constituents: [
        { symbol: 'SCHD', weight: '0.40' },
        { symbol: 'KO', weight: '0.30' },
        { symbol: 'VOO', weight: '0.30' },
      ],
      description: 'Sample curated basket from the mock service.',
    },
  ]
}

// ---------------------------------------------------------------------------
// In-memory state
// ---------------------------------------------------------------------------
const state = {
  assets: buildAssets(),
  offerings: buildOfferings(),
  portfolios: buildPortfolios(),
  investors: new Map(), // inv_ -> investor
  wallets: new Map(), // inv_ -> [wallet]
  deposits: new Map(), // inv_ -> [deposit]
  withdrawals: new Map(),
  fundingSources: new Map(),
  orders: new Map(), // inv_ -> [order]
  positions: new Map(), // inv_ -> [position]
  transactions: new Map(),
  subscriptions: new Map(),
  acceptances: new Map(),
  holdings: new Map(), // inv_ -> [ptf holding]
}

const CURRENCIES = ['USD', 'NGN', 'KES']

function createWallets(investorId) {
  const wallets = CURRENCIES.map((currency) => ({
    id: id('wlt'),
    object: 'wallet',
    investor_id: investorId,
    currency,
    balance: '0.00',
    available_balance: '0.00',
    reserved_balance: '0.00',
    pending_balance: '0.00',
    cash_withdrawable: '0.00',
    updated_at: nowIso(),
  }))
  state.wallets.set(investorId, wallets)
  return wallets
}

const walletFor = (investorId, currency) =>
  (state.wallets.get(investorId) || []).find((w) => w.currency === currency)

// Bluum's rule: balance is available plus reserved. Cash that is only held
// for an application or an open order is reserved, and cannot be withdrawn.
function syncWallet(w) {
  w.balance = money(Number(w.available_balance) + Number(w.reserved_balance))
  w.cash_withdrawable = money(Math.max(Number(w.available_balance), 0))
  w.updated_at = nowIso()
}

function credit(investorId, currency, amount) {
  const w = walletFor(investorId, currency)
  if (!w) return
  w.available_balance = money(Number(w.available_balance) + Number(amount))
  syncWallet(w)
}

function debit(investorId, currency, amount) {
  const w = walletFor(investorId, currency)
  if (!w) throw mockError(400, 'BLUM-400-001', `The investor has no ${currency} wallet.`)
  if (Number(w.available_balance) < Number(amount)) {
    throw mockError(400, 'BLUM-400-028', 'Insufficient funds in the wallet.')
  }
  w.available_balance = money(Number(w.available_balance) - Number(amount))
  syncWallet(w)
}

function reserve(investorId, currency, amount) {
  const w = walletFor(investorId, currency)
  if (!w) throw mockError(400, 'BLUM-400-001', `The investor has no ${currency} wallet.`)
  if (Number(w.available_balance) < Number(amount)) {
    throw mockError(400, 'BLUM-400-028', 'Insufficient funds in the wallet.')
  }
  w.available_balance = money(Number(w.available_balance) - Number(amount))
  w.reserved_balance = money(Number(w.reserved_balance) + Number(amount))
  syncWallet(w)
}

function release(investorId, currency, amount) {
  const w = walletFor(investorId, currency)
  if (!w) return
  w.reserved_balance = money(Number(w.reserved_balance) - Number(amount))
  w.available_balance = money(Number(w.available_balance) + Number(amount))
  syncWallet(w)
}

// Held money that has now been spent leaves the wallet for good.
function spendReserved(investorId, currency, amount) {
  const w = walletFor(investorId, currency)
  if (!w) return
  w.reserved_balance = money(Number(w.reserved_balance) - Number(amount))
  syncWallet(w)
}

// Gives back the money kept for an order that will not fill. Orders saved
// before holds were introduced had the money taken out, so it is paid back.
function releaseOrderHold(investorId, order) {
  if (order.side !== 'buy' || !order.held) return
  if (order.held.reserved) release(investorId, order.held.currency, order.held.amount)
  else credit(investorId, order.held.currency, order.held.amount)
  order.held = null
}

const OPEN_ORDER = ['pending', 'partial', 'pending_cancel']

// Shares already promised to open sell orders cannot be sold again.
function sellableQuantity(investorId, symbol) {
  const promised = (state.orders.get(investorId) || [])
    .filter((o) => o.symbol === symbol && o.side === 'sell' && OPEN_ORDER.includes(o.status))
    .reduce((s, o) => s + Number(o.quantity), 0)
  return Math.max(settledQuantity(investorId, symbol) - promised, 0)
}

// The sample market is open during the real hours of that market. Tests set
// MOCK_MARKET_HOURS=off so they give the same answer at any time of day.
const marketOpenFor = (asset) =>
  isBond(asset) || process.env.MOCK_MARKET_HOURS === 'off' || isMarketOpen(asset.country)

const priceReached = (order, asset) =>
  order.type === 'market' ||
  (order.side === 'buy' && Number(order.limit_price) >= Number(asset.price)) ||
  (order.side === 'sell' && Number(order.limit_price) <= Number(asset.price))

// What a real exchange does between one visit and the next: finishes a
// cancellation, fills a waiting order once the market opens, settles shares
// whose settlement day has arrived.
function advance(investorId) {
  const today = nowIso().slice(0, 10)
  for (const p of state.positions.get(investorId) || []) {
    if (p.settles_on && p.settles_on <= today) p.settled_quantity = p.quantity
  }
  for (const o of [...(state.orders.get(investorId) || [])].reverse()) {
    if (o.status === 'pending_cancel') {
      releaseOrderHold(investorId, o)
      o.status = 'cancelled'
      o.updated_at = nowIso()
    } else if (o.status === 'pending' && o.queued) {
      const asset = state.assets.get(o.symbol)
      if (asset && marketOpenFor(asset)) {
        o.queued = false
        if (priceReached(o, asset)) fillOrder(investorId, o, asset)
      }
    }
  }
}

function addTransaction(investorId, tx) {
  const arr = state.transactions.get(investorId) || []
  arr.unshift({ id: id('txn'), object: 'transaction', created: Math.floor(Date.now() / 1000), ...tx })
  state.transactions.set(investorId, arr)
}

const mockError = (status, code, message) => new BluumError({ status, code, message, raw: { mock: true } })

// Fees: a flat illustrative schedule so the fee rows in the UI are exercised.
const SANDBOX_USD_RATE = { USD: 1, NGN: 1500, GBP: 0.8, EUR: 0.92, KES: 129, GHS: 15 }
const convert = (amount, from, to) =>
  from === to ? Number(amount) : (Number(amount) / SANDBOX_USD_RATE[from]) * SANDBOX_USD_RATE[to]

function feesFor(orderValue, currency) {
  const commission = Math.max(Number(orderValue) * 0.0015, currency === 'NGN' ? 50 : 0.5)
  const regulatory = Number(orderValue) * 0.0003
  return [
    { name: 'Commission', amount: money(commission) },
    { name: 'Regulatory fee', amount: money(regulatory) },
  ]
}

const totalFees = (fees) => fees.reduce((sum, f) => sum + Number(f.amount), 0)

// ---------------------------------------------------------------------------
// Order handling
// ---------------------------------------------------------------------------
function assetOrThrow(symbol) {
  const asset = state.assets.get(String(symbol).toUpperCase())
  if (!asset) throw mockError(404, 'BLUM-404-003', `No asset called ${symbol}.`)
  return asset
}

const isBond = (asset) => ['bond', 'bill', 'note'].includes(asset.class)

function priceOrder(asset, body) {
  const bond = isBond(asset)
  if (bond) {
    if (body.type !== 'limit') throw mockError(400, 'BLUM-400-021', 'Bond orders must be limit orders.')
    if (body.notional) throw mockError(400, 'BLUM-400-022', 'Bonds cannot be bought by amount.')
    if (body.time_in_force && body.time_in_force !== 'day') {
      throw mockError(400, 'BLUM-400-023', 'Bond orders must use time in force "day".')
    }
    const face = Number(body.quantity)
    const inc = Number(asset.bond.min_increment)
    if (!face || face % inc !== 0) {
      throw mockError(400, 'BLUM-400-024', `Face value must be a multiple of ${inc}.`)
    }
    const clean = Number(body.limit_price ?? asset.price)
    const accrued = Number(asset.bond.accrued_interest)
    // Dirty value: face x (clean + accrued) / 100
    const orderValue = (face * (clean + accrued)) / 100
    return { orderValue, quantity: String(face), unitPrice: money(clean) }
  }

  if (body.notional) {
    if (body.side !== 'buy' || body.type !== 'market') {
      throw mockError(400, 'BLUM-400-018', 'An amount can only be used for a market buy.')
    }
    if (!asset.fractionable) throw mockError(400, 'BLUM-400-019', 'That asset cannot be bought in fractions.')
    const orderValue = Number(body.notional)
    return { orderValue, quantity: (orderValue / Number(asset.price)).toFixed(6), unitPrice: asset.price }
  }

  const qty = Number(body.quantity)
  if (!qty || qty <= 0) throw mockError(400, 'BLUM-400-004', 'A quantity is required.')
  const unit = body.type === 'limit' ? Number(body.limit_price ?? asset.price) : Number(asset.price)
  return { orderValue: qty * unit, quantity: String(qty), unitPrice: money(unit) }
}

const FUNDING_CURRENCIES = ['USD', 'NGN', 'GBP', 'EUR', 'KES', 'GHS']
const decimalsOf = (v) => (String(v).split('.')[1] || '').length

function checkOrderBody(body) {
  if (body.funding_currency && !FUNDING_CURRENCIES.includes(body.funding_currency)) {
    throw mockError(400, 'BLUM-400-004', `funding_currency must be one of ${FUNDING_CURRENCIES.join(', ')}.`)
  }
  if (body.quantity != null && decimalsOf(body.quantity) > 9) {
    throw mockError(400, 'BLUM-400-004', 'quantity allows at most 9 decimal places.')
  }
  if (body.notional != null && decimalsOf(body.notional) > 2) {
    throw mockError(400, 'BLUM-400-004', 'notional allows at most 2 decimal places.')
  }
  if (body.limit_price != null && decimalsOf(body.limit_price) > 4) {
    throw mockError(400, 'BLUM-400-004', 'limit_price allows at most 4 decimal places.')
  }
  if (body.side === 'sell' && !body.quantity) {
    throw mockError(400, 'BLUM-400-004', 'A sell needs a quantity.')
  }
}

function estimateOrder(investorId, body) {
  checkOrderBody(body)
  const asset = assetOrThrow(body.symbol)
  const { orderValue, quantity, unitPrice } = priceOrder(asset, body)
  const fee_breakdown = feesFor(orderValue, asset.currency)
  const fee = totalFees(fee_breakdown)
  const total = body.side === 'buy' ? orderValue + fee : orderValue - fee
  return {
    object: 'order_estimate',
    symbol: asset.symbol,
    side: body.side,
    type: body.type,
    currency: asset.currency,
    quantity,
    estimated_unit_price: unitPrice,
    order_value: money(orderValue),
    fee: money(fee),
    fee_breakdown,
    estimated_total: money(total),
    settlement_date: isBond(asset)
      ? new Date(Date.now() + (asset.bond.settlement_convention === 'T+1' ? 1 : 2) * 864e5)
          .toISOString()
          .slice(0, 10)
      : undefined,
    is_bond: isBond(asset) || undefined,
  }
}

function settledQuantity(investorId, symbol) {
  const pos = (state.positions.get(investorId) || []).find((p) => p.symbol === symbol)
  return pos ? Number(pos.settled_quantity ?? pos.quantity) : 0
}

function placeOrder(investorId, body) {
  const investor = state.investors.get(investorId)
  if (!investor) throw mockError(404, 'BLUM-404-001', 'No such investor.')
  if (investor.status !== 'active') {
    throw mockError(403, 'BLUM-403-002', 'This account cannot trade until it is active.')
  }
  const asset = assetOrThrow(body.symbol)
  const estimate = estimateOrder(investorId, body)
  const fundingCurrency = body.funding_currency || asset.currency

  if (state.halted?.has(asset.symbol)) {
    throw mockError(409, 'BLUM-409-006', `Trading in ${asset.symbol} is halted.`)
  }
  if (state.marketClosed && !body.extended_hours) {
    throw mockError(409, 'BLUM-409-005', 'The market is closed.')
  }
  if (body.extended_hours && !isBond(asset) && body.type !== 'limit') {
    throw mockError(400, 'BLUM-400-004', 'Extended-hours orders must be limit orders.')
  }

  if (body.side === 'sell') {
    if (Number(body.quantity) > sellableQuantity(investorId, asset.symbol)) {
      throw mockError(400, 'BLUM-400-017', 'Insufficient position: those shares are not available to sell.')
    }
  } else {
    // Cash is held in the funding wallet until the order fills. Different
    // currency from the asset is converted at a fixed sandbox rate.
    const cost = convert(estimate.estimated_total, asset.currency, fundingCurrency)
    reserve(investorId, fundingCurrency, cost)
    estimate._held = { currency: fundingCurrency, amount: money(cost), reserved: true }
  }

  const order = {
    id: id('ord'),
    object: 'order',
    investor_id: investorId,
    client_order_id: body.client_order_id || null,
    symbol: asset.symbol,
    asset_class: asset.class,
    side: body.side,
    type: body.type,
    time_in_force: body.time_in_force || 'day',
    quantity: estimate.quantity,
    notional: body.notional ? money(body.notional) : null,
    limit_price: body.limit_price ? money(body.limit_price) : null,
    filled_quantity: '0',
    status: 'pending',
    extended_hours: Boolean(body.extended_hours),
    funding_currency: fundingCurrency,
    held: estimate._held || null,
    currency: asset.currency,
    fee: estimate.fee,
    fee_breakdown: estimate.fee_breakdown,
    average_price: null,
    order_value: estimate.order_value,
    estimated_total: estimate.estimated_total,
    settlement_date: estimate.settlement_date || null,
    created_at: nowIso(),
    updated_at: nowIso(),
  }

  const arr = state.orders.get(investorId) || []
  arr.unshift(order)
  state.orders.set(investorId, arr)

  // While the market is open a market order fills at once, and a limit order
  // fills if its price is already reached. While it is closed the order waits.
  if (!marketOpenFor(asset) && !body.extended_hours) order.queued = true
  else if (priceReached(order, asset)) fillOrder(investorId, order, asset)
  return order
}

// A limit price is the worst price accepted, not the price paid: when the
// market is better than the limit, the order fills at the market price.
function repriceAtFill(order, asset) {
  if (order.type !== 'limit') return Number(asset.price)
  const limit = Number(order.limit_price)
  const market = Number(asset.price)
  const price = order.side === 'buy' ? Math.min(limit, market) : Math.max(limit, market)
  if (price === limit) return price
  const qty = Number(order.quantity)
  const value = isBond(asset) ? (qty * (price + Number(asset.bond.accrued_interest))) / 100 : qty * price
  const fees = feesFor(value, asset.currency)
  const fee = totalFees(fees)
  order.order_value = money(value)
  order.fee_breakdown = fees
  order.fee = money(fee)
  order.estimated_total = money(order.side === 'buy' ? value + fee : value - fee)
  return price
}

// What a holding is worth. A bond price is a percentage of face value, and
// the interest built up counts, as it does in the price paid.
function revalue(p) {
  const asset = state.assets.get(p.symbol)
  p.current_price = asset?.price || p.current_price
  const value = asset && isBond(asset)
    ? (Number(p.quantity) * (Number(p.current_price) + Number(asset.bond.accrued_interest))) / 100
    : Number(p.quantity) * Number(p.current_price)
  p.market_value = money(value)
  p.unrealized_pl = money(value - Number(p.total_cost_basis))
  return p
}

function fillOrder(investorId, order, asset) {
  order.status = 'filled'
  order.queued = false
  const price = repriceAtFill(order, asset)
  if (order.side === 'buy' && order.held?.reserved) {
    // Spend what the order cost and give back the rest of what was held.
    const { currency, amount } = order.held
    const cost = Math.min(Number(money(convert(order.estimated_total, asset.currency, currency))), Number(amount))
    spendReserved(investorId, currency, cost)
    if (Number(amount) - cost > 0.004) release(investorId, currency, money(Number(amount) - cost))
    order.held = null
  }
  order.filled_quantity = order.quantity
  order.average_price = money(price)
  order.filled_at = nowIso()
  order.updated_at = nowIso()

  const positions = state.positions.get(investorId) || []
  let pos = positions.find((p) => p.symbol === asset.symbol)
  const qty = Number(order.quantity)

  if (order.side === 'buy') {
    if (!pos) {
      pos = {
        id: id('pos'),
        object: 'position',
        investor_id: investorId,
        symbol: asset.symbol,
        class: asset.class,
        country: asset.country,
        currency: asset.currency,
        quantity: '0',
        // Bluum settles before a sell is allowed; the mock mirrors that by
        // keeping the newly bought quantity unsettled until T+1.
        settled_quantity: '0',
        average_cost_basis: '0.00',
        total_cost_basis: '0.00',
        current_price: asset.price,
        market_value: '0.00',
        unrealized_pl: '0.00',
      }
      positions.push(pos)
    }
    pos.settles_on = new Date(Date.now() + 864e5).toISOString().slice(0, 10)
    const newQty = Number(pos.quantity) + qty
    const newCost = Number(pos.total_cost_basis) + Number(order.order_value)
    pos.quantity = String(newQty)
    pos.total_cost_basis = money(newCost)
    pos.average_cost_basis = money(newCost / newQty)
    addTransaction(investorId, {
      type: 'buy',
      symbol: asset.symbol,
      amount: `-${order.estimated_total}`,
      currency: asset.currency,
      description: `Bought ${order.quantity} ${asset.symbol}`,
    })
  } else {
    if (pos) {
      const oldQty = Number(pos.quantity)
      const newQty = Math.max(oldQty - qty, 0)
      pos.quantity = String(newQty)
      pos.settled_quantity = String(Math.max(Number(pos.settled_quantity) - qty, 0))
      // In proportion, so a rounded average cost cannot change what is left.
      pos.total_cost_basis = money(oldQty ? (Number(pos.total_cost_basis) * newQty) / oldQty : 0)
    }
    const proceeds = Number(order.order_value) - Number(order.fee)
    credit(investorId, asset.currency, proceeds)
    addTransaction(investorId, {
      type: 'sell',
      symbol: asset.symbol,
      amount: money(proceeds),
      currency: asset.currency,
      description: `Sold ${order.quantity} ${asset.symbol}`,
    })
  }

  positions.forEach(revalue)
  state.positions.set(
    investorId,
    positions.filter((p) => Number(p.quantity) > 0),
  )
}

// Sandbox helper: settle everything, so a sell can be tested the same day.
function settleAll(investorId) {
  for (const p of state.positions.get(investorId) || []) p.settled_quantity = p.quantity
}

// ---------------------------------------------------------------------------
// The router
// ---------------------------------------------------------------------------
const routes = []
const on = (method, pattern, handler) => routes.push({ method, pattern, handler })

// --- OAuth ---
on('POST', /^\/oauth\/token$/, (_m, { body }) => {
  const investorId = body?.subject_token
  if (String(investorId).startsWith('inv_')) adoptInvestor(investorId)
  if (!state.investors.has(investorId)) throw mockError(404, 'BLUM-404-001', 'No such investor.')
  return {
    access_token: `mock_tok_${randomUUID().replace(/-/g, '')}`,
    token_type: 'Bearer',
    expires_in: 900,
    investor_id: investorId,
  }
})
on('POST', /^\/oauth\/revoke$/, () => ({ revoked: true }))

// --- Investors ---
const E164 = /^\+[1-9]\d{6,14}$/
const ASCII = /^[\x20-\x7E]+$/
const RANGE_FIELDS = ['annual_income', 'liquid_net_worth']
const BOOL_FIELDS = ['is_control_person', 'is_affiliated_exchange_or_finra', 'is_politically_exposed', 'immediate_family_exposed']
const REQUIRED_FIELDS = [
  'account_type', 'first_name', 'last_name', 'date_of_birth', 'email', 'phone', 'address', 'tax_id', 'tax_id_type',
  'country_of_tax_residence', 'country_of_citizenship', 'country_of_birth', 'funding_source', 'annual_income',
  'liquid_net_worth', 'employment_status', 'signed_agreements',
]

function badField(param, message) {
  const e = mockError(400, 'BLUM-400-001', message)
  e.param = param
  return e
}

function validateInvestorBody(b = {}) {
  for (const f of REQUIRED_FIELDS) if (b[f] === undefined || b[f] === null || b[f] === '') throw badField(f, `${f} is required.`)
  for (const f of BOOL_FIELDS) if (typeof b[f] !== 'boolean') throw badField(f, `${f} is required and must be true or false.`)
  if (!ASCII.test(b.first_name) || !ASCII.test(b.last_name)) throw badField('first_name', 'Names must use Latin (ASCII) characters only.')
  if (!E164.test(b.phone)) throw badField('phone', 'phone must be in international format, for example +2348012345678.')
  if (!Array.isArray(b.funding_source) || !b.funding_source.length) throw badField('funding_source', 'funding_source must list at least one source.')
  for (const f of RANGE_FIELDS) {
    const r = b[f]
    if (typeof r?.min !== 'string' || typeof r?.max !== 'string') throw badField(f, `${f} must be { min, max } with string values.`)
  }
  const a = b.address
  if (!Array.isArray(a.street) || !a.street.length || !a.city || !a.country) throw badField('address', 'address needs street (a list), city and country.')
  if (b.country_of_tax_residence === 'US' && (!a.state || !a.postal_code)) throw badField('address', 'US tax residents must give state and postal_code.')
  const sa = b.signed_agreements
  if (!Array.isArray(sa) || sa.length < 2) throw badField('signed_agreements', 'signed_agreements needs at least two entries.')
  for (const x of sa) {
    if (!x.type || !x.signed_at || !x.ip_address) throw badField('signed_agreements', 'Each agreement needs type, signed_at and ip_address.')
  }
  const types = sa.map((x) => x.type)
  for (const t of ['investor_agreement', 'margin_disclosure_acknowledged']) {
    if (!types.includes(t)) throw badField('signed_agreements', `signed_agreements must include ${t}.`)
  }
  if (b.country_of_tax_residence !== 'US' && !types.includes('w8ben_certification')) {
    throw badField('signed_agreements', 'Non-US tax residents must also include w8ben_certification.')
  }
  if ((b.is_control_person || b.is_affiliated_exchange_or_finra) && !b.affiliated_company?.name) {
    throw badField('affiliated_company', 'affiliated_company is required when you are a control person or affiliated with an exchange or FINRA.')
  }
  const dob = new Date(b.date_of_birth)
  if (Number.isNaN(dob.getTime()) || Date.now() - dob.getTime() < 18 * 365.25 * 864e5) {
    throw badField('date_of_birth', 'The applicant must be at least 18.')
  }
}

const identityCheck = (investor) => investor.compliance_checks.find((c) => c.check_type === 'identity_verification')

on('POST', /^\/investors\/eligibility$/, (_m, { body }) => {
  const ok = Boolean(body?.date_of_birth && body?.country_of_tax_residence)
  return { object: 'investor_eligibility', eligible: ok, reasons: ok ? [] : ['date_of_birth and country_of_tax_residence are required.'] }
})

on('POST', /^\/investors$/, (_m, { body }) => {
  validateInvestorBody(body)
  const investorId = id('inv')
  const verificationId = Math.random().toString(36).slice(2, 14)
  const investor = {
    id: investorId,
    object: 'investor',
    created: Math.floor(Date.now() / 1000),
    livemode: false,
    metadata: body.metadata || {},
    status: 'onboarding',
    account_type: body.account_type,
    management_type: body.management_type || 'self_directed',
    first_name: body.first_name,
    last_name: body.last_name,
    email: body.email,
    currency: 'USD',
    balance: '0.00',
    cip_submitted: false,
    partner_managed_kyc: false,
    country_of_tax_residence: body.country_of_tax_residence,
    compliance_checks: [
      {
        workflow_id: id('cw'),
        check_type: 'identity_verification',
        status: 'pending',
        provider: 'identity',
        external_id: `inq_${verificationId}`,
        verification_url: `https://verify.example.com/session/${verificationId}`,
        verification_token: null,
      },
      { workflow_id: id('cw'), check_type: 'screening', status: 'pending', provider: 'screening', external_id: null, verification_url: null, verification_token: null },
    ],
  }
  state.investors.set(investorId, investor)
  createWallets(investorId)
  // Each signed agreement that maps to a disclosure is also an acceptance.
  state.acceptances.set(
    investorId,
    body.signed_agreements
      .map((a) => {
        const d = DISCLOSURES.find((x) => x.agreement_key === a.type)
        return d && { id: id('da'), object: 'disclosure_acceptance', investor_id: investorId, disclosure_id: d.id, version: d.version, signed_at: a.signed_at, ip_address: a.ip_address, user_agent: null, actor_ref: null, metadata: {} }
      })
      .filter(Boolean),
  )
  return investor
})

on('GET', /^\/investors\/(inv_[^/]+)$/, (m) => {
  const investor = state.investors.get(m[1])
  if (!investor) throw mockError(404, 'BLUM-404-001', 'No such investor.')
  return investor
})

on('GET', /^\/investors\/(inv_[^/]+)\/document-requirements$/, () =>
  list([
    { kind: 'government_id', name: 'Government photo ID', required: true, formats: ['jpg', 'png', 'pdf'] },
    { kind: 'proof_of_address', name: 'Proof of address', required: true, formats: ['jpg', 'png', 'pdf'] },
  ]),
)

// Partner-managed CIP, only for tenants that have it switched on.
on('POST', /^\/investors\/(inv_[^/]+)\/cip$/, (m, { formData }) => {
  const investor = state.investors.get(m[1])
  if (!investor) throw mockError(404, 'BLUM-404-001', 'No such investor.')
  if (!investor.partner_managed_kyc) throw mockError(409, 'BLUM-409-002', 'Partner-managed KYC is not enabled for this tenant.')
  for (const f of ['government_id_number', 'government_id_type', 'government_id_issuing_country', 'identity_document_front']) {
    if (!formData?.get?.(f)) throw badField(f, `${f} is required.`)
  }
  investor.cip_submitted = true
  investor.status = 'under_review'
  return { object: 'cip_submission', investor_id: investor.id, status: 'under_review' }
})

// Sandbox helper: move an investor through the states a real check produces.
// outcome: approved | rejected | documents_requested | documents_submitted
on('POST', /^\/investors\/(inv_[^/]+)\/kyc\/simulate$/, (m, { body }) => {
  const investor = state.investors.get(m[1])
  if (!investor) throw mockError(404, 'BLUM-404-001', 'No such investor.')
  const check = identityCheck(investor)
  const outcome = body?.outcome || 'approved'
  const map = {
    approved: ['active', 'approved'],
    rejected: ['declined', 'rejected'],
    documents_requested: ['awaiting_documents', 'pending'],
    documents_submitted: ['under_review', 'pending'],
  }
  if (!map[outcome]) throw badField('outcome', 'Unknown outcome.')
  investor.status = map[outcome][0]
  check.status = map[outcome][1]
  if (outcome === 'approved') investor.compliance_checks.find((c) => c.check_type === 'screening').status = 'approved'
  return investor
})
// Older name kept so existing helper screens keep working.
on('POST', /^\/investors\/(inv_[^/]+)\/cip\/simulate$/, (m, { body }) => {
  const investor = state.investors.get(m[1])
  if (!investor) throw mockError(404, 'BLUM-404-001', 'No such investor.')
  const outcome = body?.outcome === 'declined' ? 'rejected' : 'approved'
  investor.status = outcome === 'approved' ? 'active' : 'declined'
  identityCheck(investor).status = outcome
  return investor
})

on('GET', /^\/investors\/(inv_[^/]+)\/compliance$/, (m) => {
  const investor = state.investors.get(m[1])
  if (!investor) throw mockError(404, 'BLUM-404-001', 'No such investor.')
  return { object: 'compliance', investor_id: m[1], workflows: investor.compliance_checks }
})

// --- Disclosures ---
on('GET', /^\/disclosures$/, (_m, { query }) => {
  let items = DISCLOSURES
  if (query?.source) items = items.filter((d) => d.source === query.source)
  if (query?.route) items = items.filter((d) => routeMatches(d, query.route))
  if (query?.step) items = items.filter((d) => d.step === query.step)
  if (query?.requires_acknowledgement === 'true') items = items.filter((d) => d.requires_acknowledgement)
  return { ...list(items), revision: '2026-05-08' }
})
on('GET', /^\/disclosures\/([^/]+)$/, (m) => {
  const d = DISCLOSURES.find((x) => x.id === m[1])
  if (!d) throw mockError(404, 'BLUM-404-004', 'No such disclosure.')
  return d
})
on('GET', /^\/investors\/(inv_[^/]+)\/disclosures\/outstanding$/, (m, { query }) => {
  const accepted = new Map((state.acceptances.get(m[1]) || []).map((a) => [a.disclosure_id, a.version]))
  // Product disclosures only appear when their step is asked for.
  const productSteps = ['step_fixed_income_enrollment', 'step_extended_hours', 'step_hyc_enrollment', 'step_cash_management_enrollment']
  let pool = DISCLOSURES.filter((d) => d.requires_acknowledgement)
  pool = query?.step ? pool.filter((d) => d.step === query.step) : pool.filter((d) => !productSteps.includes(d.step))
  pool = pool.filter((d) => routeMatches(d, query?.route))
  if (!query?.step) pool = [...pool, { ...BRIDGE_TERMS, url: `/sample-bridge?session=${id('brs')}` }]
  return list(pool.filter((d) => accepted.get(d.id) !== d.version))
})
on('GET', /^\/investors\/(inv_[^/]+)\/disclosures\/acceptances$/, (m, { query }) => {
  let items = state.acceptances.get(m[1]) || []
  if (query?.disclosure_id) items = items.filter((a) => a.disclosure_id === query.disclosure_id)
  return list(items)
})
// One acceptance per call, as Bluum takes them. A list in one body is not accepted.
on('POST', /^\/investors\/(inv_[^/]+)\/disclosures\/acceptances$/, (m, { body }) => {
  requireInvestor(m[1])
  if (!body?.disclosure_id) throw badField('disclosure_id', 'disclosure_id is required.')
  const d = [...DISCLOSURES, BRIDGE_TERMS].find((x) => x.id === body.disclosure_id)
  if (!d) throw mockError(404, 'BLUM-404-004', 'No such disclosure.')
  if (d.kind === 'html' && !body.signed_agreement_id) throw badField('signed_agreement_id', 'signed_agreement_id is required for html disclosures.')
  const acceptance = {
    id: id('da'),
    object: 'disclosure_acceptance',
    created: Math.floor(Date.now() / 1000),
    investor_id: m[1],
    disclosure_id: d.id,
    version: body.version || d.version,
    signed_at: body.signed_at || nowIso(),
    livemode: false,
    metadata: body.metadata || {},
    ip_address: body.ip_address || null,
    user_agent: body.user_agent || null,
    actor_ref: body.actor_ref || null,
  }
  state.acceptances.set(m[1], [...(state.acceptances.get(m[1]) || []), acceptance])
  return acceptance
})

// --- Wallets, deposits, withdrawals ---
on('GET', /^\/investors\/(inv_[^/]+)\/wallets$/, (m) => list(state.wallets.get(m[1]) || createWallets(m[1])))

// Methods Bluum accepts, and the currencies each one is offered in.
const DEPOSIT_METHODS = {
  ach: ['USD'],
  card: ['USD'],
  wire: ['USD'],
  international_wire: ['USD', 'GBP', 'EUR'],
  manual_bank_transfer: ['NGN', 'KES', 'GHS'],
}
const WITHDRAWAL_METHODS = {
  ach: ['USD'],
  wire: ['USD'],
  international_wire: ['USD', 'GBP', 'EUR'],
  manual_bank_transfer: ['NGN', 'KES', 'GHS'],
}
const WITHDRAWAL_MINIMUM = { NGN: 2000, KES: 500, GHS: 50, USD: 10, GBP: 10, EUR: 10 }

const requireInvestor = (investorId) => {
  const inv = state.investors.get(investorId)
  if (!inv) throw mockError(404, 'BLUM-404-001', 'No such investor.')
  return inv
}
const requireActive = (investorId) => {
  const inv = requireInvestor(investorId)
  if (inv.status !== 'active') throw mockError(403, 'BLUM-403-003', 'The investor is not active.')
  return inv
}

// Bluum asks for an Idempotency-Key on money movements. The same key with the
// same body returns the first answer; with a different body it is a conflict.
const idempotencyStore = new Map()
function withIdempotency(idempotencyKey, scope, body, fn) {
  if (!idempotencyKey) throw mockError(400, 'BLUM-400-027', 'An Idempotency-Key header is required.')
  const k = `${scope}:${idempotencyKey}`
  const fingerprint = JSON.stringify(body || {})
  const seen = idempotencyStore.get(k)
  if (seen) {
    if (seen.fingerprint !== fingerprint) {
      throw mockError(409, 'BLUM-409-001', 'That Idempotency-Key was already used with different details.')
    }
    return seen.response
  }
  const response = fn()
  idempotencyStore.set(k, { fingerprint, response })
  return response
}

const maskTail = (n) => `******${String(n).slice(-4)}`

on('GET', /^\/investors\/(inv_[^/]+)\/funding-sources$/, (m, { query }) => {
  let items = state.fundingSources.get(m[1]) || []
  items = items.filter((f) => f.status !== 'disconnected')
  if (query?.type && query.type !== 'all') items = items.filter((f) => f.type === query.type)
  return list(items)
})
on('POST', /^\/investors\/(inv_[^/]+)\/funding-sources\/connect$/, (m, { body }) => {
  requireInvestor(m[1])
  if (body?.type === 'plaid') {
    if (!body.public_token) throw mockError(400, 'BLUM-400-001', 'public_token is required for a Plaid connection.')
    const fs = fundingSourceObject(m[1], { type: 'plaid', bank_name: 'Sample Plaid Bank', account_holder_name: 'Sample Holder', account_number: '000000006789', bank_account_type: 'CHECKING', routing_number: '021000021' }, true)
    return list([fs])
  }
  if (body?.type !== 'manual') throw mockError(400, 'BLUM-400-001', 'type must be plaid or manual.')
  for (const f of ['bank_name', 'account_holder_name', 'account_number']) {
    if (!body[f]) throw mockError(400, 'BLUM-400-001', `${f} is required.`)
  }
  if (String(body.account_number).length < 4) throw mockError(400, 'BLUM-400-001', 'account_number must be at least 4 characters.')
  if (body.routing_number && String(body.routing_number).length !== 9) {
    throw mockError(400, 'BLUM-400-001', 'routing_number must be exactly 9 characters.')
  }
  return fundingSourceObject(m[1], body, false)
})
function fundingSourceObject(investorId, body, masked) {
  const fs = {
    id: id('fs'),
    object: 'funding_source',
    created: Math.floor(Date.now() / 1000),
    metadata: body.metadata || {},
    type: body.type,
    status: 'active',
    bank_name: body.bank_name || null,
    account_holder_name: body.account_holder_name || null,
    bank_account_type: body.bank_account_type || null,
    account_number: masked ? maskTail(body.account_number) : body.account_number,
    routing_number: body.routing_number || null,
    swift_code: body.swift_code || null,
    iban: body.iban ? maskTail(body.iban) : null,
    bank_code: body.bank_code || null,
    country: body.country || null,
    currency: body.currency || null,
    wire_payout_complete: Boolean(body.swift_code || body.iban),
    updated_at: nowIso(),
  }
  state.fundingSources.set(investorId, [...(state.fundingSources.get(investorId) || []), fs])
  return fs
}
on('PATCH', /^\/investors\/(inv_[^/]+)\/funding-sources\/(fs_[^/]+)$/, (m, { body }) => {
  const fs = (state.fundingSources.get(m[1]) || []).find((f) => f.id === m[2])
  if (!fs) throw mockError(404, 'BLUM-404-001', 'No such funding source.')
  if (!body || !Object.keys(body).length) throw mockError(400, 'BLUM-400-001', 'The body must contain at least one field.')
  Object.assign(fs, body, { updated_at: nowIso() })
  return fs
})
on('DELETE', /^\/investors\/(inv_[^/]+)\/funding-sources\/(fs_[^/]+)$/, (m) => {
  const fs = (state.fundingSources.get(m[1]) || []).find((f) => f.id === m[2])
  if (!fs) throw mockError(404, 'BLUM-404-001', 'No such funding source.')
  fs.status = 'disconnected'
  return { id: fs.id, object: 'funding_source', deleted: true }
})

const BANKS = {
  NG: [['Sample Bank One', '058'], ['Sample Bank Two', '011'], ['Sample Bank Three', '033']],
  KE: [['Sample Kenya Bank A', '01'], ['Sample Kenya Bank B', '02']],
}
const COUNTRY_CURRENCY = { NG: 'NGN', KE: 'KES' }
on('GET', /^\/banks$/, (_m, { query }) => {
  if (!query?.country) throw mockError(400, 'BLUM-400-001', 'country is required.')
  const cc = String(query.country).toUpperCase()
  return list((BANKS[cc] || []).map(([name, code]) => ({
    object: 'bank', livemode: false, name, code, bank_code: code, country: cc, currency: COUNTRY_CURRENCY[cc],
  })))
})

const SIGN = { NGN: '₦', USD: '$', KES: 'KSh' }

function methodDetailsFor(method, currency, amount) {
  if (!['manual_bank_transfer', 'wire', 'international_wire'].includes(method)) return null
  return {
    reference_code: `DVD${Math.random().toString(36).slice(2, 8).toUpperCase()}`,
    bank_details: {
      bank_name: 'Sample Settlement Bank',
      account_name: 'Bluum Finance Client Account (sample)',
      account_number: '0000000000',
      instructions: `Send exactly ${SIGN[currency] || `${currency} `}${Number(amount).toLocaleString('en-NG', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} and quote the reference code. A bank transfer usually shows in your wallet within one banking day. These are sample details, never use them for a real transfer.`,
    },
    expires_at: new Date(Date.now() + 3 * 864e5).toISOString(),
  }
}

on('POST', /^\/investors\/(inv_[^/]+)\/deposits$/, (m, { body, idempotencyKey }) => {
  const investorId = m[1]
  requireActive(investorId)
  return withIdempotency(idempotencyKey, investorId, body, () => {
    const { method, currency = 'USD' } = body || {}
    if (!(Number(body?.amount) > 0)) throw mockError(400, 'BLUM-400-001', 'amount must be greater than zero.')
    if (!DEPOSIT_METHODS[method]) throw mockError(400, 'BLUM-400-001', `method must be one of ${Object.keys(DEPOSIT_METHODS).join(', ')}.`)
    if (!DEPOSIT_METHODS[method].includes(currency)) {
      throw mockError(400, 'BLUM-400-001', `${method} is not available for ${currency}.`)
    }
    if (method === 'ach') {
      const fs = (state.fundingSources.get(investorId) || []).find((f) => f.id === body.funding_source_id && f.status === 'active')
      if (!fs) throw mockError(400, 'BLUM-400-001', 'ach needs a funding_source_id of an active funding source.')
    }
    const deposit = {
      id: id('dep'),
      object: 'deposit',
      created: Math.floor(Date.now() / 1000),
      investor_id: investorId,
      amount: money(body.amount),
      currency,
      method,
      description: body.description || null,
      funding_source_id: body.funding_source_id || null,
      status: 'pending',
      method_details: methodDetailsFor(method, currency, body.amount),
    }
    state.deposits.set(investorId, [deposit, ...(state.deposits.get(investorId) || [])])
    // Card and ACH settle at once in the mock so trading can be tested;
    // bank transfers stay pending until they are simulated.
    if (method === 'ach' || method === 'card') completeDeposit(investorId, deposit)
    return deposit
  })
})

const METHOD_WORDS = { manual_bank_transfer: 'bank transfer', ach: 'direct debit', card: 'card', wire: 'wire transfer', international_wire: 'international wire' }

function completeDeposit(investorId, d) {
  d.status = 'completed'
  d.completed_at = nowIso()
  credit(investorId, d.currency, d.amount)
  addTransaction(investorId, { type: 'deposit', amount: d.amount, currency: d.currency, description: `Money added by ${METHOD_WORDS[d.method] || 'payment'}` })
}

on('GET', /^\/investors\/(inv_[^/]+)\/deposits$/, (m) => list(state.deposits.get(m[1]) || []))
on('GET', /^\/investors\/(inv_[^/]+)\/deposits\/(dep_[^/]+)$/, (m) => {
  const d = (state.deposits.get(m[1]) || []).find((x) => x.id === m[2])
  if (!d) throw mockError(404, 'BLUM-404-005', 'No such deposit.')
  return d
})
on('POST', /^\/investors\/(inv_[^/]+)\/deposits\/(dep_[^/]+)\/cancel$/, (m) => {
  const d = (state.deposits.get(m[1]) || []).find((x) => x.id === m[2])
  if (!d) throw mockError(404, 'BLUM-404-005', 'No such deposit.')
  if (d.status !== 'pending') throw mockError(409, 'BLUM-409-002', 'Only a pending deposit can be cancelled.')
  d.status = 'cancelled'
  return d
})
on('POST', /^\/investors\/(inv_[^/]+)\/deposits\/(dep_[^/]+)\/simulate$/, (m) => {
  const d = (state.deposits.get(m[1]) || []).find((x) => x.id === m[2])
  if (!d) throw mockError(404, 'BLUM-404-005', 'No such deposit.')
  if (d.status === 'pending') completeDeposit(m[1], d)
  return d
})

// Bluum's documentation has no endpoint for moving money between wallets, so
// this exists only in the sample service, at invented rates and a 0.5% fee.
const WALLET_RATES = { NGN: 1, USD: 1512.4, KES: 1512.4 / 129.1 } // naira per unit
function convertQuote(body) {
  const { from, to } = body || {}
  const amount = Number(body?.amount)
  if (!WALLET_RATES[from] || !WALLET_RATES[to] || from === to) throw mockError(400, 'sample_notice', 'Choose two different wallets.')
  if (!(amount > 0) || decimalsOf(body.amount) > 2) throw mockError(400, 'sample_notice', 'Enter an amount with at most 2 decimal places.')
  const fee = Number(money(amount * 0.005))
  const rate = WALLET_RATES[from] / WALLET_RATES[to]
  const received = Number(money((amount - fee) * rate))
  if (!(received > 0)) throw mockError(400, 'sample_notice', 'That amount is too small to convert.')
  return { object: 'conversion_quote', from, to, amount: money(amount), fee_amount: money(fee), rate: rate.toFixed(8), receive_amount: money(received) }
}
on('POST', /^\/investors\/(inv_[^/]+)\/conversions\/quote$/, (_m, { body }) => convertQuote(body))
on('POST', /^\/investors\/(inv_[^/]+)\/conversions$/, (m, { body, idempotencyKey }) => {
  const investorId = m[1]
  requireActive(investorId)
  return withIdempotency(idempotencyKey, investorId, body, () => {
    const q = convertQuote(body)
    debit(investorId, q.from, q.amount)
    credit(investorId, q.to, q.receive_amount)
    addTransaction(investorId, { type: 'conversion', amount: `-${q.amount}`, currency: q.from, description: `Converted ${q.from} to ${q.to}` })
    addTransaction(investorId, { type: 'conversion', amount: q.receive_amount, currency: q.to, description: `Converted ${q.from} to ${q.to}` })
    return { ...q, object: 'conversion', id: id('cnv'), status: 'completed' }
  })
})

function withdrawalFee(method, currency) {
  if (currency === 'NGN') return 100
  if (currency === 'KES') return 50
  return method === 'ach' ? 0 : 25
}
function checkWithdrawal(investorId, body, needSource) {
  const { method, currency = 'USD' } = body || {}
  if (!WITHDRAWAL_METHODS[method]) throw mockError(400, 'BLUM-400-001', `method must be one of ${Object.keys(WITHDRAWAL_METHODS).join(', ')}.`)
  if (!WITHDRAWAL_METHODS[method].includes(currency)) throw mockError(400, 'BLUM-400-001', `${method} is not available for ${currency}.`)
  if (!(Number(body?.amount) > 0)) throw mockError(400, 'BLUM-400-001', 'amount must be greater than zero.')
  const minimum = WITHDRAWAL_MINIMUM[currency] || 10
  if (Number(body.amount) < minimum) throw mockError(400, 'sample_notice', `The smallest withdrawal is ${money(minimum)} ${currency}.`)
  if (needSource) {
    const fs = (state.fundingSources.get(investorId) || []).find((f) => f.id === body.funding_source_id && f.status === 'active')
    if (!fs) throw mockError(400, 'BLUM-400-001', 'funding_source_id must be an active funding source.')
  }
  return { method, currency, minimum, fee: withdrawalFee(method, currency) }
}

on('POST', /^\/investors\/(inv_[^/]+)\/withdrawals\/quote$/, (m, { body }) => {
  requireInvestor(m[1])
  const { currency, minimum, fee } = checkWithdrawal(m[1], body, false)
  return {
    object: 'withdrawal_quote',
    amount: money(body.amount),
    method: body.method,
    currency,
    fee_amount: money(fee),
    total_amount: money(Number(body.amount) + fee),
    minimum_amount: money(minimum),
  }
})

on('POST', /^\/investors\/(inv_[^/]+)\/withdrawals$/, (m, { body, idempotencyKey }) => {
  const investorId = m[1]
  requireActive(investorId)
  return withIdempotency(idempotencyKey, investorId, body, () => {
    const { method, currency, fee } = checkWithdrawal(investorId, body, true)
    debit(investorId, currency, Number(body.amount) + fee)
    const wd = {
      id: id('wd'),
      object: 'withdrawal',
      created: Math.floor(Date.now() / 1000),
      investor_id: investorId,
      amount: money(body.amount),
      fee_amount: money(fee),
      total_amount: money(Number(body.amount) + fee),
      currency,
      method,
      funding_source_id: body.funding_source_id,
      status: 'pending',
    }
    state.withdrawals.set(investorId, [wd, ...(state.withdrawals.get(investorId) || [])])
    addTransaction(investorId, { type: 'withdrawal', amount: `-${wd.total_amount}`, currency, description: 'Withdrawal requested', status: 'pending', withdrawal_id: wd.id })
    return wd
  })
})
on('GET', /^\/investors\/(inv_[^/]+)\/withdrawals$/, (m) => list(state.withdrawals.get(m[1]) || []))
on('GET', /^\/investors\/(inv_[^/]+)\/withdrawals\/(wd_[^/]+)$/, (m) => {
  const w = (state.withdrawals.get(m[1]) || []).find((x) => x.id === m[2])
  if (!w) throw mockError(404, 'BLUM-404-001', 'No such withdrawal.')
  return w
})
on('POST', /^\/investors\/(inv_[^/]+)\/withdrawals\/(wd_[^/]+)\/cancel$/, (m) => {
  const w = (state.withdrawals.get(m[1]) || []).find((x) => x.id === m[2])
  if (!w) throw mockError(404, 'BLUM-404-001', 'No such withdrawal.')
  if (w.status !== 'pending') throw mockError(409, 'BLUM-409-002', 'That withdrawal is already being paid out or has finished.')
  w.status = 'cancelled'
  const requested = (state.transactions.get(m[1]) || []).find((t) => t.withdrawal_id === w.id)
  if (requested) requested.status = 'cancelled'
  credit(m[1], w.currency, w.total_amount)
  addTransaction(m[1], { type: 'withdrawal_cancelled', amount: w.total_amount, currency: w.currency, description: 'Withdrawal cancelled' })
  return w
})

// --- Assets ---
const allAssets = () => [...state.assets.values()]

function filterAssets(query = {}) {
  let items = allAssets()
  if (query.class) {
    const classes = String(query.class).split(',')
    items = items.filter((a) => classes.includes(a.class))
  }
  if (query.country) items = items.filter((a) => a.country === String(query.country).toLowerCase())
  if (query.q) {
    const q = String(query.q).toLowerCase()
    items = items.filter((a) => a.symbol.toLowerCase().includes(q) || a.name.toLowerCase().includes(q))
  }
  return items
}

on('GET', /^\/assets$/, (_m, { query }) => list(filterAssets(query)))
on('GET', /^\/assets\/search$/, (_m, { query }) => list(filterAssets({ ...query, q: query?.q || query?.query })))
on('GET', /^\/assets\/universe\/search$/, (_m, { query }) =>
  list(
    filterAssets({ ...query, q: query?.q || query?.query }).map(({ price, ...rest }) => rest),
  ),
)
on('GET', /^\/assets\/quotes$/, (_m, { query }) => {
  const symbols = String(query?.symbols || '').split(',').filter(Boolean)
  return list(symbols.map((s) => quoteFor(assetOrThrow(s))))
})
on('GET', /^\/assets\/batch$/, (_m, { query }) => {
  const symbols = String(query?.symbols || '').split(',').filter(Boolean)
  return list(symbols.map((s) => assetOrThrow(s)))
})

// A small deterministic generator, so the same symbol always draws the same
// sample chart and the same sample move. Real prices replace all of this.
function seedOf(text) {
  let h = 2166136261
  for (const ch of String(text)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619)
  return h >>> 0
}
function rng(seed) {
  let a = seed || 1
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
export const sampleMovePercent = (symbol) => Number((((seedOf(symbol) % 460) - 210) / 100).toFixed(2)) // -2.10 to +2.49
export function sampleWalk(symbol, end, count, volatility = 0.012) {
  const r = rng(seedOf(symbol))
  const drift = ((seedOf(symbol + 'd') % 100) - 35) / 100 * 0.0016
  const out = [end]
  for (let i = 1; i < count; i++) out.push(out[i - 1] / (1 + drift + (r() - 0.5) * 2 * volatility))
  return out.reverse()
}

function quoteFor(asset) {
  const price = Number(asset.price)
  const pct = sampleMovePercent(asset.symbol)
  const spread = price * 0.0012
  return {
    object: 'quote',
    symbol: asset.symbol,
    currency: asset.currency,
    last_price: money(price),
    bid_price: money(price - spread),
    ask_price: money(price + spread),
    // Illustrative movement so the UI's up and down states are exercised.
    change: money((price * pct) / (100 + pct)),
    change_percent: pct.toFixed(2),
    price_source: 'MOCK',
    price_confidence: 'SAMPLE',
    timestamp: nowIso(),
  }
}

on('GET', /^\/assets\/([^/]+)\/quote$/, (m) => quoteFor(assetOrThrow(decodeURIComponent(m[1]))))
on('GET', /^\/assets\/([^/]+)\/snapshot$/, (m) => {
  const asset = assetOrThrow(decodeURIComponent(m[1]))
  return { object: 'snapshot', asset, quote: quoteFor(asset) }
})
on('GET', /^\/assets\/([^/]+)\/bars$/, (m, { query }) => {
  const asset = assetOrThrow(decodeURIComponent(m[1]))
  const count = Number(query?.limit || 30)
  const base = Number(asset.price)
  const walk = sampleWalk(asset.symbol, base, count)
  const bars = Array.from({ length: count }, (_, i) => {
    const close = walk[i]
    return {
      t: new Date(Date.now() - (count - i) * 864e5).toISOString().slice(0, 10),
      o: money(close * 0.998),
      h: money(close * 1.006),
      l: money(close * 0.994),
      c: money(close),
      v: 100000 + i * 137,
    }
  })
  return list(bars)
})
on('GET', /^\/assets\/([^/]+)$/, (m) => assetOrThrow(decodeURIComponent(m[1])))

// --- Markets ---
on('GET', /^\/markets$/, () =>
  list([
    { code: 'XNSA', name: 'Nigerian Exchange', country: 'ng', currency: 'NGN', status: 'open' },
    { code: 'XNAS', name: 'Nasdaq', country: 'us', currency: 'USD', status: 'open' },
    { code: 'XNAI', name: 'Nairobi Securities Exchange', country: 'ke', currency: 'KES', status: 'open' },
  ]),
)
on('GET', /^\/markets\/([^/]+)\/status$/, (m) => ({
  object: 'market_status',
  code: m[1],
  status: 'open',
  note: 'Sample status from the mock service.',
}))

// --- Orders and positions ---
on('POST', /^\/investors\/(inv_[^/]+)\/orders\/estimate$/, (m, { body }) => estimateOrder(m[1], body))
on('POST', /^\/investors\/(inv_[^/]+)\/orders$/, (m, { body }) => placeOrder(m[1], body))
on('GET', /^\/investors\/(inv_[^/]+)\/orders$/, (m, { query }) => {
  let items = state.orders.get(m[1]) || []
  if (query?.status) items = items.filter((o) => o.status === query.status)
  return list(items)
})
on('GET', /^\/investors\/(inv_[^/]+)\/orders\/(ord_[^/]+)$/, (m) => {
  const o = (state.orders.get(m[1]) || []).find((x) => x.id === m[2])
  if (!o) throw mockError(404, 'BLUM-404-006', 'No such order.')
  return o
})
on('POST', /^\/investors\/(inv_[^/]+)\/orders\/(ord_[^/]+)\/cancel$/, (m) => {
  const o = (state.orders.get(m[1]) || []).find((x) => x.id === m[2])
  if (!o) throw mockError(404, 'BLUM-404-006', 'No such order.')
  if (!['pending', 'partial'].includes(o.status)) {
    throw mockError(409, 'BLUM-400-031', 'This order can no longer be cancelled.')
  }
  // Bluum answers pending_cancel first and finishes shortly after. Here it
  // finishes on the customer's next look (see advance), and the money held for
  // it goes back then. In live mode a webhook reports the same thing.
  o.status = 'pending_cancel'
  o.updated_at = nowIso()
  return { ...o }
})
on('POST', /^\/investors\/(inv_[^/]+)\/orders\/(ord_[^/]+)\/simulate-cancel$/, (m) => {
  const o = (state.orders.get(m[1]) || []).find((x) => x.id === m[2])
  if (!o) throw mockError(404, 'BLUM-404-006', 'No such order.')
  if (o.status !== 'pending_cancel') return o
  releaseOrderHold(m[1], o)
  o.status = 'cancelled'
  o.updated_at = nowIso()
  return o
})
on('POST', /^\/investors\/(inv_[^/]+)\/orders\/(ord_[^/]+)\/simulate-expire$/, (m) => {
  const o = (state.orders.get(m[1]) || []).find((x) => x.id === m[2])
  if (!o) throw mockError(404, 'BLUM-404-006', 'No such order.')
  if (!['pending', 'partial'].includes(o.status)) return o
  releaseOrderHold(m[1], o)
  o.status = 'expired'
  o.updated_at = nowIso()
  return o
})
on('POST', /^\/investors\/(inv_[^/]+)\/orders\/(ord_[^/]+)\/simulate$/, (m) => {
  const o = (state.orders.get(m[1]) || []).find((x) => x.id === m[2])
  if (!o) throw mockError(404, 'BLUM-404-006', 'No such order.')
  if (['pending', 'partial'].includes(o.status)) fillOrder(m[1], o, assetOrThrow(o.symbol))
  settleAll(m[1])
  return o
})

on('GET', /^\/investors\/(inv_[^/]+)\/positions$/, (m) => list((state.positions.get(m[1]) || []).map(revalue)))
on('GET', /^\/investors\/(inv_[^/]+)\/positions\/(pos_[^/]+)$/, (m) => {
  const p = (state.positions.get(m[1]) || []).find((x) => x.id === m[2])
  if (!p) throw mockError(404, 'BLUM-404-007', 'No such position.')
  return p
})
on('POST', /^\/investors\/(inv_[^/]+)\/positions\/(pos_[^/]+)\/close$/, (m) => {
  const p = (state.positions.get(m[1]) || []).find((x) => x.id === m[2])
  if (!p) throw mockError(404, 'BLUM-404-007', 'No such position.')
  const asset = assetOrThrow(p.symbol)
  if (isBond(asset)) throw mockError(400, 'BLUM-400-021', 'Bond orders must be limit orders.')
  return placeOrder(m[1], { symbol: p.symbol, side: 'sell', type: 'market', quantity: p.settled_quantity })
})

on('GET', /^\/investors\/(inv_[^/]+)\/transactions$/, (m, { query }) => {
  let items = state.transactions.get(m[1]) || []
  if (query?.type) items = items.filter((t) => t.type === query.type)
  return list(items)
})

on('GET', /^\/investors\/(inv_[^/]+)\/portfolio-chart$/, (m, { query }) => {
  const positions = (state.positions.get(m[1]) || []).map(revalue)
  const value = positions.reduce((s, p) => s + Number(p.market_value), 0)
  const points = Number(query?.points || 30)
  return list(
    Array.from({ length: points }, (_, i) => ({
      t: new Date(Date.now() - (points - i) * 864e5).toISOString().slice(0, 10),
      v: money(value * (0.94 + (i / points) * 0.06)),
    })),
  )
})

// --- Offerings ---
on('GET', /^\/offerings$/, (_m, { query }) => {
  let items = state.offerings
  if (query?.status) items = items.filter((o) => o.status === query.status)
  if (query?.country) items = items.filter((o) => o.country === String(query.country).toLowerCase())
  return list(items)
})
on('GET', /^\/offerings\/(off_[^/]+)$/, (m) => {
  const o = state.offerings.find((x) => x.id === m[1])
  if (!o) throw mockError(404, 'BLUM-404-008', 'No such offering.')
  return o
})
const inWindow = (o, now = Date.now()) =>
  now >= Date.parse(o.window_opens_at) && now <= Date.parse(o.window_closes_at)

on('POST', /^\/investors\/(inv_[^/]+)\/subscription$/, (m, { body }) => {
  const investorId = m[1]
  const offering = state.offerings.find((x) => x.id === body?.offering_id)
  if (!offering) throw mockError(404, 'BLUM-404-008', 'No such offering.')
  if (body.prospectus_acknowledged !== true) {
    throw mockError(400, 'BLUM-400-004', 'prospectus_acknowledged must be true.')
  }
  if (typeof body.quantity !== 'string' || !/^\d+$/.test(body.quantity)) {
    throw mockError(400, 'BLUM-400-004', 'quantity must be a whole number sent as a string.')
  }
  if (body.funding_currency && !['USD', 'NGN', 'GBP', 'EUR', 'KES', 'GHS'].includes(body.funding_currency)) {
    throw mockError(400, 'BLUM-400-004', 'funding_currency is not supported.')
  }
  if (offering.status !== 'OPEN' || !inWindow(offering)) {
    throw mockError(409, 'BLUM-409-013', 'That offering is not open for applications.')
  }
  const units = Number(body.quantity)
  if (units < Number(offering.min_subscription_units)) {
    throw mockError(400, 'BLUM-400-041', `The smallest application is ${offering.min_subscription_units} units.`)
  }
  if (units % Number(offering.batch_size) !== 0) {
    throw mockError(400, 'BLUM-400-041', `Units must be a multiple of ${offering.batch_size}.`)
  }
  const existing = (state.subscriptions.get(investorId) || []).filter(
    (x) => x.offering_id === offering.id && !['WITHDRAWN', 'CANCELLED', 'REJECTED'].includes(x.status),
  )
  const already = existing.reduce((sum, x) => sum + Number(x.quantity), 0)
  if (already + units > Number(offering.max_units_per_investor)) {
    throw mockError(422, 'BLUM-422-004', `The most one investor can apply for is ${offering.max_units_per_investor} units.`)
  }
  const amount = units * Number(offering.offer_price)
  const fundingCurrency = body.funding_currency || offering.currency
  const hold = convert(amount, offering.currency, fundingCurrency)
  // Cash is held, not spent, until allotment.
  reserve(investorId, fundingCurrency, hold)
  const sub = {
    id: id('sub'),
    object: 'subscription',
    investor_id: investorId,
    offering_id: offering.id,
    offering_name: offering.name,
    quantity: String(units),
    offer_price: offering.offer_price,
    consideration_amount: money(amount),
    wallet_hold_amount: money(hold),
    funding_currency: fundingCurrency,
    allotted_units: '0',
    currency: offering.currency,
    status: 'APPLIED',
    withdrawal_allowed: Boolean(offering.withdrawal_allowed),
    created_at: nowIso(),
  }
  state.subscriptions.set(investorId, [sub, ...(state.subscriptions.get(investorId) || [])])
  addTransaction(investorId, {
    type: 'offering_application',
    amount: `-${sub.wallet_hold_amount}`,
    currency: fundingCurrency,
    description: `Applied for ${units} units of ${offering.name}`,
  })
  return sub
})
on('GET', /^\/investors\/(inv_[^/]+)\/subscriptions$/, (m, { query }) => {
  let items = state.subscriptions.get(m[1]) || []
  if (query?.offering_id) items = items.filter((x) => x.offering_id === query.offering_id)
  if (query?.status) items = items.filter((x) => x.status === query.status)
  return list(items)
})
on('GET', /^\/investors\/(inv_[^/]+)\/subscriptions\/(sub_[^/]+)$/, (m) => {
  const s = (state.subscriptions.get(m[1]) || []).find((x) => x.id === m[2])
  if (!s) throw mockError(404, 'BLUM-404-009', 'No such application.')
  return s
})
on('POST', /^\/investors\/(inv_[^/]+)\/subscriptions\/(sub_[^/]+)\/withdraw$/, (m) => {
  const s = (state.subscriptions.get(m[1]) || []).find((x) => x.id === m[2])
  if (!s) throw mockError(404, 'BLUM-404-009', 'No such application.')
  const offering = state.offerings.find((x) => x.id === s.offering_id)
  if (!offering?.withdrawal_allowed) {
    throw mockError(409, 'BLUM-409-002', 'This offer does not allow applications to be withdrawn.')
  }
  if (offering.status !== 'OPEN' || !inWindow(offering)) {
    throw mockError(409, 'BLUM-409-013', 'The offer is no longer open, so the application cannot be withdrawn.')
  }
  if (s.status !== 'APPLIED') throw mockError(409, 'BLUM-409-002', 'That application can no longer be withdrawn.')
  s.status = 'WITHDRAWN'
  release(m[1], s.funding_currency, s.wallet_hold_amount)
  addTransaction(m[1], {
    type: 'offering_release',
    amount: s.wallet_hold_amount,
    currency: s.funding_currency,
    description: `Application withdrawn: ${s.offering_name}`,
  })
  return s
})

// --- Portfolios (PTFs) ---
const minimumOf = (p) => Number(p.minimum_investment || (p.currency === 'NGN' ? 5000 : 10))
const withMinimum = (p) => ({ ...p, minimum_investment: money(minimumOf(p)) })
on('GET', /^\/ptfs$/, () => list(state.portfolios.map(withMinimum)))
on('GET', /^\/ptfs\/(ptf_[^/]+)$/, (m) => {
  const p = state.portfolios.find((x) => x.id === m[1])
  if (!p) throw mockError(404, 'BLUM-404-010', 'No such portfolio.')
  return withMinimum(p)
})
on('GET', /^\/ptfs\/(ptf_[^/]+)\/price$/, (m) => {
  const p = state.portfolios.find((x) => x.id === m[1])
  if (!p) throw mockError(404, 'BLUM-404-010', 'No such portfolio.')
  return { object: 'ptf_price', ptf_id: p.id, unit_price: p.unit_price, currency: p.currency, as_of: nowIso() }
})
on('POST', /^\/investors\/(inv_[^/]+)\/ptf-orders\/estimate$/, (_m, { body }) => {
  const p = state.portfolios.find((x) => x.id === body?.ptf_id)
  if (!p) throw mockError(404, 'BLUM-404-010', 'No such portfolio.')
  const selling = body?.side === 'sell'
  const amount = selling ? Number(body?.units || 0) * Number(p.unit_price) : Number(body?.amount || 0)
  const fees = feesFor(amount, p.currency)
  return {
    object: 'ptf_order_estimate',
    ptf_id: p.id,
    side: selling ? 'sell' : 'buy',
    units: selling ? Number(body?.units || 0).toFixed(6) : (amount / Number(p.unit_price)).toFixed(6),
    unit_price: p.unit_price,
    order_value: money(amount),
    fees,
    fee_breakdown: fees,
    fee: money(totalFees(fees)),
    estimated_total: money(selling ? amount - totalFees(fees) : amount + totalFees(fees)),
    currency: p.currency,
  }
})
on('POST', /^\/investors\/(inv_[^/]+)\/ptf-orders$/, (m, { body }) => {
  const investorId = m[1]
  const p = state.portfolios.find((x) => x.id === body?.ptf_id)
  if (!p) throw mockError(404, 'BLUM-404-010', 'No such portfolio.')
  requireActive(investorId)
  if (body?.side === 'sell') return sellPortfolio(investorId, p, Number(body?.units || 0))
  const amount = Number(body?.amount || 0)
  const minimum = minimumOf(p)
  if (amount < minimum) {
    throw mockError(400, 'sample_notice', `The smallest investment in this portfolio is ${SIGN[p.currency] || ''}${minimum.toLocaleString('en-NG', { minimumFractionDigits: 2 })}.`)
  }
  const fees = feesFor(amount, p.currency)
  const total = amount + totalFees(fees)
  debit(investorId, p.currency, total)
  const units = amount / Number(p.unit_price)
  const holdings = state.holdings.get(investorId) || []
  let holding = holdings.find((h) => h.ptf_id === p.id)
  if (!holding) {
    holding = {
      id: id('cmpos'),
      object: 'ptf_holding',
      ptf_id: p.id,
      name: p.name,
      currency: p.currency,
      units: '0',
      unit_price: p.unit_price,
      market_value: '0.00',
      total_cost_basis: '0.00',
    }
    holdings.push(holding)
  }
  holding.units = (Number(holding.units) + units).toFixed(6)
  holding.total_cost_basis = money(Number(holding.total_cost_basis) + amount)
  holding.market_value = money(Number(holding.units) * Number(p.unit_price))
  state.holdings.set(investorId, holdings)
  addTransaction(investorId, {
    type: 'ptf_buy',
    amount: `-${money(total)}`,
    currency: p.currency,
    description: `Bought ${units.toFixed(4)} units of ${p.name}`,
  })
  return {
    id: id('ord'),
    object: 'ptf_order',
    investor_id: investorId,
    ptf_id: p.id,
    side: body?.side || 'buy',
    amount: money(amount),
    units: units.toFixed(6),
    status: 'filled',
    currency: p.currency,
    fees,
    created_at: nowIso(),
  }
})
function sellPortfolio(investorId, p, units) {
  const holdings = state.holdings.get(investorId) || []
  const holding = holdings.find((h) => h.ptf_id === p.id)
  const held = Number(holding?.units || 0)
  if (!(units > 0)) throw mockError(400, 'sample_notice', 'Enter how many units to sell.')
  if (units > held + 0.0000005) throw mockError(400, 'sample_notice', `You hold ${held.toFixed(6)} units.`)
  const value = units * Number(p.unit_price)
  const fees = feesFor(value, p.currency)
  const proceeds = value - totalFees(fees)
  if (!(proceeds > 0)) throw mockError(400, 'sample_notice', 'That is too small to cover the fee.')
  const left = Math.max(held - units, 0)
  holding.total_cost_basis = money((Number(holding.total_cost_basis) * left) / held)
  holding.units = left.toFixed(6)
  holding.market_value = money(left * Number(p.unit_price))
  state.holdings.set(investorId, holdings.filter((h) => Number(h.units) > 0))
  credit(investorId, p.currency, money(proceeds))
  addTransaction(investorId, {
    type: 'ptf_sell',
    amount: money(proceeds),
    currency: p.currency,
    description: `Sold ${units.toFixed(4)} units of ${p.name}`,
  })
  return {
    id: id('ord'),
    object: 'ptf_order',
    investor_id: investorId,
    ptf_id: p.id,
    side: 'sell',
    amount: money(proceeds),
    units: units.toFixed(6),
    status: 'filled',
    currency: p.currency,
    fees,
    created_at: nowIso(),
  }
}

on('GET', /^\/investors\/(inv_[^/]+)\/ptf-holdings$/, (m) => list(state.holdings.get(m[1]) || []))

// --- News ---
on('GET', /^\/news$/, () =>
  list([
    {
      id: 'nws_sample_1',
      object: 'news',
      headline: 'Sample market report from the mock service',
      summary: 'Placeholder text. Real headlines come from Bluum once the news endpoints are confirmed.',
      published_at: nowIso(),
      symbols: ['DANGCEM'],
    },
  ]),
)

// --- Webhooks (registration) ---
// Bluum's real event names. A name outside this list is refused.
const EVENT_TYPES = [
  'investor.status.updated', 'brokerage_account.status.updated',
  'kyc.verification.approved', 'kyc.verification.rejected', 'kyc.documents.requested', 'kyc.documents.submitted',
  'transfer.deposit.initiated', 'transfer.deposit.received', 'transfer.deposit.completed', 'transfer.deposit.failed',
  'transfer.deposit.canceled', 'transfer.deposit.expired',
  'transfer.withdrawal.initiated', 'transfer.withdrawal.submitted', 'transfer.withdrawal.completed',
  'transfer.withdrawal.failed', 'transfer.withdrawal.canceled', 'transfer.withdrawal.returned',
  'order.pending', 'order.filled', 'order.partially_filled', 'order.canceled', 'order.failed', 'order.expired',
  'subscription.created', 'subscription.withdrawn', 'subscription.partially_allotted', 'subscription.fully_allotted',
  'subscription.rejected', 'subscription.refunded',
  'market.halted', 'market.resumed',
]
on('GET', /^\/webhooks\/event-types$/, () =>
  list(EVENT_TYPES.map((name) => ({ id: name, object: 'event_type', name, category: name.split('.')[0], description: name, display_name: name }))),
)
on('GET', /^\/webhooks$/, () => list([]))
on('POST', /^\/webhooks$/, (_m, { body }) => {
  if (!body?.name || !body?.url) throw badField('name', 'name and url are required.')
  const names = body.event_type_names
  if (!Array.isArray(names) || !names.length) throw badField('event_type_names', 'event_type_names must list at least one event.')
  const bad = names.filter((n) => !EVENT_TYPES.includes(n))
  if (bad.length) throw badField('event_type_names', `Unknown event types: ${bad.join(', ')}. Wildcards are not supported.`)
  return {
    id: id('wh'), object: 'webhook', name: body.name, url: body.url, description: body.description || null,
    status: 'ACTIVE', secret: 'whsec_mock_not_for_use',
    event_types: names.map((name) => ({ id: name, name, category: name.split('.')[0], description: name, display_name: name })),
    updated_at: nowIso(),
  }
})

// --- Cash management: switched off, as it is for a new tenant ---
on('GET', /^\/investors\/(inv_[^/]+)\/cash-management\/eligibility$/, () => {
  throw mockError(403, 'BLUM-403-004', 'Cash management is not enabled for this tenant.')
})

// ---------------------------------------------------------------------------
// Whole-state save and load, so a host that forgets memory between requests
// (Vercel) can keep the sample accounts in the database instead.
export function snapshotMock() {
  return JSON.stringify(state, (_k, v) => (v instanceof Map ? { __map: [...v] } : v))
}
export function restoreMock(json) {
  const saved = JSON.parse(json, (_k, v) => (v && typeof v === 'object' && Array.isArray(v.__map) ? new Map(v.__map) : v))
  for (const key of Object.keys(state)) if (saved[key] !== undefined) state[key] = saved[key]
}

// The sample Bluum keeps its accounts in memory. On a host that restarts or
// runs several copies (Vercel), or after switching from live to mock, our
// database can remember an investor id the sample service has never heard of.
// Rather than answer "no such account", it takes the id on as an approved
// sample account with empty wallets, so the screens keep working.
function adoptInvestor(investorId) {
  if (state.investors.has(investorId)) return
  state.investors.set(investorId, {
    id: investorId,
    object: 'investor',
    created: Math.floor(Date.now() / 1000),
    livemode: false,
    metadata: {},
    status: 'active',
    account_type: 'trading',
    management_type: 'self_directed',
    first_name: 'Sample',
    last_name: 'Investor',
    email: null,
    currency: 'USD',
    balance: '0.00',
    cip_submitted: true,
    partner_managed_kyc: false,
    country_of_tax_residence: 'NG',
    compliance_checks: [
      { workflow_id: id('cw'), check_type: 'identity_verification', status: 'completed', provider: 'identity', external_id: null, verification_url: null, verification_token: null },
      { workflow_id: id('cw'), check_type: 'screening', status: 'completed', provider: 'screening', external_id: null, verification_url: null, verification_token: null },
    ],
  })
  createWallets(investorId)
  if (!state.acceptances.has(investorId)) state.acceptances.set(investorId, [])
}

export function mockRequest({ method, path, query, body, formData, idempotencyKey }) {
  const known = path.match(/^\/investors\/(inv_[^/]+)/)
  if (known) {
    adoptInvestor(known[1])
    advance(known[1])
  }
  for (const r of routes) {
    if (r.method !== method) continue
    const m = path.match(r.pattern)
    if (m) return r.handler(m, { query, body, formData, idempotencyKey })
  }
  throw mockError(
    501,
    'mock_not_implemented',
    `The sample Bluum service has no answer for ${method} ${path}. It works in live mode.`,
  )
}

// Used by the sandbox tools page so a demo can be reset.
export function resetMock() {
  state.assets = buildAssets()
  state.offerings = buildOfferings()
  state.portfolios = buildPortfolios()
  for (const key of ['investors', 'wallets', 'deposits', 'withdrawals', 'fundingSources', 'orders', 'positions', 'transactions', 'subscriptions', 'acceptances', 'holdings']) {
    state[key] = new Map()
  }
}

export const mockState = state

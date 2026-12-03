// The Money screens: three wallets, move money, linked accounts, and the
// transaction list with a receipt beside it.

import { useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { api, formatDateTime, formatMoney, newKey, signed, txLabel, txTime } from '../api.js'
import { useLoad, useSession } from '../session.jsx'
import { AddMoney, BankAccounts, Withdraw } from './Money.jsx'
import { Card, Empty, ErrorNote, Field, KV, Loading, Notice, PageHead, Pill, SampleNote, Segmented, StatusPill, Tabs, NumberInput } from '../components/ui.jsx'

const NAMES = { NGN: 'Naira wallet', USD: 'US dollar wallet', KES: 'Kenyan shilling wallet' }
const ORDER = ['NGN', 'USD', 'KES']

const kindOf = (t) => {
  const type = String(t.type || '')
  if (/dividend|coupon/.test(type)) return 'dividends'
  if (/buy|sell|ptf|order|offering|trade/.test(type)) return 'trades'
  return Number(t.amount) >= 0 ? 'in' : 'out'
}
const labelOf = txLabel

// ---------------------------------------------------------------------------
// 10. Three wallets
// ---------------------------------------------------------------------------
export default function Money() {
  const navigate = useNavigate()
  const wallets = useLoad(() => api.money.wallets())
  const tx = useLoad(() => api.money.transactions())
  const deposits = useLoad(() => api.money.deposits())
  const subs = useLoad(() => api.offerings.mySubscriptions())
  const orders = useLoad(() => api.trade.orders())

  const ws = [...(wallets.data || [])].sort((a, b) => ORDER.indexOf(a.currency) - ORDER.indexOf(b.currency))
  // Everything keeping money back: offer applications and open buy orders.
  const holds = [
    ...(subs.data || [])
      .filter((s) => ['APPLIED', 'ALLOTMENT_PENDING'].includes(s.status))
      .map((s) => ({ id: s.id, to: `/offers/${s.offering_id}`, title: s.offering_name || 'Public offer', note: 'Held until allotment', amount: s.wallet_hold_amount, currency: s.funding_currency || s.currency })),
    ...(orders.data || [])
      .filter((o) => o.side === 'buy' && ['pending', 'partial', 'pending_cancel'].includes(o.status))
      .map((o) => ({ id: o.id, to: `/orders/${o.id}`, title: `Buy ${o.symbol}`, note: o.status === 'pending_cancel' ? 'Being cancelled' : 'Held for an open order', amount: o.held?.amount || o.estimated_total, currency: o.held?.currency || o.funding_currency || o.currency })),
  ]
  const incoming = (deposits.data || []).filter((d) => ['pending', 'processing', 'awaiting_funds', 'created'].includes(d.status))

  return (
    <div className="stack">
      <PageHead title="Money" sub="Three wallets. Each holds one currency.">
        <Link className="btn btn-outline" to="/money/accounts">Bank accounts</Link>
        <Link className="btn btn-outline" to="/money/move?tab=withdraw">Withdraw</Link>
        <Link className="btn btn-primary" to="/money/move">Add money</Link>
      </PageHead>

      {wallets.error && <ErrorNote error={wallets.error} onRetry={wallets.reload} />}
      <div className="grid g3">
        {wallets.loading ? [0, 1, 2].map((i) => <div className="tile" key={i}><Loading rows={3} /></div>) : ws.map((w) => (
          <div className="tile" key={w.id}>
            <div className="row"><span className="lab">{NAMES[w.currency] || w.currency}</span><Pill kind="quiet">{w.currency}</Pill></div>
            <div className="big">{formatMoney(w.available_balance, w.currency)}</div>
            <div className="sub muted">
              {Number(w.reserved_balance) > 0 ? `Available. ${formatMoney(w.reserved_balance, w.currency)} more is held for open orders or public offers (total ${formatMoney(w.balance, w.currency)})` : Number(w.pending_balance) > 0 ? `${formatMoney(w.pending_balance, w.currency)} on its way` : 'Available. Nothing on hold'}
            </div>
          </div>
        ))}
      </div>

      <div className="split">
        <Card title="Recent activity" flush action={<Link to="/money/transactions" className="small" style={{ fontWeight: 600 }}>See all</Link>}>
          {tx.loading ? <div className="card-body"><Loading rows={4} /></div> : !(tx.data || []).length ? <Empty title="Nothing yet">Deposits, trades and withdrawals show up here.</Empty> : (
            <table>
              <thead><tr><th>What</th><th>Date</th><th className="num">Amount</th><th>Status</th></tr></thead>
              <tbody>
                {tx.data.slice(0, 6).map((t) => (
                  <tr key={t.id} className="clickable" onClick={() => navigate(`/money/transactions?id=${t.id}`)}>
                    <td><strong>{labelOf(t)}</strong>{t.symbol && <div className="xs muted">{t.symbol}</div>}</td>
                    <td className="small muted">{formatDateTime(txTime(t))}</td>
                    <td className={`num ${Number(t.amount) >= 0 ? 'up' : ''}`}>{signed(t.amount, t.currency)}</td>
                    <td><StatusPill status={t.status || 'completed'} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>
        <div className="stack">
          <Card title="Holds">
            {holds.length ? holds.map((h) => (
              <Link key={h.id} to={h.to} className="list-row" style={{ color: 'inherit' }}>
                <div className="grow"><div style={{ fontWeight: 600, color: 'var(--ink)' }}>{h.title}</div><div className="xs muted">{h.note}</div></div>
                <strong>{formatMoney(h.amount, h.currency)}</strong>
              </Link>
            )) : <p className="small muted">Nothing is on hold.</p>}
          </Card>
          <Card title="On its way">
            {incoming.length ? incoming.map((d) => (
              <div className="list-row" key={d.id}><div className="grow"><div style={{ fontWeight: 600, color: 'var(--ink)' }}>Incoming deposit</div><div className="xs muted">{d.method?.replace(/_/g, ' ')}</div></div><strong>{formatMoney(d.amount, d.currency)}</strong></div>
            )) : <p className="small muted">Nothing is on its way.</p>}
          </Card>
          <p className="xs muted">Money usually shows within one banking day. Each currency stays in its own wallet.</p>
        </div>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// 11. Add money, withdraw and convert
// ---------------------------------------------------------------------------
export function MoneyMove() {
  const [params, setParams] = useSearchParams()
  const tab = params.get('tab') || 'add'
  const { isSampleData } = useSession()
  const wallets = useLoad(() => api.money.wallets())
  const deposits = useLoad(() => api.money.deposits())
  const sources = useLoad(() => api.money.fundingSources())
  const reload = () => { wallets.reload(); deposits.reload() }

  return (
    <div className="stack">
      <PageHead title="Add, withdraw or convert" sub="One place to move money in, out or between wallets." back={{ to: '/money', label: 'Money' }} />
      <Tabs value={tab} onChange={(v) => setParams({ tab: v })} label="What to do" options={[{ value: 'add', label: 'Add money' }, { value: 'withdraw', label: 'Withdraw' }, { value: 'convert', label: 'Convert' }]} />
      <div className="page-narrow" style={{ maxWidth: 760 }}>
        {tab === 'add' && <AddMoney sources={sources.data || []} deposits={deposits} onDone={reload} isSampleData={isSampleData} />}
        {tab === 'withdraw' && <Withdraw sources={sources.data || []} wallets={wallets.data || []} onDone={reload} />}
        {tab === 'convert' && <Convert wallets={wallets.data || []} onDone={reload} isSampleData={isSampleData} />}
      </div>
    </div>
  )
}

// The rate the quote used, read the way round that gives a number above 1.
function rateWords({ from, to, rate }) {
  const r = Number(rate)
  return r >= 1 ? `1 ${from} = ${formatMoney(r, to, { decimals: 4 })}` : `1 ${to} = ${formatMoney(1 / r, from, { decimals: 4 })}`
}

// Bluum documents no way to move money between wallets. In sample mode the
// sample service does it so the flow can be tested; in live mode it is off.
function Convert({ wallets, onDone, isSampleData }) {
  const [from, setFrom] = useState('NGN')
  const [to, setTo] = useState('USD')
  const [amount, setAmount] = useState('')
  const [quote, setQuote] = useState(null)
  const [done, setDone] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const w = wallets.find((x) => x.currency === from)
  const short = w ? Number(amount) - Number(w.available_balance) : 0

  const reset = () => { setQuote(null); setDone(null); setError(null) }
  function pickFrom(c) {
    setFrom(c)
    if (c === to) setTo(ORDER.find((x) => x !== c))
    reset()
  }

  async function run(fn) {
    setBusy(true)
    setError(null)
    try {
      await fn()
    } catch (e) {
      setError(e)
    } finally {
      setBusy(false)
    }
  }
  const getQuote = () => run(async () => setQuote((await api.money.quoteConversion({ from, to, amount })).data))
  const confirm = () => run(async () => {
    const res = await api.money.convert({ from, to, amount }, newKey())
    setDone(res.data)
    setQuote(null)
    setAmount('')
    onDone()
  })

  if (!isSampleData) {
    return <Card title="Convert"><Notice kind="info" title="Not available yet">Converting between wallets is coming later.</Notice></Card>
  }

  return (
    <Card title="Convert">
      {done && <div style={{ marginBottom: 14 }}><Notice kind="good" title="Converted">{formatMoney(done.amount, done.from)} became {formatMoney(done.receive_amount, done.to)}.</Notice></div>}
      <Field label="From"><select value={from} onChange={(e) => pickFrom(e.target.value)}>{ORDER.map((c) => <option key={c} value={c}>{c}</option>)}</select></Field>
      <Field label="To"><select value={to} onChange={(e) => { setTo(e.target.value); reset() }}>{ORDER.filter((c) => c !== from).map((c) => <option key={c} value={c}>{c}</option>)}</select></Field>
      <Field label={`Amount (${from})`} hint={w ? `Available ${formatMoney(w.available_balance, from)}` : undefined}><NumberInput value={amount} onChange={(v) => { setAmount(v); reset() }} /></Field>
      {short > 0.004 && <div style={{ marginBottom: 12 }}><Notice kind="warn">Not enough in this wallet. You are {formatMoney(short, from)} short.</Notice></div>}
      <ErrorNote error={error} />
      {quote ? (
        <>
          <KV k="You send" v={formatMoney(quote.amount, quote.from)} />
          <KV k="Fee" v={formatMoney(quote.fee_amount, quote.from)} />
          {Number(quote.rate) > 0 && <KV k="Rate" v={rateWords(quote)} />}
          <KV k="You get" v={formatMoney(quote.receive_amount, quote.to)} />
          <div className="stack-sm mt">
            <button className="btn btn-primary btn-block" disabled={busy || short > 0.004} onClick={confirm}>{busy ? 'Converting…' : 'Confirm and convert'}</button>
            <button className="btn btn-outline btn-block" disabled={busy} onClick={reset}>Back</button>
          </div>
        </>
      ) : (
        <button className="btn btn-primary btn-block" disabled={busy || !(Number(amount) > 0) || short > 0.004} onClick={getQuote}>Get quote</button>
      )}
      <SampleNote>Sample rate and fee. Converting real money is not available yet.</SampleNote>
    </Card>
  )
}

// ---------------------------------------------------------------------------
// 12. Linked accounts
// ---------------------------------------------------------------------------
export function MoneyAccounts() {
  const sources = useLoad(() => api.money.fundingSources())
  return (
    <div className="stack">
      <PageHead title="Linked accounts" sub="Withdrawals only go to accounts in your name." back={{ to: '/money', label: 'Money' }} />
      <BankAccounts sources={sources} />
      <p className="xs muted">We never ask for your PIN or password to link an account.</p>
    </div>
  )
}

// ---------------------------------------------------------------------------
// 13. Transactions and receipt
// ---------------------------------------------------------------------------
export function Transactions() {
  const [params, setParams] = useSearchParams()
  const [filter, setFilter] = useState('all')
  const tx = useLoad(() => api.money.transactions())
  const all = tx.data || []
  const rows = all.filter((t) => filter === 'all' || kindOf(t) === filter)
  const sel = all.find((t) => t.id === params.get('id')) || rows[0]

  return (
    <div className="stack">
      <PageHead title="Transactions" sub="Everything that moved in or out of your wallets." back={{ to: '/money', label: 'Money' }} />
      <Tabs value={filter} onChange={setFilter} label="Filter" options={[{ value: 'all', label: 'All' }, { value: 'in', label: 'Money in' }, { value: 'out', label: 'Money out' }, { value: 'trades', label: 'Trades' }, { value: 'dividends', label: 'Dividends' }]} />
      <div className="split">
        <Card flush>
          {tx.loading ? <div className="card-body"><Loading rows={5} /></div> : tx.error ? <div className="card-body"><ErrorNote error={tx.error} onRetry={tx.reload} /></div> : !rows.length ? <Empty title="Nothing here">Try another filter.</Empty> : (
            <table>
              <thead><tr><th>Date</th><th>What</th><th>Reference</th><th className="num">Amount</th><th>Status</th></tr></thead>
              <tbody>
                {rows.map((t) => (
                  <tr key={t.id} className="clickable" onClick={() => setParams({ id: t.id })} style={t.id === sel?.id ? { background: 'var(--dividendii-info-bg)' } : undefined}>
                    <td className="small muted">{formatDateTime(txTime(t))}</td>
                    <td><strong>{labelOf(t)}</strong></td>
                    <td className="xs muted">{String(t.id).slice(0, 14)}</td>
                    <td className={`num ${Number(t.amount) >= 0 ? 'up' : ''}`}>{signed(t.amount, t.currency)}</td>
                    <td><StatusPill status={t.status || 'completed'} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>
        {sel && (
          <Card title={labelOf(sel)}>
            <KV k="Amount" v={signed(sel.amount, sel.currency)} />
            <KV k="Wallet" v={NAMES[sel.currency] || sel.currency} />
            <KV k="Date" v={formatDateTime(txTime(sel))} />
            <KV k="Reference" v={String(sel.id).slice(0, 18)} />
            <KV k="Status" v={<StatusPill status={sel.status || 'completed'} />} />
            <button className="btn btn-outline btn-block mt" onClick={() => window.print()}>Download receipt</button>
          </Card>
        )}
      </div>
    </div>
  )
}

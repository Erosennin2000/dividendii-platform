// Portfolios: ready-made baskets of shares, bought by amount. Bluum calls
// these PTFs. This is the nearest thing in the API to the "funds" the earlier
// demo showed, and the wording is deliberately different: a basket Dividendii
// puts together is not a fund run by a fund house.

import { useEffect, useState } from 'react'
import { api, formatMoney, formatQuantity, formatPercent, newKey, signed, tone } from '../api.js'
import { useLoad, useSession } from '../session.jsx'
import { Card, Loading, Empty, Notice, ErrorNote, Field, Modal, useDebounced, NumberInput, FieldError, KV } from '../components/ui.jsx'

export default function Portfolios() {
  const portfolios = useLoad(() => api.portfolios.list())
  const holdings = useLoad(() => api.portfolios.holdings())
  const [dealing, setDealing] = useState(null)
  const sellOne = (h) => setDealing({ side: 'sell', holding: h, portfolio: (portfolios.data || []).find((p) => p.id === h.ptf_id) || { id: h.ptf_id, name: h.name, currency: h.currency, unit_price: h.unit_price } })

  const reload = () => {
    holdings.reload()
    portfolios.reload()
  }

  return (
    <div className="stack">
      <div className="page-head">
        <h1>Portfolios</h1>
        <p>A basket of shares in one purchase, bought by amount rather than by share.</p>
      </div>

      {(holdings.data || []).length > 0 && (
        <Card title="Your portfolios" flush>
          <table>
            <thead>
              <tr>
                <th>Portfolio</th>
                <th className="num">Units</th>
                <th className="num">Value</th>
                <th className="num">You paid</th>
                <th className="num">Gain or loss</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {holdings.data.map((h) => (
                <tr key={h.id}>
                  <td>
                    <strong>{h.name}</strong>
                  </td>
                  <td className="num">{formatQuantity(h.units)}</td>
                  <td className="num">{formatMoney(h.market_value, h.currency)}</td>
                  <td className="num">{formatMoney(h.total_cost_basis, h.currency)}</td>
                  <td className={`num ${tone(Number(h.market_value) - Number(h.total_cost_basis))}`}>{signed(Number(h.market_value) - Number(h.total_cost_basis), h.currency)}</td>
                  <td className="num"><button className="btn btn-danger btn-sm" onClick={() => sellOne(h)}>Sell</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}

      {portfolios.loading ? (
        <Loading rows={4} />
      ) : portfolios.error ? (
        <Card>
          <Empty title="Not available yet" action={<button className="btn btn-outline" onClick={portfolios.reload}>Try again</button>}>
            You cannot buy portfolios on this account yet.
          </Empty>
        </Card>
      ) : !(portfolios.data || []).length ? (
        <Card>
          <Empty title="No portfolios yet">
            None have been published yet.
          </Empty>
        </Card>
      ) : (
        <div className="grid g2">
          {portfolios.data.map((p) => (
            <Card key={p.id} title={p.name}>
              <div className="row" style={{ marginBottom: 12 }}>
                <div>
                  <div className="muted xs">Unit price</div>
                  <div style={{ fontSize: 20, fontWeight: 700 }}>{formatMoney(p.unit_price, p.currency)}</div>
                </div>
                <div style={{ textAlign: 'right' }}>
                  <div className="muted xs">Currency</div>
                  <div style={{ fontWeight: 500 }}>{p.currency}</div>
                </div>
              </div>

              {p.description && (
                <p className="small muted" style={{ marginBottom: 12 }}>
                  {p.description}
                </p>
              )}

              {p.minimum_investment && <p className="small" style={{ marginBottom: 12 }}>Smallest investment: <strong>{formatMoney(p.minimum_investment, p.currency)}</strong></p>}

              {(p.constituents || []).length > 0 && (
                <div style={{ marginBottom: 14 }}>
                  <div className="muted xs" style={{ marginBottom: 6 }}>
                    What is in it
                  </div>
                  {p.constituents.map((c) => (
                    <div className="kv" key={c.symbol}>
                      <span>{c.symbol}</span>
                      <span className="num">{formatPercent(Number(c.weight) * 100, 0)}</span>
                    </div>
                  ))}
                </div>
              )}

              <button className="btn btn-primary btn-block" onClick={() => setDealing({ side: 'buy', portfolio: p })}>
                Invest in this
              </button>
            </Card>
          ))}
        </div>
      )}

      {dealing && <DealPortfolio {...dealing} onClose={() => setDealing(null)} onDone={reload} />}
    </div>
  )
}

// Buy by amount, or sell by units. Enter, review, confirm, like every order.
function DealPortfolio({ side, portfolio, holding, onClose, onDone }) {
  const { canTrade } = useSession()
  const selling = side === 'sell'
  const held = Number(holding?.units || 0)
  const [value, setValue] = useState('')
  const [estimate, setEstimate] = useState(null)
  const [estimateError, setEstimateError] = useState(null)
  const [reviewing, setReviewing] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const [done, setDone] = useState(null)
  const debounced = useDebounced(value)
  const body = (v) => (selling ? { ptf_id: portfolio.id, side, units: v } : { ptf_id: portfolio.id, side, amount: v })

  useEffect(() => {
    setEstimateError(null)
    if (!(Number(debounced) > 0)) return setEstimate(null)
    let cancelled = false
    api.portfolios
      .estimate(body(debounced))
      .then((r) => !cancelled && setEstimate({ ...r.data, for: debounced }))
      .catch((e) => !cancelled && (setEstimate(null), setEstimateError(e)))
    return () => {
      cancelled = true
    }
  }, [debounced, portfolio.id]) // eslint-disable-line react-hooks/exhaustive-deps

  const minimum = Number(portfolio.minimum_investment || 0)
  const problem =
    value === ''
      ? null
      : !(Number(value) > 0)
        ? 'Enter a number greater than zero.'
        : selling
          ? Number(value) > held ? `You hold ${formatQuantity(held)} units.` : null
          : Number(value) < minimum ? `The smallest investment is ${formatMoney(minimum, portfolio.currency)}.` : null
  const ready = Boolean(canTrade && estimate && estimate.for === value && !problem)
  const lines = estimate?.fee_breakdown || estimate?.fees || []

  async function confirm() {
    setBusy(true)
    setError(null)
    try {
      const res = await api.portfolios.order(body(value), newKey())
      setDone(res.data)
      onDone()
    } catch (err) {
      setError(err)
    } finally {
      setBusy(false)
    }
  }

  const figures = estimate && (
    <div style={{ margin: '12px 0' }}>
      <KV k="Units" v={formatQuantity(estimate.units)} />
      <KV k="Price per unit" v={formatMoney(estimate.unit_price || portfolio.unit_price, portfolio.currency)} />
      <KV k="Value" v={formatMoney(estimate.order_value, portfolio.currency)} />
      {lines.map((f, i) => <KV key={i} k={f.name || f.type || 'Charge'} v={formatMoney(f.amount, portfolio.currency)} />)}
      <div className="kv total">
        <span>{selling ? 'You receive about' : 'Total from your wallet'}</span>
        <span className="num">{formatMoney(estimate.estimated_total, portfolio.currency)}</span>
      </div>
    </div>
  )

  return (
    <Modal title={`${selling ? 'Sell' : 'Buy'} ${portfolio.name}`} onClose={onClose}>
      {done ? (
        <div className="stack">
          <Notice kind="good" title={selling ? 'Sold' : 'Done'}>
            {selling
              ? `${formatQuantity(done.units)} units sold. The money is in your ${portfolio.currency} wallet.`
              : `You bought ${formatQuantity(done.units)} units of ${portfolio.name}.`}
          </Notice>
          <button className="btn btn-primary" onClick={onClose}>
            Close
          </button>
        </div>
      ) : reviewing ? (
        <div>
          <h3>Review your order</h3>
          {figures}
          <ErrorNote error={error} />
          <div className="stack-sm">
            <button className={`btn btn-block ${selling ? 'btn-sell' : 'btn-primary'}`} disabled={busy} onClick={confirm}>
              {busy ? 'Placing…' : `Confirm and ${side}`}
            </button>
            <button className="btn btn-outline btn-block" disabled={busy} onClick={() => setReviewing(false)}>Back</button>
          </div>
        </div>
      ) : (
        <form onSubmit={(e) => { e.preventDefault(); if (ready) setReviewing(true) }}>
          {!canTrade && (
            <div style={{ marginBottom: 14 }}>
              <Notice kind="warn">Your account is not active for trading yet.</Notice>
            </div>
          )}

          <Field
            label={selling ? 'How many units to sell' : `How much do you want to put in? (${portfolio.currency})`}
            hint={selling ? `You hold ${formatQuantity(held)} units.` : `Each unit costs ${formatMoney(portfolio.unit_price, portfolio.currency)}. You can hold part of a unit.`}
          >
            <NumberInput value={value} onChange={setValue} decimals={selling ? 6 : 2} required autoFocus />
            <FieldError>{problem}</FieldError>
          </Field>
          {selling && <button type="button" className="linkbtn" onClick={() => setValue(String(held))}>Sell all</button>}

          {!problem && figures}
          <ErrorNote error={estimateError} />

          <button className={`btn btn-block ${selling ? 'btn-sell' : 'btn-primary'}`} disabled={!ready}>
            Review {side} order
          </button>
        </form>
      )}
    </Modal>
  )
}

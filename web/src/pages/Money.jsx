// Money in and out: wallets, bank accounts, deposits, withdrawals, history.
//
// A deposit by manual transfer returns a reference code the customer must put
// on the transfer, and that code expires, so it is shown large and with its
// deadline.

import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { api, formatMoney, formatDate, formatDateTime, newKey } from '../api.js'
import { useLoad, useSession } from '../session.jsx'
import { Card, Loading, Empty, Notice, ErrorNote, Field, Segmented, StatusPill, Modal, NumberInput, FieldError } from '../components/ui.jsx'

const CURRENCIES = [
  { value: 'NGN', label: 'Naira' },
  { value: 'USD', label: 'Dollars' },
  { value: 'KES', label: 'Shillings' },
]

const METHODS = [
  { value: 'manual_bank_transfer', label: 'Bank transfer', note: 'You send money from your bank using a reference code.', outNote: 'Sent to your bank account. Usually arrives within one banking day.' },
  { value: 'ach', label: 'Direct debit', note: 'We take it from a US bank account you have connected.' },
  { value: 'card', label: 'Card', note: 'Pay by debit or credit card.' },
  { value: 'wire', label: 'Wire transfer', note: 'A US bank wire, using the details we give you.' },
  { value: 'international_wire', label: 'International wire', note: 'From a bank outside the United States.' },
]

// Which way of paying works for which wallet. Naira and shilling wallets are
// filled by bank transfer; direct debit and cards are for dollars. The server
// enforces the same table.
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
const COUNTRY_OF = { NGN: 'NG', KES: 'KE' }

// Bluum shows account numbers masked for linked banks; for ones typed in
// they return the number, so only the last four digits are ever displayed.
export const lastFour = (n) => (n ? String(n).slice(-4) : '')

export { METHODS, CURRENCIES }

export function AddMoney({ sources, deposits, onDone, isSampleData }) {
  const [amount, setAmount] = useState('')
  const [currency, setCurrency] = useState('NGN')
  const [method, setMethod] = useState('manual_bank_transfer')
  const [fundingSource, setFundingSource] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const [created, setCreated] = useState(null)

  const allowed = METHODS.filter((m) => (DEPOSIT_METHODS[currency] || []).includes(m.value))
  const waiting = (deposits.data || []).filter((d) => ['pending', 'processing', 'awaiting_funds', 'created'].includes(d.status))
  const chosen = METHODS.find((m) => m.value === method)
  function changeCurrency(c) {
    setCurrency(c)
    setMethod((DEPOSIT_METHODS[c] || [])[0] || '')
    setFundingSource('')
  }
  const needsSource = method === 'ach'
  const usable = sources.filter((s) => s.status === 'active' && (!s.currency || s.currency === currency))

  async function submit(e) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      const res = await api.money.deposit(
        { amount, currency, method, funding_source_id: needsSource ? fundingSource : undefined },
        newKey(),
      )
      setCreated(res.data)
      setAmount('')
      onDone()
    } catch (err) {
      setError(err)
    } finally {
      setBusy(false)
    }
  }

  async function cancelDeposit(id) {
    setError(null)
    try {
      await api.money.cancelDeposit(id)
      deposits.reload()
    } catch (err) {
      setError(err)
    }
  }

  async function markReceived(id) {
    await api.money.simulateDeposit(id).catch(() => {})
    setCreated(null)
    onDone()
    deposits.reload()
  }

  return (
    <div className="split">
      <Card title="Add money">
        <form onSubmit={submit}>
          <Field label="Currency">
            <select value={currency} onChange={(e) => changeCurrency(e.target.value)}>
              {CURRENCIES.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label} ({c.value})
                </option>
              ))}
            </select>
          </Field>

          <Field label="How much">
            <NumberInput value={amount} onChange={setAmount} required placeholder="0.00" />
          </Field>

          <Field label="How you want to pay" hint={chosen?.note}>
            <select value={method} onChange={(e) => setMethod(e.target.value)}>
              {allowed.map((m) => (
                <option key={m.value} value={m.value}>
                  {m.label}
                </option>
              ))}
            </select>
          </Field>

          {needsSource && (
            <Field label="From which account">
              <select value={fundingSource} onChange={(e) => setFundingSource(e.target.value)} required>
                <option value="">Choose an account</option>
                {usable.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.bank_name} ending {lastFour(s.account_number)}
                  </option>
                ))}
              </select>
              {!usable.length && <span className="hint">You have no {currency} account saved. <Link to="/money/accounts">Add a bank account</Link>.</span>}
            </Field>
          )}

          <ErrorNote error={error} />

          <button className="btn btn-primary btn-block" disabled={busy || !amount || (needsSource && !fundingSource)}>
            {busy ? 'Setting it up…' : 'Continue'}
          </button>
        </form>
      </Card>

      <Card title="Money on its way" flush>
        {deposits.loading ? (
          <div className="card-body">
            <Loading rows={3} />
          </div>
        ) : !waiting.length ? (
          <Empty title="Nothing pending">Deposits appear here while they are on their way. Finished ones are in your transactions.</Empty>
        ) : (
          <table>
            <tbody>
              {waiting.slice(0, 8).map((d) => (
                <tr key={d.id}>
                  <td>
                    <strong>{formatMoney(d.amount, d.currency)}</strong>
                    <div className="xs muted">
                      {METHODS.find((m) => m.value === d.method)?.label || d.method} · {formatDate(d.created ? d.created * 1000 : d.created_at)}
                    </div>
                    {d.method_details?.reference_code && <div className="xs muted">Reference {d.method_details.reference_code}</div>}
                  </td>
                  <td className="num">
                    <StatusPill status={d.status} />
                    {d.status === 'pending' && (
                      <div className="wrap" style={{ marginTop: 6, justifyContent: 'flex-end' }}>
                        {d.method_details && (
                          <button className="btn btn-quiet btn-sm" onClick={() => setCreated(d)}>
                            See details
                          </button>
                        )}
                        <button className="btn btn-quiet btn-sm" onClick={() => cancelDeposit(d.id)}>
                          Cancel
                        </button>
                        {isSampleData && (
                          <button className="btn btn-quiet btn-sm" onClick={() => markReceived(d.id)}>
                            Mark received
                          </button>
                        )}
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>

      {created && (
        <Modal title="How to send your money" onClose={() => setCreated(null)}>
          {created.status === 'completed' ? (
            <Notice kind="good" title="Done">
              {formatMoney(created.amount, created.currency)} is in your wallet.
            </Notice>
          ) : created.method_details?.bank_details ? (
            <div className="stack">
              <Notice kind="warn" title="Put this reference on the transfer">
                Without it, the money cannot be matched to your account.
              </Notice>

              <div style={{ textAlign: 'center', padding: 16, background: 'var(--panel)', borderRadius: 8 }}>
                <div className="xs muted">Reference</div>
                <div style={{ fontSize: 26, fontWeight: 700, letterSpacing: 2 }}>{created.method_details.reference_code}</div>
              </div>

              <div>
                <div className="kv">
                  <span className="muted">Bank</span>
                  <span>{created.method_details.bank_details.bank_name}</span>
                </div>
                <div className="kv">
                  <span className="muted">Account name</span>
                  <span>{created.method_details.bank_details.account_name}</span>
                </div>
                <div className="kv">
                  <span className="muted">Account number</span>
                  <span className="num">{created.method_details.bank_details.account_number}</span>
                </div>
                <div className="kv total">
                  <span>Amount</span>
                  <span className="num">{formatMoney(created.amount, created.currency)}</span>
                </div>
              </div>

              {created.method_details.bank_details.instructions && (
                <p className="small">{created.method_details.bank_details.instructions}</p>
              )}
              {created.method_details.expires_at && (
                <p className="small muted">
                  Send it before {formatDateTime(created.method_details.expires_at)}. After that the reference stops working and you
                  will need a new one.
                </p>
              )}
            </div>
          ) : (
            <Notice kind="info" title="Being set up">
              This deposit is <StatusPill status={created.status} />.
            </Notice>
          )}
        </Modal>
      )}
    </div>
  )
}

export function Withdraw({ sources, wallets, onDone }) {
  const [amount, setAmount] = useState('')
  const [currency, setCurrency] = useState('NGN')
  const [method, setMethod] = useState('manual_bank_transfer')
  const [fundingSource, setFundingSource] = useState('')
  const [quote, setQuote] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const [done, setDone] = useState(null)
  const history = useLoad(() => api.money.withdrawals())

  const wallet = wallets.find((w) => w.currency === currency)
  const allowed = METHODS.filter((m) => (WITHDRAWAL_METHODS[currency] || []).includes(m.value))
  const usable = sources.filter((s) => s.status === 'active' && (!s.currency || s.currency === currency))
  const withdrawable = wallet ? wallet.cash_withdrawable ?? wallet.available_balance : null

  // The most that can leave is what is withdrawable less the fee on it.
  const [maxNote, setMaxNote] = useState(null)
  async function withdrawAll() {
    setError(null)
    setMaxNote(null)
    try {
      const all = Number(withdrawable)
      const first = (await api.money.quoteWithdrawal({ amount: all.toFixed(2), currency, method })).data
      const most = Math.floor((all - Number(first.fee_amount)) * 100 + 1e-6) / 100
      setAmount(most.toFixed(2))
      setMaxNote(`${formatMoney(most, currency)}, leaving room for the ${formatMoney(first.fee_amount, currency)} fee.`)
    } catch (err) {
      setError(err)
    }
  }

  function changeCurrency(c) {
    setMaxNote(null)
    setAmount('')
    setCurrency(c)
    setMethod((WITHDRAWAL_METHODS[c] || [])[0] || '')
    setFundingSource('')
  }

  async function getQuote(e) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      const res = await api.money.quoteWithdrawal({ amount, currency, method })
      setQuote(res.data)
    } catch (err) {
      setError(err)
    } finally {
      setBusy(false)
    }
  }

  async function confirm() {
    setBusy(true)
    setError(null)
    try {
      const res = await api.money.withdraw({ amount, currency, method, funding_source_id: fundingSource }, newKey())
      setDone(res.data)
      setQuote(null)
      setAmount('')
      onDone()
      history.reload()
    } catch (err) {
      setError(err)
      setQuote(null)
    } finally {
      setBusy(false)
    }
  }

  async function cancel(id) {
    setError(null)
    try {
      await api.money.cancelWithdrawal(id)
      onDone()
      history.reload()
    } catch (err) {
      setError(err)
    }
  }

  return (
    <div className="stack">
      <Card title="Withdraw to your bank">
        {done && (
          <div style={{ marginBottom: 16 }}>
            <Notice kind="good" title="On its way">
              {formatMoney(done.amount, done.currency)} is being sent to your bank. You can cancel it below until the
              payout starts.
            </Notice>
          </div>
        )}

        <form onSubmit={getQuote} style={{ maxWidth: 420 }}>
          <Field label="Currency">
            <select value={currency} onChange={(e) => changeCurrency(e.target.value)}>
              {CURRENCIES.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label} ({c.value})
                </option>
              ))}
            </select>
          </Field>

          <Field
            label="How much"
            hint={
              wallet
                ? `You can withdraw ${formatMoney(withdrawable, currency)}. Cash held for open orders or public offers cannot be withdrawn.`
                : undefined
            }
          >
            <NumberInput value={amount} onChange={(v) => { setAmount(v); setMaxNote(null) }} required />
            <FieldError>{amount !== '' && withdrawable !== null && Number(amount) > Number(withdrawable) ? `That is more than the ${formatMoney(withdrawable, currency)} you can withdraw.` : null}</FieldError>
          </Field>

          {Number(withdrawable) > 0 && (
            <p className="xs" style={{ margin: '-6px 0 12px' }}>
              <button type="button" className="linkbtn" onClick={withdrawAll}>Withdraw all</button>
              {maxNote && <span className="muted"> {maxNote}</span>}
            </p>
          )}

          <Field label="How it is sent" hint={METHODS.find((m) => m.value === method)?.outNote}>
            <select value={method} onChange={(e) => setMethod(e.target.value)} required>
              {allowed.map((m) => (
                <option key={m.value} value={m.value}>
                  {m.label}
                </option>
              ))}
            </select>
          </Field>

          <Field label="Where it goes">
            <select value={fundingSource} onChange={(e) => setFundingSource(e.target.value)} required>
              <option value="">Choose an account</option>
              {usable.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.bank_name} ending {lastFour(s.account_number)}
                </option>
              ))}
            </select>
            {!usable.length && <span className="hint">You have no {currency} account saved. <Link to="/money/accounts">Add a bank account</Link>.</span>}
          </Field>

          <ErrorNote error={error} />

          <button className="btn btn-outline" disabled={busy || !amount || !fundingSource || !method}>
            {busy ? 'Checking…' : 'See the fee'}
          </button>
        </form>

        {quote && (
          <Modal
            title="Confirm your withdrawal"
            onClose={() => setQuote(null)}
            footer={
              <div className="wrap">
                <button className="btn btn-primary" onClick={confirm} disabled={busy}>
                  {busy ? 'Sending…' : 'Yes, withdraw'}
                </button>
                <button className="btn btn-quiet" onClick={() => setQuote(null)}>
                  Cancel
                </button>
              </div>
            }
          >
            <div className="kv">
              <span className="muted">Amount</span>
              <span className="num">{formatMoney(quote.amount, quote.currency)}</span>
            </div>
            <div className="kv">
              <span className="muted">Fee</span>
              <span className="num">{formatMoney(quote.fee_amount, quote.currency)}</span>
            </div>
            <div className="kv total">
              <span>Taken from your wallet</span>
              <span className="num">{formatMoney(quote.total_amount, quote.currency)}</span>
            </div>
            {quote.minimum_amount && (
              <p className="xs muted" style={{ marginTop: 10 }}>
                The smallest withdrawal is {formatMoney(quote.minimum_amount, quote.currency)}.
              </p>
            )}
          </Modal>
        )}
      </Card>

      <Card title="Your withdrawals" flush>
        {history.loading ? (
          <div className="card-body">
            <Loading rows={2} />
          </div>
        ) : !(history.data || []).length ? (
          <Empty title="No withdrawals yet">When you withdraw, it shows here with its status.</Empty>
        ) : (
          <table>
            <tbody>
              {history.data.slice(0, 8).map((w) => (
                <tr key={w.id}>
                  <td>
                    <strong>{formatMoney(w.amount, w.currency)}</strong>
                    <div className="xs muted">
                      {METHODS.find((m) => m.value === w.method)?.label || w.method} · {formatDate(w.created ? w.created * 1000 : w.created_at)}
                    </div>
                  </td>
                  <td className="num">
                    <StatusPill status={w.status} />
                    {w.status === 'pending' && (
                      <div style={{ marginTop: 6 }}>
                        <button className="btn btn-quiet btn-sm" onClick={() => cancel(w.id)}>
                          Cancel
                        </button>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </div>
  )
}

export function BankAccounts({ sources }) {
  const blank = { bank_name: '', bank_code: '', account_holder_name: '', account_number: '', routing_number: '', bank_account_type: 'CHECKING', currency: 'NGN' }
  const [adding, setAdding] = useState(false)
  const [form, setForm] = useState(blank)
  const [banks, setBanks] = useState([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)

  const country = COUNTRY_OF[form.currency]
  // A bank list for naira and shilling accounts, so the name and code are exact.
  useEffect(() => {
    if (!adding || !country) return setBanks([])
    api.money.banks(country).then((r) => setBanks(r.data || [])).catch(() => setBanks([]))
  }, [adding, country])

  function pickBank(name) {
    const b = banks.find((x) => x.name === name)
    setForm((f) => ({ ...f, bank_name: name, bank_code: b?.bank_code || '' }))
  }

  const digits = form.account_number.trim()
  const rule = { NGN: [/^\d{10}$/, 'A Nigerian account number has exactly 10 digits.'], KES: [/^\d{6,16}$/, '6 to 16 digits.'], USD: [/^\d{4,17}$/, '4 to 17 digits.'] }[form.currency]
  const accountProblem = digits !== '' && rule && !rule[0].test(digits) ? rule[1] : null
  const routingProblem = form.routing_number !== '' && !/^\d{9}$/.test(form.routing_number.trim()) ? 'A routing number has 9 digits.' : null

  async function submit(e) {
    e.preventDefault()
    if (accountProblem || routingProblem) return
    setBusy(true)
    setError(null)
    try {
      await api.money.addFundingSource({
        type: 'manual',
        bank_name: form.bank_name,
        bank_code: form.bank_code || undefined,
        account_holder_name: form.account_holder_name,
        account_number: form.account_number,
        routing_number: form.currency === 'USD' ? form.routing_number || undefined : undefined,
        bank_account_type: form.currency === 'USD' ? form.bank_account_type : undefined,
        country: country || (form.currency === 'USD' ? 'US' : undefined),
        currency: form.currency,
      })
      setAdding(false)
      setForm(blank)
      sources.reload()
    } catch (err) {
      setError(err)
    } finally {
      setBusy(false)
    }
  }

  const [removing, setRemoving] = useState(null)
  async function remove(id) {
    setError(null)
    setRemoving(null)
    try {
      await api.money.removeFundingSource(id)
      sources.reload()
    } catch (err) {
      setError(err)
    }
  }

  const active = (sources.data || []).filter((s) => s.status !== 'disconnected')

  return (
    <Card
      title="Bank accounts"
      action={
        <button className="btn btn-outline btn-sm" onClick={() => setAdding(true)}>
          Add an account
        </button>
      }
    >
      {sources.loading ? (
        <Loading rows={2} />
      ) : !active.length ? (
        <Empty title="No accounts yet">Add one to take money out, or to pay in by direct debit.</Empty>
      ) : (
        <div className="stack-sm">
          {active.map((s) => (
            <div className="row" key={s.id}>
              <span>
                <strong>{s.bank_name}</strong>
                <span className="muted"> ending {lastFour(s.account_number)}</span>
                {s.account_holder_name && <span className="xs muted"> · {s.account_holder_name}</span>}
                {s.currency && <span className="xs muted"> · {s.currency}</span>}
              </span>
              <span className="wrap">
                <StatusPill status={s.status} />
                <button className="btn btn-quiet btn-sm" onClick={() => setRemoving(s)}>
                  Remove
                </button>
              </span>
            </div>
          ))}
        </div>
      )}
      {!adding && <ErrorNote error={error} />}

      {removing && (
        <Modal title="Remove this account?" onClose={() => setRemoving(null)}>
          <p className="small" style={{ marginBottom: 16 }}>
            {removing.bank_name} ending {lastFour(removing.account_number)}. You will have to add it again to use it.
          </p>
          <div className="wrap">
            <button className="btn btn-danger" onClick={() => remove(removing.id)}>Yes, remove it</button>
            <button className="btn btn-quiet" onClick={() => setRemoving(null)}>Keep it</button>
          </div>
        </Modal>
      )}

      {adding && (
        <Modal title="Add a bank account" onClose={() => setAdding(false)}>
          <form onSubmit={submit}>
            <Field label="Currency of the account">
              <select value={form.currency} onChange={(e) => setForm({ ...blank, currency: e.target.value })}>
                {CURRENCIES.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label} ({c.value})
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Bank">
              {banks.length ? (
                <select value={form.bank_name} onChange={(e) => pickBank(e.target.value)} required>
                  <option value="">Choose your bank</option>
                  {banks.map((b) => (
                    <option key={b.code} value={b.name}>
                      {b.name}
                    </option>
                  ))}
                </select>
              ) : (
                <input value={form.bank_name} onChange={(e) => setForm({ ...form, bank_name: e.target.value })} required />
              )}
            </Field>
            <Field label="Name on the account" hint="Exactly as the bank has it.">
              <input value={form.account_holder_name} onChange={(e) => setForm({ ...form, account_holder_name: e.target.value })} required maxLength={70} />
            </Field>
            <Field label="Account number">
              <input value={form.account_number} onChange={(e) => setForm({ ...form, account_number: e.target.value })} required inputMode="numeric" maxLength={17} aria-invalid={accountProblem ? true : undefined} />
              <FieldError>{accountProblem}</FieldError>
            </Field>
            {form.currency === 'USD' && (
              <>
                <Field label="Routing number" hint="Nine digits, for US bank accounts.">
                  <input value={form.routing_number} onChange={(e) => setForm({ ...form, routing_number: e.target.value })} inputMode="numeric" maxLength={9} required aria-invalid={routingProblem ? true : undefined} />
                  <FieldError>{routingProblem}</FieldError>
                </Field>
                <Field label="Account type">
                  <select value={form.bank_account_type} onChange={(e) => setForm({ ...form, bank_account_type: e.target.value })}>
                    <option value="CHECKING">Checking</option>
                    <option value="SAVINGS">Savings</option>
                  </select>
                </Field>
              </>
            )}
            <ErrorNote error={error} />
            <button className="btn btn-primary btn-block" disabled={busy}>
              {busy ? 'Adding…' : 'Add it'}
            </button>
          </form>
        </Modal>
      )}
    </Card>
  )
}

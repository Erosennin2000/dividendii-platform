// Opening the account. Bluum needs a full regulated profile before it will
// create an investor, so this collects it in short steps, shows each
// agreement exactly as Bluum words it, records the real time and device of
// each click, and then hands the customer to the identity check.

import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import {
  nameProblem, dateOfBirthProblem, phoneProblem, streetProblem, cityProblem, unitProblem,
  stateProblem, postalProblem, taxIdProblem, emailProblem, textProblem,
} from '../account-checks.js'
import { api } from '../api.js'
import { useSession } from '../session.jsx'
import { Card, Field, FieldError, ErrorNote, Notice, DisclosureList, StatusPill, Loading } from '../components/ui.jsx'

const COUNTRIES = [
  ['NG', 'Nigeria'], ['KE', 'Kenya'], ['GH', 'Ghana'], ['ZA', 'South Africa'], ['US', 'United States'],
  ['GB', 'United Kingdom'], ['CA', 'Canada'], ['AE', 'United Arab Emirates'], ['DE', 'Germany'], ['FR', 'France'],
  ['IE', 'Ireland'], ['IN', 'India'], ['CN', 'China'], ['AU', 'Australia'],
]

const TAX_ID_TYPES = [
  ['NIN', 'National identification number (NIN)'],
  ['TIN', 'Tax identification number (TIN)'],
  ['SSN', 'US social security number (SSN)'],
  ['ITIN', 'US individual taxpayer number (ITIN)'],
  ['KRA_PIN', 'Kenya KRA PIN'],
  ['NINO', 'UK national insurance number'],
  ['UTR', 'UK unique taxpayer reference'],
  ['SIN', 'Canadian social insurance number'],
  ['PAN', 'Indian PAN'],
  ['OTHER', 'Another kind of number'],
]

const FUNDING = [
  ['employment_income', 'Salary or wages'],
  ['business_income', 'My business'],
  ['savings', 'Savings'],
  ['investments', 'Other investments'],
  ['inheritance', 'Inheritance or gift'],
  ['family', 'Family support'],
]

// Ranges in US dollars, as Bluum asks for them.
const RANGES = [
  ['0', '10000', 'Under $10,000'],
  ['10000', '25000', '$10,000 to $25,000'],
  ['25000', '50000', '$25,000 to $50,000'],
  ['50000', '100000', '$50,000 to $100,000'],
  ['100000', '250000', '$100,000 to $250,000'],
  ['250000', '1000000', 'Over $250,000'],
]

const EMPLOYMENT = [
  ['employed', 'Employed'],
  ['self_employed', 'Self-employed'],
  ['unemployed', 'Not working'],
  ['retired', 'Retired'],
  ['student', 'Student'],
]

// The agreement steps Bluum shows when opening an account.
const ACCOUNT_OPENING_STEPS = ['step_7_w8_certification', 'step_9_broker_agreements', 'platform_signup']

// Which agreements this customer has to sign here: the ones that need a tick (or a hosted page),
// for the account-opening steps, on the customer's own route. The page list and the "is anything
// left" check both use this, so they can never disagree.
const needsSigning = (d, route) =>
  Boolean(d.requires_acknowledgement) &&
  (!d.route || d.route === 'all' || d.route === route) &&
  (d.kind === 'html' || ACCOUNT_OPENING_STEPS.includes(d.step))

const STEPS = ['About you', 'Address', 'Your finances', 'Affiliations', 'Agreements', 'Identity']

const rangeFrom = (v) => {
  const [min, max] = v.split('-')
  return min === undefined || max === undefined ? undefined : { min, max }
}

function YesNo({ label, value, onChange, hint, problem }) {
  return (
    <fieldset className="field" style={{ border: 0, padding: 0, margin: '0 0 14px' }}>
      <legend style={{ marginBottom: 6 }}>{label}</legend>
      {hint && <span className="hint">{hint}</span>}
      <div className="wrap">
        <label className="check">
          <input type="radio" checked={value === true} onChange={() => onChange(true)} required /> <span>Yes</span>
        </label>
        <label className="check">
          <input type="radio" checked={value === false} onChange={() => onChange(false)} required /> <span>No</span>
        </label>
      </div>
      <FieldError>{problem}</FieldError>
    </fieldset>
  )
}

export default function Onboarding() {
  const { user, account, refresh, stage } = useSession()
  const navigate = useNavigate()

  // The step is part of the address, so the browser's Back goes back one step.
  const [params, setParams] = useSearchParams()
  const asked = Math.min(Math.max(Number(params.get('step')) || 1, 1), STEPS.length) - 1
  const setStep = useCallback((n, replace = false) => setParams({ step: String(n + 1) }, { replace }), [setParams])
  const [tried, setTried] = useState({}) // steps where Continue was pressed
  const [left, setLeft] = useState({}) // boxes the customer has moved on from
  const [showTax, setShowTax] = useState(false)
  const [draftState, setDraftState] = useState('loading')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)

  const [f, setF] = useState({
    first_name: '', middle_name: '', last_name: '', date_of_birth: '', phone: '',
    country_of_citizenship: 'NG', country_of_birth: 'NG', country_of_tax_residence: 'NG',
    street: '', unit: '', city: '', state: '', postal_code: '', address_country: 'NG',
    tax_id: '', tax_id_type: 'NIN',
    funding_source: ['employment_income'], annual_income: '', liquid_net_worth: '',
    employment_status: 'employed', employer_name: '', employment_position: '',
    is_control_person: null, is_affiliated_exchange_or_finra: null,
    is_politically_exposed: null, immediate_family_exposed: null,
    company_name: '', company_address: '', company_email: '', company_ticker: '',
  })
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }))

  // Nobody can be further on than the first step that still has a problem.
  const firstBad = [0, 1, 2, 3].find((i) => Object.keys(stepProblems(i, f)).length)
  const step = user?.has_investor ? Math.max(asked, 4) : Math.min(asked, firstBad ?? 4)

  // What to show beside a box: after leaving it, or after pressing Continue.
  const problems = stepProblems(step, f)
  const why = (k) => (tried[step] || left[k] ? problems[k] || null : null)
  const bind = (k) => ({
    value: f[k],
    onChange: (e) => set(k, e.target.value),
    onBlur: () => f[k] !== '' && setLeft((x) => ({ ...x, [k]: true })),
    'aria-invalid': why(k) ? true : undefined,
  })

  // Bring back what was saved, once.
  useEffect(() => {
    if (user?.has_investor) return setDraftState('ready')
    let live = true
    api.account
      .draft()
      .then((r) => {
        if (!live || !r.data) return
        setF((x) => ({ ...x, ...r.data.fields }))
        if (!params.get('step')) setStep(r.data.step, true)
      })
      .catch(() => {})
      .finally(() => live && setDraftState('ready'))
    return () => { live = false }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  // Keep it saved as they go. The tax number never leaves this screen.
  useEffect(() => {
    if (draftState !== 'ready' || user?.has_investor || !f.first_name) return
    const { tax_id: _never, ...fields } = f
    const t = setTimeout(() => api.account.saveDraft(step, fields).catch(() => {}), 600)
    return () => clearTimeout(t)
  }, [f, step, draftState, user?.has_investor])

  const [disclosures, setDisclosures] = useState(null)
  const [accepted, setAccepted] = useState({}) // disclosure id -> ISO time of the click
  const [files, setFiles] = useState({})
  const [idDetails, setIdDetails] = useState({ government_id_number: '', government_id_type: 'passport', government_id_issuing_country: 'NG' })

  const isUs = f.country_of_tax_residence === 'US'
  const route = isUs ? 'us' : 'international'
  const usAddress = isUs || f.address_country === 'US'
  const needsCompany = f.is_control_person === true || f.is_affiliated_exchange_or_finra === true

  // Pick up where the customer left off rather than starting again.
  const stillToSign = (account?.outstanding_disclosures || []).filter((d) => needsSigning(d, route)).length
  useEffect(() => {
    if (!user?.has_investor) return
    setStep(stillToSign ? 4 : 5, true)
  }, [user?.has_investor, stillToSign, setStep])

  // The agreements, as Bluum words them, for this customer's route.
  useEffect(() => {
    if (step !== 4) return
    setDisclosures(null)
    const load = user?.has_investor ? api.account.outstanding(undefined, route) : api.account.disclosures({ route })
    load
      .then((r) => {
        const shown = r.data.filter((d) => needsSigning(d, route))
        // Bluum requires the margin disclosure to be acknowledged on every
        // account, even cash-only ones, but lists the document itself under a
        // later step with no tick box. Show it here, with a tick box, and send
        // it as margin_disclosure_acknowledged when the account is created.
        if (!user?.has_investor && !shown.some((d) => d.agreement_key === 'margin_disclosure_acknowledged')) {
          const margin = r.data.find((d) => d.id === 'alpaca_library_margin_disclosure_statement')
          if (margin) {
            shown.push({ ...margin, requires_acknowledgement: true, agreement_key: 'margin_disclosure_acknowledged' })
          }
        }
        setDisclosures(shown)
      })
      .catch(setError)
  }, [step, route, user?.has_investor])

  function toggle(id) {
    setAccepted((a) => {
      const next = { ...a }
      if (next[id]) delete next[id]
      else next[id] = new Date().toISOString() // the real click
      return next
    })
  }

  const next = (e) => {
    e.preventDefault()
    setError(null)
    setTried((t) => ({ ...t, [step]: true }))
    if (Object.keys(problems).length) {
      setTimeout(() => document.querySelector('.field-error')?.scrollIntoView({ block: 'center' }), 0)
      return
    }
    setStep(step + 1)
  }

  const payload = useMemo(
    () => ({
      first_name: f.first_name.trim(),
      middle_name: f.middle_name.trim() || undefined,
      last_name: f.last_name.trim(),
      date_of_birth: f.date_of_birth,
      phone: f.phone.trim(),
      country_of_citizenship: f.country_of_citizenship,
      country_of_birth: f.country_of_birth,
      country_of_tax_residence: f.country_of_tax_residence,
      tax_id: f.tax_id.trim(),
      tax_id_type: f.tax_id_type,
      funding_source: f.funding_source,
      annual_income: rangeFrom(f.annual_income),
      liquid_net_worth: rangeFrom(f.liquid_net_worth),
      employment_status: f.employment_status,
      employer_name: f.employer_name.trim() || undefined,
      employment_position: f.employment_position.trim() || undefined,
      address: {
        street: [f.street.trim()],
        unit: f.unit.trim() || undefined,
        city: f.city.trim(),
        state: f.state.trim() || undefined,
        postal_code: f.postal_code.trim() || undefined,
        country: f.address_country,
      },
      is_control_person: f.is_control_person,
      is_affiliated_exchange_or_finra: f.is_affiliated_exchange_or_finra,
      is_politically_exposed: f.is_politically_exposed,
      immediate_family_exposed: f.immediate_family_exposed,
      affiliated_company: needsCompany
        ? { name: f.company_name.trim(), address: f.company_address.trim(), compliance_email: f.company_email.trim(), ticker: f.company_ticker.trim() || undefined }
        : undefined,
    }),
    [f, needsCompany],
  )

  async function submitAgreements(e) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      if (!user?.has_investor) {
        // The agreements Bluum wants at creation go in the create call, each
        // with the time the customer clicked.
        const agreements = disclosures
          .filter((d) => d.agreement_key)
          .map((d) => ({ type: d.agreement_key, accepted_at: accepted[d.id] }))
        await api.account.openInvestor({ ...payload, agreements })
        // Any others (the platform's own terms) are recorded one by one.
        const rest = disclosures.filter((d) => !d.agreement_key)
        if (rest.length) {
          await api.account.accept(rest.map((d) => ({ disclosure_id: d.id, version: d.version, accepted_at: accepted[d.id] })))
        }
      } else {
        await api.account.accept(ticked.map((d) => ({ disclosure_id: d.id, version: d.version, accepted_at: accepted[d.id] })))
      }
      await refresh()
      setStep(5)
    } catch (err) {
      setError(err)
    } finally {
      setBusy(false)
    }
  }

  async function submitDocuments(e) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      const form = new FormData()
      for (const [k, v] of Object.entries(idDetails)) form.append(k, v)
      for (const [field, file] of Object.entries(files)) if (file) form.append(field, file)
      await api.account.submitKyc(form)
      await refresh()
    } catch (err) {
      setError(err)
    } finally {
      setBusy(false)
    }
  }

  // Hosted terms (the USD wallet) are accepted on the partner's page, not by a tick box.
  const ticked = (disclosures || []).filter((d) => d.kind !== 'html')
  const hosted = (disclosures || []).filter((d) => d.kind === 'html')
  const allAccepted = ticked.length ? ticked.every((d) => accepted[d.id]) : false
  function openHosted(d) {
    const to = new URL(d.url, window.location.origin)
    to.searchParams.set('redirect_uri', `${window.location.origin}/open-account/bridge-return`)
    window.location.assign(to.toString())
  }
  const inv = account?.investor
  const toggleFunding = (v) =>
    set('funding_source', f.funding_source.includes(v) ? f.funding_source.filter((x) => x !== v) : [...f.funding_source, v])

  return (
    <div style={{ maxWidth: 720, margin: '0 auto' }}>
      <div className="page-head">
        <h1>Open your account</h1>
        <p>We need a few details to open your brokerage account. Bluum Finance checks your identity as part of this.</p>
      </div>

      {step < 4 && draftState === 'ready' && f.first_name && <p className="xs muted">Your progress is saved as you go. The tax number is not saved, so you type it again if you leave.</p>}

      <ol className="steps">
        {STEPS.map((label, i) => (
          <li key={label} className={i < step ? 'done' : ''} aria-current={i === step ? 'step' : undefined}>
            {i < step ? '✓ ' : ''}
            {label}
          </li>
        ))}
      </ol>

      {step === 0 && (
        <Card title="About you">
          <form onSubmit={next} noValidate>
            <p className="small muted" style={{ marginBottom: 14 }}>
              Please write your name in English letters, exactly as it appears on your ID.
            </p>
            <div className="grid g2">
              <Field label="First name"><input {...bind('first_name')} required autoComplete="given-name" /><FieldError>{why('first_name')}</FieldError></Field>
              <Field label="Last name"><input {...bind('last_name')} required autoComplete="family-name" /><FieldError>{why('last_name')}</FieldError></Field>
            </div>
            <Field label="Middle name (optional)"><input {...bind('middle_name')} autoComplete="additional-name" /><FieldError>{why('middle_name')}</FieldError></Field>
            <div className="grid g2">
              <Field label="Date of birth"><input type="date" {...bind('date_of_birth')} required /><FieldError>{why('date_of_birth')}</FieldError></Field>
              <Field label="Phone number" hint="With the country code, for example +2348012345678.">
                <input type="tel" {...bind('phone')} required placeholder="+234" autoComplete="tel" pattern="\+[1-9][0-9]{6,14}" />
              <FieldError>{why('phone')}</FieldError></Field>
            </div>
            <div className="grid g3">
              <Field label="Country of citizenship">
                <select value={f.country_of_citizenship} onChange={(e) => set('country_of_citizenship', e.target.value)}>{COUNTRIES.map(([c, n]) => <option key={c} value={c}>{n}</option>)}</select>
              </Field>
              <Field label="Country of birth">
                <select value={f.country_of_birth} onChange={(e) => set('country_of_birth', e.target.value)}>{COUNTRIES.map(([c, n]) => <option key={c} value={c}>{n}</option>)}</select>
              </Field>
              <Field label="Country where you pay tax" hint="This decides which agreements you sign.">
                <select value={f.country_of_tax_residence} onChange={(e) => { set('country_of_tax_residence', e.target.value); set('address_country', e.target.value) }}>{COUNTRIES.map(([c, n]) => <option key={c} value={c}>{n}</option>)}</select>
              </Field>
            </div>
            <button className="btn btn-primary">Continue</button>
          </form>
        </Card>
      )}

      {step === 1 && (
        <Card title="Where you live">
          <form onSubmit={next} noValidate>
            <p className="small muted" style={{ marginBottom: 14 }}>A street address, not a PO box. English letters and numbers only.</p>
            <Field label="Street address"><input {...bind('street')} required autoComplete="address-line1" /><FieldError>{why('street')}</FieldError></Field>
            <Field label="Flat or unit (optional)"><input {...bind('unit')} autoComplete="address-line2" /><FieldError>{why('unit')}</FieldError></Field>
            <div className="grid g2">
              <Field label="City"><input {...bind('city')} required autoComplete="address-level2" /><FieldError>{why('city')}</FieldError></Field>
              <Field label={usAddress ? 'State (two letters, like NY)' : 'State or region (optional)'}><input {...bind('state')} required={usAddress} autoComplete="address-level1" /><FieldError>{why('state')}</FieldError></Field>
            </div>
            <div className="grid g2">
              <Field label={usAddress ? 'ZIP code' : 'Postal code (optional)'}><input {...bind('postal_code')} required={usAddress} autoComplete="postal-code" /><FieldError>{why('postal_code')}</FieldError></Field>
              <Field label="Country">
                <select value={f.address_country} onChange={(e) => set('address_country', e.target.value)}>{COUNTRIES.map(([c, n]) => <option key={c} value={c}>{n}</option>)}</select>
              </Field>
            </div>
            <div className="wrap">
              <button type="button" className="btn btn-outline" onClick={() => setStep(0)}>Back</button>
              <button className="btn btn-primary">Continue</button>
            </div>
          </form>
        </Card>
      )}

      {step === 2 && (
        <Card title="Your finances">
          <form onSubmit={next} noValidate>
            <div className="grid g2">
              <Field label="Tax number type">
                <select value={f.tax_id_type} onChange={(e) => set('tax_id_type', e.target.value)}>{TAX_ID_TYPES.map(([c, n]) => <option key={c} value={c}>{n}</option>)}</select>
              </Field>
              <Field label="Tax number">
                <input {...bind('tax_id')} type={showTax ? 'text' : 'password'} required autoComplete="new-password" spellCheck={false} />
                <button type="button" className="linkbtn xs" onClick={(e) => { e.preventDefault(); setShowTax((v) => !v) }}>{showTax ? 'Hide' : 'Show'} tax number</button>
                <FieldError>{why('tax_id')}</FieldError>
              </Field>
            </div>
            <Field label="Where does the money you invest come from?" hint="Choose all that apply.">
              <div className="wrap">
                {FUNDING.map(([v, n]) => (
                  <label className="check" key={v}><input type="checkbox" checked={f.funding_source.includes(v)} onChange={() => toggleFunding(v)} /> <span>{n}</span></label>
                ))}
              </div>
              <FieldError>{why('funding_source')}</FieldError>
            </Field>
            <div className="grid g2">
              <Field label="Yearly income" hint="In US dollars.">
                <select {...bind('annual_income')} required>
                  <option value="">Choose a range</option>
                  {RANGES.map(([min, max, n]) => <option key={n} value={`${min}-${max}`}>{n}</option>)}
                </select>
              <FieldError>{why('annual_income')}</FieldError></Field>
              <Field label="Cash and investments you could sell quickly" hint="In US dollars.">
                <select {...bind('liquid_net_worth')} required>
                  <option value="">Choose a range</option>
                  {RANGES.map(([min, max, n]) => <option key={n} value={`${min}-${max}`}>{n}</option>)}
                </select>
              <FieldError>{why('liquid_net_worth')}</FieldError></Field>
            </div>
            <Field label="Employment">
              <select value={f.employment_status} onChange={(e) => set('employment_status', e.target.value)}>{EMPLOYMENT.map(([c, n]) => <option key={c} value={c}>{n}</option>)}</select>
            </Field>
            {['employed', 'self_employed'].includes(f.employment_status) && (
              <div className="grid g2">
                <Field label="Employer (optional)"><input value={f.employer_name} onChange={(e) => set('employer_name', e.target.value)} /></Field>
                <Field label="Your role (optional)"><input value={f.employment_position} onChange={(e) => set('employment_position', e.target.value)} /></Field>
              </div>
            )}
            <ErrorNote error={error} />
            <div className="wrap">
              <button type="button" className="btn btn-outline" onClick={() => setStep(1)}>Back</button>
              <button className="btn btn-primary">Continue</button>
            </div>
          </form>
        </Card>
      )}

      {step === 3 && (
        <Card title="A few questions we have to ask">
          <form onSubmit={next} noValidate>
            <YesNo label="Are you a director, officer or major shareholder of a company whose shares are publicly traded?" value={f.is_control_person} onChange={(v) => set('is_control_person', v)} problem={why('is_control_person')} />
            <YesNo label="Are you connected to a stock exchange or FINRA, the US brokerage regulator?" value={f.is_affiliated_exchange_or_finra} onChange={(v) => set('is_affiliated_exchange_or_finra', v)} problem={why('is_affiliated_exchange_or_finra')} />
            <YesNo label="Do you hold, or have you held, a senior public position?" value={f.is_politically_exposed} onChange={(v) => set('is_politically_exposed', v)} problem={why('is_politically_exposed')} />
            <YesNo label="Is someone in your immediate family in such a position?" value={f.immediate_family_exposed} onChange={(v) => set('immediate_family_exposed', v)} problem={why('immediate_family_exposed')} />
            {needsCompany && (
              <div className="stack" style={{ marginBottom: 14 }}>
                <Notice kind="info" title="Tell us about the company">We need its details for our records.</Notice>
                <Field label="Company name"><input {...bind('company_name')} required /><FieldError>{why('company_name')}</FieldError></Field>
                <Field label="Company address"><input {...bind('company_address')} required /><FieldError>{why('company_address')}</FieldError></Field>
                <div className="grid g2">
                  <Field label="Compliance email"><input type="email" {...bind('company_email')} required /><FieldError>{why('company_email')}</FieldError></Field>
                  <Field label={f.is_control_person ? 'Share ticker' : 'Share ticker (if any)'}><input {...bind('company_ticker')} required={f.is_control_person === true} /><FieldError>{why('company_ticker')}</FieldError></Field>
                </div>
              </div>
            )}
            <div className="wrap">
              <button type="button" className="btn btn-outline" onClick={() => setStep(2)}>Back</button>
              <button className="btn btn-primary">Continue</button>
            </div>
          </form>
        </Card>
      )}

      {step === 4 && (
        <Card title="Agreements">
          {!disclosures ? (
            <Loading rows={5} />
          ) : disclosures.length === 0 ? (
            <div className="stack">
              <Notice kind="good" title="Nothing left to sign">Your agreements are already in place.</Notice>
              <button className="btn btn-primary" onClick={() => setStep(5)}>Continue</button>
            </div>
          ) : (
            <form onSubmit={submitAgreements}>
              <p className="small muted" style={{ marginBottom: 16 }}>
                These are shown exactly as Bluum Finance provides them. Please read each one. We record the time you
                agree to each.
              </p>
              <DisclosureList disclosures={disclosures} accepted={accepted} onToggle={toggle} onOpenHosted={openHosted} />
              <ErrorNote error={error} />
              <div className="wrap" style={{ marginTop: 16 }}>
                {!user?.has_investor && <button type="button" className="btn btn-outline" onClick={() => setStep(3)}>Back</button>}
                {(ticked.length > 0 || hosted.length === 0) && <button className="btn btn-primary" disabled={busy || !allAccepted}>
                  {busy ? 'Opening your account…' : user?.has_investor ? 'I agree, continue' : 'I agree, open my account'}
                </button>}
              </div>
            </form>
          )}
        </Card>
      )}

      {step === 5 && (
        <IdentityStep
          stage={stage}
          inv={inv}
          refresh={refresh}
          navigate={navigate}
          busy={busy}
          error={error}
          files={files}
          setFiles={setFiles}
          idDetails={idDetails}
          setIdDetails={setIdDetails}
          submitDocuments={submitDocuments}
        />
      )}
    </div>
  )
}

// Everything wrong with one step, by field name.
function stepProblems(step, f) {
  const usAddress = f.country_of_tax_residence === 'US' || f.address_country === 'US'
  const needsCompany = f.is_control_person === true || f.is_affiliated_exchange_or_finra === true
  const all = [
    () => ({
      first_name: nameProblem(f.first_name),
      middle_name: nameProblem(f.middle_name, { optional: true }),
      last_name: nameProblem(f.last_name),
      date_of_birth: dateOfBirthProblem(f.date_of_birth),
      phone: phoneProblem(f.phone),
    }),
    () => ({
      street: streetProblem(f.street),
      unit: unitProblem(f.unit),
      city: cityProblem(f.city),
      state: stateProblem(f.state, usAddress),
      postal_code: postalProblem(f.postal_code, usAddress),
    }),
    () => ({
      tax_id: taxIdProblem(f.tax_id, f.tax_id_type),
      funding_source: f.funding_source.length ? null : 'Choose at least one.',
      annual_income: f.annual_income ? null : 'Choose a range.',
      liquid_net_worth: f.liquid_net_worth ? null : 'Choose a range.',
    }),
    () => {
      const unanswered = (v) => (typeof v === 'boolean' ? null : 'Choose Yes or No.')
      return {
        is_control_person: unanswered(f.is_control_person),
        is_affiliated_exchange_or_finra: unanswered(f.is_affiliated_exchange_or_finra),
        is_politically_exposed: unanswered(f.is_politically_exposed),
        immediate_family_exposed: unanswered(f.immediate_family_exposed),
        company_name: needsCompany ? textProblem(f.company_name) : null,
        company_address: needsCompany ? textProblem(f.company_address, 200) : null,
        company_email: needsCompany ? emailProblem(f.company_email) : null,
        company_ticker: f.is_control_person === true ? textProblem(f.company_ticker, 12) : null,
      }
    },
  ]
  return Object.fromEntries(Object.entries(all[step]?.() || {}).filter(([, v]) => v))
}

// One screen per account state. Bluum tells us the state; we say what it
// means and what the customer can do.
function IdentityStep({ stage, inv, refresh, navigate, busy, error, files, setFiles, idDetails, setIdDetails, submitDocuments }) {
  const { isSampleData } = useSession()
  const [approving, setApproving] = useState(false)
  const [approveError, setApproveError] = useState(null)
  async function approveSample() {
    setApproving(true)
    setApproveError(null)
    try {
      await api.dev.approveMe()
      await refresh()
    } catch (e) {
      setApproveError(e)
    } finally {
      setApproving(false)
    }
  }
  const partner = inv?.partner_managed_kyc
  const wantsDocuments = partner && (stage === 'onboarding' || stage === 'awaiting_documents')

  if (wantsDocuments) {
    return (
      <Card title="Prove your identity">
        <form onSubmit={submitDocuments}>
          <div style={{ marginBottom: 20 }}>
            <Notice kind="info" title="What happens to your documents">
              Each file is passed straight to Bluum Finance for checking and is not kept by Dividendii. Only a record that
              it was sent, its name and its size, is stored.
            </Notice>
          </div>
          <div className="grid g3">
            <Field label="ID type">
              <select value={idDetails.government_id_type} onChange={(e) => setIdDetails({ ...idDetails, government_id_type: e.target.value })}>
                <option value="passport">Passport</option>
                <option value="drivers_license">Driver's licence</option>
                <option value="national_id">National ID card</option>
              </select>
            </Field>
            <Field label="ID number"><input value={idDetails.government_id_number} onChange={(e) => setIdDetails({ ...idDetails, government_id_number: e.target.value })} required /></Field>
            <Field label="Issued by">
              <select value={idDetails.government_id_issuing_country} onChange={(e) => setIdDetails({ ...idDetails, government_id_issuing_country: e.target.value })}>
                {COUNTRIES.map(([c, n]) => <option key={c} value={c}>{n}</option>)}
              </select>
            </Field>
          </div>
          <Field label="Front of your ID" hint="JPG, PNG or PDF."><input type="file" accept="image/jpeg,image/png,image/heic,application/pdf" onChange={(e) => setFiles({ ...files, identity_document_front: e.target.files[0] })} required /></Field>
          <Field label="Back of your ID (if it has one)"><input type="file" accept="image/jpeg,image/png,image/heic,application/pdf" onChange={(e) => setFiles({ ...files, identity_document_back: e.target.files[0] })} /></Field>
          <Field label="Proof of address (optional)" hint="A utility bill or bank statement from the last three months."><input type="file" accept="image/jpeg,image/png,image/heic,application/pdf" onChange={(e) => setFiles({ ...files, proof_of_address: e.target.files[0] })} /></Field>
          <ErrorNote error={error} />
          <button className="btn btn-primary" disabled={busy || !files.identity_document_front}>{busy ? 'Sending…' : 'Send for checking'}</button>
        </form>
      </Card>
    )
  }

  return (
    <Card title="Where your account stands">
      <div className="stack">
        <div className="row"><span>Account status</span><StatusPill status={stage} /></div>

        {stage === 'active' && (
          <Notice kind="good" title="Your account is open">You can add money and start investing.</Notice>
        )}

        {isSampleData && ['onboarding', 'under_review', 'awaiting_documents'].includes(stage) && (
          <Notice kind="warn" title="Sample account: no real identity check">
            This is sample mode. Nobody checks your identity here.
            <div style={{ marginTop: 10 }}>
              <button type="button" className="btn btn-primary btn-sm" disabled={approving} onClick={approveSample}>
                {approving ? 'Approving…' : 'Approve sample account'}
              </button>
            </div>
            <ErrorNote error={approveError} />
          </Notice>
        )}

        {!isSampleData && stage === 'onboarding' && (
          <Notice kind="info" title="One more step: check your identity">
            Bluum Finance will ask you to confirm who you are. It takes a few minutes and you will need your ID.
            {inv?.verification_url ? (
              <div style={{ marginTop: 10 }}>
                <a className="btn btn-primary btn-sm" href={inv.verification_url} target="_blank" rel="noreferrer">Check my identity</a>
              </div>
            ) : (
              <div style={{ marginTop: 10 }}>The link is being prepared. Please check again in a moment.</div>
            )}
          </Notice>
        )}

        {!isSampleData && stage === 'under_review' && (
          <Notice kind="warn" title="Your details are being checked">
            This usually takes a short while. You can look around in the meantime, but you cannot trade yet.
          </Notice>
        )}

        {!isSampleData && stage === 'awaiting_documents' && (
          <Notice kind="warn" title="Something else is needed">
            Bluum has asked for another document.
            {inv?.verification_url && (
              <div style={{ marginTop: 10 }}>
                <a className="btn btn-primary btn-sm" href={inv.verification_url} target="_blank" rel="noreferrer">Send it now</a>
              </div>
            )}
          </Notice>
        )}

        {stage === 'declined' && (
          <Notice kind="bad" title="We could not open this account">
            The identity check was not approved. Please contact support so we can look into it with you.
          </Notice>
        )}
        {stage === 'suspended' && (
          <Notice kind="bad" title="This account is on hold">
            You cannot trade or move money while it is on hold. Please contact support.
          </Notice>
        )}
        {stage === 'closed' && (
          <Notice kind="bad" title="This account is closed">Please contact support if you need anything.</Notice>
        )}
        {stage === 'setup_failed' && (
          <Notice kind="bad" title="We could not finish setting up your account">
            Nothing has been charged. Please contact support and we will help you finish.
          </Notice>
        )}

        <div className="wrap">
          <button className="btn btn-primary" onClick={() => navigate('/')}>Go to my account</button>
          <button className="btn btn-outline" onClick={refresh}>Check again</button>
        </div>
      </div>
    </Card>
  )
}

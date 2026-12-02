// Opening the account. Bluum needs a full regulated profile before it will
// create an investor, so this collects it in short steps, shows each
// agreement exactly as Bluum words it, records the real time and device of
// each click, and then hands the customer to the identity check.

import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { api } from '../api.js'
import { useSession } from '../session.jsx'
import { Card, Field, ErrorNote, Notice, DisclosureList, StatusPill, Loading } from '../components/ui.jsx'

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

const STEPS = ['About you', 'Address', 'Your finances', 'Affiliations', 'Agreements', 'Identity']

const rangeValue = (r) => (r ? `${r.min}-${r.max}` : '')
const rangeFrom = (v) => {
  const [min, max] = v.split('-')
  return min === undefined || max === undefined ? undefined : { min, max }
}

function YesNo({ label, value, onChange, hint }) {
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
    </fieldset>
  )
}

export default function Onboarding() {
  const { user, account, refresh, stage } = useSession()
  const navigate = useNavigate()

  const [step, setStep] = useState(0)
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

  const [disclosures, setDisclosures] = useState(null)
  const [accepted, setAccepted] = useState({}) // disclosure id -> ISO time of the click
  const [files, setFiles] = useState({})
  const [idDetails, setIdDetails] = useState({ government_id_number: '', government_id_type: 'passport', government_id_issuing_country: 'NG' })

  const isUs = f.country_of_tax_residence === 'US'
  const route = isUs ? 'us' : 'international'
  const needsCompany = f.is_control_person === true || f.is_affiliated_exchange_or_finra === true

  // Pick up where the customer left off rather than starting again.
  useEffect(() => {
    if (!user?.has_investor) return
    if (account?.outstanding_disclosures?.length) return setStep(4)
    return setStep(5)
  }, [user?.has_investor, account?.outstanding_disclosures?.length])

  // The agreements, as Bluum words them, for this customer's route.
  useEffect(() => {
    if (step !== 4) return
    setDisclosures(null)
    const load = user?.has_investor ? api.account.outstanding(undefined, route) : api.account.disclosures({ route })
    load
      .then((r) => {
        const shown = r.data.filter((d) => d.requires_acknowledgement && ACCOUNT_OPENING_STEPS.includes(d.step))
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
    setStep((s) => s + 1)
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
        await api.account.accept(disclosures.map((d) => ({ disclosure_id: d.id, version: d.version, accepted_at: accepted[d.id] })))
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

  const allAccepted = disclosures?.length ? disclosures.every((d) => accepted[d.id]) : false
  const inv = account?.investor
  const toggleFunding = (v) =>
    set('funding_source', f.funding_source.includes(v) ? f.funding_source.filter((x) => x !== v) : [...f.funding_source, v])

  return (
    <div style={{ maxWidth: 720, margin: '0 auto' }}>
      <div className="page-head">
        <h1>Open your account</h1>
        <p>We need a few details to open your brokerage account. Bluum Finance checks your identity as part of this.</p>
      </div>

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
          <form onSubmit={next}>
            <p className="small muted" style={{ marginBottom: 14 }}>
              Please write your name in English letters, exactly as it appears on your ID.
            </p>
            <div className="grid g2">
              <Field label="First name"><input value={f.first_name} onChange={(e) => set('first_name', e.target.value)} required autoComplete="given-name" /></Field>
              <Field label="Last name"><input value={f.last_name} onChange={(e) => set('last_name', e.target.value)} required autoComplete="family-name" /></Field>
            </div>
            <Field label="Middle name (optional)"><input value={f.middle_name} onChange={(e) => set('middle_name', e.target.value)} autoComplete="additional-name" /></Field>
            <div className="grid g2">
              <Field label="Date of birth"><input type="date" value={f.date_of_birth} onChange={(e) => set('date_of_birth', e.target.value)} required /></Field>
              <Field label="Phone number" hint="With the country code, for example +2348012345678.">
                <input type="tel" value={f.phone} onChange={(e) => set('phone', e.target.value)} required placeholder="+234" autoComplete="tel" pattern="\+[1-9][0-9]{6,14}" />
              </Field>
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
          <form onSubmit={next}>
            <p className="small muted" style={{ marginBottom: 14 }}>A street address, not a PO box. English letters and numbers only.</p>
            <Field label="Street address"><input value={f.street} onChange={(e) => set('street', e.target.value)} required autoComplete="address-line1" /></Field>
            <Field label="Flat or unit (optional)"><input value={f.unit} onChange={(e) => set('unit', e.target.value)} autoComplete="address-line2" /></Field>
            <div className="grid g2">
              <Field label="City"><input value={f.city} onChange={(e) => set('city', e.target.value)} required autoComplete="address-level2" /></Field>
              <Field label={isUs ? 'State' : 'State or region (optional)'}><input value={f.state} onChange={(e) => set('state', e.target.value)} required={isUs} autoComplete="address-level1" /></Field>
            </div>
            <div className="grid g2">
              <Field label={isUs ? 'ZIP code' : 'Postal code (optional)'}><input value={f.postal_code} onChange={(e) => set('postal_code', e.target.value)} required={isUs} autoComplete="postal-code" /></Field>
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
          <form onSubmit={(e) => { if (!f.funding_source.length) { e.preventDefault(); setError({ message: 'Choose at least one source for your investing money.' }); return } next(e) }}>
            <div className="grid g2">
              <Field label="Tax number type">
                <select value={f.tax_id_type} onChange={(e) => set('tax_id_type', e.target.value)}>{TAX_ID_TYPES.map(([c, n]) => <option key={c} value={c}>{n}</option>)}</select>
              </Field>
              <Field label="Tax number"><input value={f.tax_id} onChange={(e) => set('tax_id', e.target.value)} required autoComplete="off" /></Field>
            </div>
            <Field label="Where does the money you invest come from?" hint="Choose all that apply.">
              <div className="wrap">
                {FUNDING.map(([v, n]) => (
                  <label className="check" key={v}><input type="checkbox" checked={f.funding_source.includes(v)} onChange={() => toggleFunding(v)} /> <span>{n}</span></label>
                ))}
              </div>
            </Field>
            <div className="grid g2">
              <Field label="Yearly income" hint="In US dollars.">
                <select value={f.annual_income} onChange={(e) => set('annual_income', e.target.value)} required>
                  <option value="">Choose a range</option>
                  {RANGES.map(([min, max, n]) => <option key={n} value={`${min}-${max}`}>{n}</option>)}
                </select>
              </Field>
              <Field label="Cash and investments you could sell quickly" hint="In US dollars.">
                <select value={f.liquid_net_worth} onChange={(e) => set('liquid_net_worth', e.target.value)} required>
                  <option value="">Choose a range</option>
                  {RANGES.map(([min, max, n]) => <option key={n} value={`${min}-${max}`}>{n}</option>)}
                </select>
              </Field>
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
          <form onSubmit={next}>
            <YesNo label="Are you a director, officer or major shareholder of a company whose shares are publicly traded?" value={f.is_control_person} onChange={(v) => set('is_control_person', v)} />
            <YesNo label="Are you connected to a stock exchange or FINRA, the US brokerage regulator?" value={f.is_affiliated_exchange_or_finra} onChange={(v) => set('is_affiliated_exchange_or_finra', v)} />
            <YesNo label="Do you hold, or have you held, a senior public position?" value={f.is_politically_exposed} onChange={(v) => set('is_politically_exposed', v)} />
            <YesNo label="Is someone in your immediate family in such a position?" value={f.immediate_family_exposed} onChange={(v) => set('immediate_family_exposed', v)} />
            {needsCompany && (
              <div className="stack" style={{ marginBottom: 14 }}>
                <Notice kind="info" title="Tell us about the company">We need its details for our records.</Notice>
                <Field label="Company name"><input value={f.company_name} onChange={(e) => set('company_name', e.target.value)} required /></Field>
                <Field label="Company address"><input value={f.company_address} onChange={(e) => set('company_address', e.target.value)} required /></Field>
                <div className="grid g2">
                  <Field label="Compliance email"><input type="email" value={f.company_email} onChange={(e) => set('company_email', e.target.value)} required /></Field>
                  <Field label={f.is_control_person ? 'Share ticker' : 'Share ticker (if any)'}><input value={f.company_ticker} onChange={(e) => set('company_ticker', e.target.value)} required={f.is_control_person === true} /></Field>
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
              <DisclosureList disclosures={disclosures} accepted={accepted} onToggle={toggle} />
              <ErrorNote error={error} />
              <div className="wrap" style={{ marginTop: 16 }}>
                {!user?.has_investor && <button type="button" className="btn btn-outline" onClick={() => setStep(3)}>Back</button>}
                <button className="btn btn-primary" disabled={busy || !allAccepted}>
                  {busy ? 'Opening your account…' : user?.has_investor ? 'I agree, continue' : 'I agree, open my account'}
                </button>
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

// One screen per account state. Bluum tells us the state; we say what it
// means and what the customer can do.
function IdentityStep({ stage, inv, refresh, navigate, busy, error, files, setFiles, idDetails, setIdDetails, submitDocuments }) {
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

        {stage === 'onboarding' && (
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

        {stage === 'under_review' && (
          <Notice kind="warn" title="Your details are being checked">
            This usually takes a short while. You can look around in the meantime, but you cannot trade yet.
          </Notice>
        )}

        {stage === 'awaiting_documents' && (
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

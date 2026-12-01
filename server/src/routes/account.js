// Opening an account: the Bluum investor, partner-managed KYC and the
// disclosures.
//
// On documents, the default is forward-only: the file is held in memory just
// long enough to pass it to Bluum, then dropped. Only a record that it
// happened is kept. Switching KYC_STORAGE=store writes the file to disk and
// should not be used until there is encrypted storage and someone named as
// responsible for the data.

import { Router } from 'express'
import multer from 'multer'
import { createHash } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import { join, extname } from 'node:path'
import { investors, kyc, compliance, disclosures } from '../bluum/api.js'
import { users, kycDocuments, notices } from '../db/index.js'
import { config, activeMarkets } from '../config.js'
import { route, badRequest, conflict } from '../errors.js'
import { requireUser, requireInvestor, ok, logAction } from '../middleware.js'
import { publicUser } from './auth.js'

const router = Router()

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: config.kyc.maxFileBytes, files: 4 },
})

const ALLOWED_MIME = ['image/jpeg', 'image/png', 'image/heic', 'application/pdf']

// ---------------------------------------------------------------------------
// Open the Bluum investor
// ---------------------------------------------------------------------------
const E164 = /^\+[1-9]\d{6,14}$/
const ASCII = /^[\x20-\x7E]+$/
const TAX_ID_TYPES = ['SSN', 'ITIN', 'EIN', 'SIN', 'NINO', 'TFN', 'VAT', 'TIN', 'UTR', 'PAN', 'NIN', 'KRA_PIN', 'OTHER']
const EMPLOYMENT = ['employed', 'self_employed', 'unemployed', 'retired', 'student']
const FUNDING_SOURCES = ['employment_income', 'investments', 'inheritance', 'business_income', 'savings', 'family']

const clientIp = (req) =>
  (req.headers['x-forwarded-for'] || '').toString().split(',')[0].trim() || req.socket.remoteAddress || null

const need = (cond, message) => {
  if (!cond) throw badRequest(message)
}

// Turns what the onboarding screens send into Bluum's create-investor body,
// refusing the combinations Bluum would refuse, in plain words.
export function buildInvestorPayload(body, { email, userId, ip }) {
  const b = body || {}
  need(b.first_name && b.last_name, 'Please give your first and last name.')
  need(ASCII.test(b.first_name) && ASCII.test(b.last_name) && (!b.middle_name || ASCII.test(b.middle_name)),
    'Names must use English (Latin) letters only, as they appear on your ID.')
  need(b.date_of_birth, 'Please give your date of birth.')
  need(E164.test(String(b.phone || '')), 'Enter your phone number with the country code, for example +2348012345678.')
  need(b.country_of_tax_residence, 'Choose your country of tax residence.')
  need(b.country_of_citizenship, 'Choose your country of citizenship.')
  need(b.country_of_birth, 'Choose your country of birth.')
  need(b.tax_id, 'Enter your tax identification number.')
  need(TAX_ID_TYPES.includes(b.tax_id_type), 'Choose the type of tax number.')
  need(EMPLOYMENT.includes(b.employment_status), 'Choose your employment status.')
  need(Array.isArray(b.funding_source) && b.funding_source.length, 'Choose where your investing money comes from.')
  for (const f of ['annual_income', 'liquid_net_worth']) {
    const r = b[f]
    need(r && r.min !== undefined && r.max !== undefined, 'Choose a range for your income and your liquid net worth.')
  }
  const a = b.address || {}
  const street = Array.isArray(a.street) ? a.street.filter(Boolean) : [a.street].filter(Boolean)
  need(street.length && a.city && a.country, 'Please complete your address.')
  need([...street, a.city, a.unit].filter(Boolean).every((x) => ASCII.test(x)), 'Your address must use English (Latin) letters and numbers only.')
  const isUs = b.country_of_tax_residence === 'US'
  if (isUs) need(a.state && a.postal_code, 'US tax residents must give a state and ZIP code.')
  for (const f of ['is_control_person', 'is_affiliated_exchange_or_finra', 'is_politically_exposed', 'immediate_family_exposed']) {
    need(typeof b[f] === 'boolean', 'Please answer each of the four questions about your affiliations.')
  }
  if (b.is_control_person || b.is_affiliated_exchange_or_finra) {
    const c = b.affiliated_company || {}
    need(c.name && c.address && c.compliance_email, 'Tell us the company: its name, address and compliance email.')
  }

  // The agreements: the click time came from the customer's screen, the
  // address from this request. Neither is invented here.
  const acceptedAt = Object.fromEntries((b.agreements || []).map((x) => [x.type, x.accepted_at]))
  const required = ['investor_agreement', 'margin_disclosure_acknowledged', ...(isUs ? [] : ['w8ben_certification'])]
  for (const t of required) need(acceptedAt[t], 'Please read and accept each agreement to continue.')
  const signed_agreements = required.map((type) => ({ type, signed_at: acceptedAt[type], ip_address: ip }))

  return {
    account_type: 'individual',
    management_type: 'self_directed',
    first_name: b.first_name,
    middle_name: b.middle_name || undefined,
    last_name: b.last_name,
    date_of_birth: b.date_of_birth,
    email,
    phone: b.phone,
    tax_id: b.tax_id,
    tax_id_type: b.tax_id_type,
    tax_id_country: b.tax_id_country || b.country_of_tax_residence,
    country_of_tax_residence: b.country_of_tax_residence,
    country_of_citizenship: b.country_of_citizenship,
    country_of_birth: b.country_of_birth,
    funding_source: b.funding_source,
    annual_income: { min: String(b.annual_income.min), max: String(b.annual_income.max) },
    liquid_net_worth: { min: String(b.liquid_net_worth.min), max: String(b.liquid_net_worth.max) },
    employment_status: b.employment_status,
    employer_name: b.employer_name || undefined,
    employer_address: b.employer_address || undefined,
    employment_position: b.employment_position || undefined,
    address: {
      street,
      unit: a.unit || undefined,
      city: a.city,
      state: a.state || undefined,
      postal_code: a.postal_code || undefined,
      country: a.country,
    },
    is_control_person: b.is_control_person,
    is_affiliated_exchange_or_finra: b.is_affiliated_exchange_or_finra,
    is_politically_exposed: b.is_politically_exposed,
    immediate_family_exposed: b.immediate_family_exposed,
    affiliated_company: b.is_control_person || b.is_affiliated_exchange_or_finra ? b.affiliated_company : undefined,
    signed_agreements,
    // Our own reference, so a Bluum record can be traced back to a user.
    metadata: { dividendii_user_id: userId },
  }
}

router.post(
  '/investor',
  requireUser,
  route(async (req, res) => {
    if (req.user.investor_id) throw conflict('This account has already been opened.')

    const payload = buildInvestorPayload(req.body, { email: req.user.email, userId: req.user.id, ip: clientIp(req) })
    const investor = await investors.create(payload)

    const updated = await users.update(req.user.id, {
      investor_id: investor.id,
      investor_status: investor.status,
      name: req.user.name || `${payload.first_name} ${payload.last_name}`,
      phone: payload.phone,
      country: String(payload.address.country).toLowerCase(),
    })
    logAction(req, 'investor.created', investor.id)
    ok(res, { user: publicUser(updated), investor: shapeInvestor(investor) })
  }),
)

// What the screens need from an investor, without the raw compliance record.
export function shapeInvestor(investor) {
  const identity = (investor.compliance_checks || []).find((c) => c.check_type === 'identity_verification')
  const screening = (investor.compliance_checks || []).find((c) => c.check_type === 'screening')
  return {
    id: investor.id,
    status: investor.status,
    first_name: investor.first_name,
    partner_managed_kyc: Boolean(investor.partner_managed_kyc),
    cip_submitted: Boolean(investor.cip_submitted),
    verification_url: identity?.status === 'pending' || identity?.status === 'in_progress' ? identity.verification_url || null : null,
    checks: {
      identity: identity?.status || null,
      screening: screening?.status || null,
    },
  }
}

// Current state of the account, with what is still outstanding.
router.get(
  '/status',
  requireUser,
  route(async (req, res) => {
    if (!req.user.investor_id) {
      return ok(res, { stage: 'not_started', user: publicUser(req.user), markets: activeMarkets() })
    }
    const investor = await investors.get(req.user.investor_id)
    if (investor.status !== req.user.investor_status) {
      await users.update(req.user.id, { investor_status: investor.status })
    }
    const [outstanding, docs] = await Promise.all([
      disclosures.outstanding(req.user.investor_id).catch(() => ({ data: [] })),
      kycDocuments.listForUser(req.user.id),
    ])
    ok(res, {
      stage: investor.status,
      investor: shapeInvestor(investor),
      outstanding_disclosures: outstanding.data || [],
      documents_submitted: docs.length,
      markets: activeMarkets(),
    })
  }),
)

// What has happened to this customer's account, newest first.
router.get(
  '/notices',
  requireUser,
  route(async (req, res) => {
    const rows = await notices.list(req.user.id)
    ok(res, rows, { unread: rows.filter((n) => !n.read).length })
  }),
)
router.post(
  '/notices/read',
  requireUser,
  route(async (req, res) => {
    await notices.markAllRead(req.user.id)
    ok(res, { unread: 0 })
  }),
)

// ---------------------------------------------------------------------------
// Disclosures. The text is shown exactly as Bluum sends it.
// ---------------------------------------------------------------------------
router.get(
  '/disclosures',
  route(async (req, res) => {
    // Public, so the agreements can be read before signing up.
    const q = {}
    for (const k of ['source', 'route', 'step']) if (req.query?.[k]) q[k] = String(req.query[k])
    if (req.query?.requires_acknowledgement === 'true') q.requires_acknowledgement = 'true'
    const result = await disclosures.list(Object.keys(q).length ? q : undefined)
    ok(res, result.data || [], { revision: result.revision })
  }),
)

router.get(
  '/disclosures/outstanding',
  requireInvestor,
  route(async (req, res) => {
    const result = await disclosures.outstanding(req.user.investor_id, req.query?.step, req.query?.route)
    ok(res, result.data || [])
  }),
)

// One POST to Bluum per disclosure, each with the real click time and the
// customer's address.
router.post(
  '/disclosures/accept',
  requireInvestor,
  route(async (req, res) => {
    const items = Array.isArray(req.body?.acceptances) ? req.body.acceptances : []
    if (!items.length) throw badRequest('Nothing to accept.')
    const ip = clientIp(req)
    const saved = []
    for (const a of items) {
      if (!a.disclosure_id) throw badRequest('Each acceptance needs a disclosure.')
      saved.push(
        await disclosures.accept(req.user.investor_id, {
          disclosure_id: a.disclosure_id,
          version: a.version,
          signed_at: a.accepted_at || new Date().toISOString(),
          ip_address: ip,
          user_agent: req.headers['user-agent'] || undefined,
          signed_agreement_id: a.signed_agreement_id,
        }),
      )
    }
    logAction(req, 'disclosures.accepted', items.map((a) => a.disclosure_id).join(','))
    ok(res, saved)
  }),
)

// ---------------------------------------------------------------------------
// Partner-managed KYC
// ---------------------------------------------------------------------------
router.get(
  '/kyc/requirements',
  requireInvestor,
  route(async (req, res) => {
    const result = await kyc.documentRequirements(req.user.investor_id)
    ok(res, result.data || result)
  }),
)

router.post(
  '/kyc/submit',
  requireInvestor,
  upload.fields([
    { name: 'identity_document_front', maxCount: 1 },
    { name: 'identity_document_back', maxCount: 1 },
    { name: 'proof_of_address', maxCount: 1 },
  ]),
  route(async (req, res) => {
    const investorNow = await investors.get(req.user.investor_id)
    if (!investorNow.partner_managed_kyc) {
      throw conflict('Your identity is checked through a secure link, so no documents are needed here.')
    }
    for (const f of ['government_id_number', 'government_id_type', 'government_id_issuing_country']) {
      if (!req.body?.[f]) throw badRequest('Please fill in your ID number, ID type and the country that issued it.')
    }
    const files = Object.values(req.files || {}).flat()
    if (!req.files?.identity_document_front) throw badRequest('Please attach the front of your ID.')
    for (const f of files) {
      if (!ALLOWED_MIME.includes(f.mimetype)) {
        throw badRequest(`${f.originalname} is a ${f.mimetype} file. Please send a JPG, PNG or PDF.`)
      }
    }

    const form = new FormData()
    for (const [field, value] of Object.entries(req.body || {})) {
      if (value !== undefined && value !== null) form.append(field, String(value))
    }
    for (const f of files) {
      form.append(f.fieldname, new Blob([f.buffer], { type: f.mimetype }), f.originalname)
    }

    const submission = await kyc.submitCip(req.user.investor_id, form)

    // Keep a record of each file, and the file itself only if configured to.
    for (const f of files) {
      let storedPath = null
      if (config.kyc.storage === 'store') {
        await mkdir(config.kyc.dir, { recursive: true })
        storedPath = join(config.kyc.dir, `${req.user.id}-${f.fieldname}-${Date.now()}${extname(f.originalname)}`)
        await writeFile(storedPath, f.buffer)
      }
      await kycDocuments.record({
        userId: req.user.id,
        kind: f.fieldname,
        originalName: f.originalname,
        byteSize: f.size,
        mimeType: f.mimetype,
        sha256: createHash('sha256').update(f.buffer).digest('hex'),
        storedPath,
        bluumDocId: submission?.id || null,
      })
      // Drop the bytes.
      f.buffer = null
    }

    const investor = await investors.get(req.user.investor_id)
    await users.update(req.user.id, { investor_status: investor.status })
    logAction(req, 'kyc.submitted', `${files.length} documents, storage=${config.kyc.storage}`)
    ok(res, { submission, investor, storage: config.kyc.storage })
  }),
)

router.get(
  '/kyc/documents',
  requireUser,
  route(async (req, res) => {
    const rows = await kycDocuments.listForUser(req.user.id)
    // Never the file, only the record that it was handled.
    ok(
      res,
      rows.map((r) => ({
        id: r.id,
        kind: r.kind,
        original_name: r.original_name,
        byte_size: r.byte_size,
        forwarded_at: r.forwarded_at,
        kept_on_disk: Boolean(r.stored_path),
        created_at: r.created_at,
      })),
    )
  }),
)

router.get(
  '/compliance',
  requireInvestor,
  route(async (req, res) => ok(res, await compliance.get(req.user.investor_id))),
)

router.post(
  '/compliance/restart',
  requireInvestor,
  route(async (req, res) => {
    const result = await compliance.restart(req.user.investor_id, req.body || {})
    logAction(req, 'compliance.restarted')
    ok(res, result)
  }),
)

export default router

// What is wrong with an account opening answer, in a sentence, or null.
//
// The screens and the server both use these checks, so they say the same
// thing. They are two copies of one file (web/src and server/src), because the
// two are built separately; a test fails if they drift apart.

const LATIN_NAME = /^[A-Za-z][A-Za-z .'-]*$/
const ASCII = /^[\x20-\x7E]*$/
const PO_BOX = /\b(p\.?\s*o\.?\s*box|post\s*office\s*box|p\.?\s*m\.?\s*b\b)/i

export const US_STATES = 'AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA PR RI SC SD TN TX UT VT VA WA WV WI WY'.split(' ')

export function nameProblem(value, { optional = false } = {}) {
  const v = String(value || '').trim()
  if (!v) return optional ? null : 'Please fill this in.'
  if (v.length > 50) return 'That is too long. Use 50 letters or fewer.'
  if (!LATIN_NAME.test(v)) return 'Use English letters only, as on your ID. Spaces, hyphens and apostrophes are fine.'
  return null
}

export function dateOfBirthProblem(value, today = new Date()) {
  const v = String(value || '')
  if (!v) return 'Please give your date of birth.'
  const d = new Date(`${v}T00:00:00Z`)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== v) return 'That is not a real date.'
  if (d.getUTCFullYear() < 1900) return 'Check the year.'
  if (d > today) return 'That date is in the future.'
  const eighteenth = new Date(Date.UTC(d.getUTCFullYear() + 18, d.getUTCMonth(), d.getUTCDate()))
  if (eighteenth > today) return 'You must be 18 or older to open an account.'
  return null
}

export function phoneProblem(value) {
  return /^\+[1-9]\d{6,14}$/.test(String(value || '').trim()) ? null : 'Start with + and the country code, for example +2348012345678.'
}

export function streetProblem(value) {
  const v = String(value || '').trim()
  if (!v) return 'Please give your street address.'
  if (!ASCII.test(v)) return 'Use English letters and numbers only.'
  if (PO_BOX.test(v)) return 'We need the street where you live, not a PO Box or mail bag.'
  if ((v.match(/[A-Za-z]/g) || []).length < 3) return 'Include the street name, not only a number.'
  if (v.length > 100) return 'That is too long.'
  return null
}

export function cityProblem(value) {
  const v = String(value || '').trim()
  if (!v) return 'Please give your city.'
  if (!ASCII.test(v) || !/[A-Za-z]{2}/.test(v) || v.length > 60) return 'Enter the city name in English letters.'
  return null
}

export function unitProblem(value) {
  const v = String(value || '')
  return ASCII.test(v) && v.length <= 30 && !PO_BOX.test(v) ? null : 'Use English letters and numbers, not a PO Box.'
}

export function stateProblem(value, isUs) {
  const v = String(value || '').trim()
  if (isUs) return US_STATES.includes(v.toUpperCase()) ? null : 'Enter the two letter state code, for example NY.'
  return ASCII.test(v) && v.length <= 60 ? null : 'Use English letters only.'
}

export function postalProblem(value, isUs) {
  const v = String(value || '').trim()
  if (isUs) return /^\d{5}(-\d{4})?$/.test(v) ? null : 'A ZIP code has 5 digits, for example 10001.'
  return /^[A-Za-z0-9 -]{0,12}$/.test(v) ? null : 'Use letters and numbers only.'
}

// The shape of each kind of tax number: what it must look like, and how to
// say so. Spaces and hyphens people type are ignored.
const TAX_SHAPES = {
  NIN: [/^\d{11}$/, 'A NIN has 11 digits.'],
  TIN: [/^\d{8,14}$/, 'A tax identification number has 8 to 14 digits.'],
  SSN: [/^(?!000|666|9)\d{3}(?!00)\d{2}(?!0000)\d{4}$/, 'A social security number has 9 digits.'],
  ITIN: [/^9\d{8}$/, 'An ITIN has 9 digits and starts with 9.'],
  EIN: [/^\d{9}$/, 'An EIN has 9 digits.'],
  SIN: [/^\d{9}$/, 'A social insurance number has 9 digits.'],
  KRA_PIN: [/^[A-Z]\d{9}[A-Z]$/, 'A KRA PIN is a letter, 9 digits and a letter.'],
  NINO: [/^[A-Z]{2}\d{6}[A-D]$/, 'A national insurance number is 2 letters, 6 digits and a letter.'],
  UTR: [/^\d{10}$/, 'A unique taxpayer reference has 10 digits.'],
  PAN: [/^[A-Z]{5}\d{4}[A-Z]$/, 'A PAN is 5 letters, 4 digits and a letter.'],
}

export function taxIdProblem(value, type) {
  const v = String(value || '').replace(/[\s-]/g, '').toUpperCase()
  if (!v) return 'Enter your tax number.'
  const [shape, words] = TAX_SHAPES[type] || [/^[A-Z0-9]{4,20}$/, 'Use 4 to 20 letters and numbers.']
  return shape.test(v) && !/^(.)\1+$/.test(v) ? null : words
}

export function emailProblem(value) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(value || '').trim()) ? null : 'Enter an email address.'
}

export function textProblem(value, max = 120) {
  const v = String(value || '').trim()
  if (!v) return 'Please fill this in.'
  return v.length > max ? 'That is too long.' : null
}

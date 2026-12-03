import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { dateOfBirthProblem, nameProblem, streetProblem, taxIdProblem, stateProblem, postalProblem } from '../src/account-checks.js'

test('the screen and the server hold the same checks', async () => {
  const mine = await readFile(new URL('../src/account-checks.js', import.meta.url), 'utf8')
  const screen = await readFile(new URL('../../web/src/account-checks.js', import.meta.url), 'utf8')
  assert.equal(screen, mine)
})

test('bad account opening answers are refused', () => {
  const today = new Date('2026-12-03T00:00:00Z')
  assert.ok(dateOfBirthProblem('2010-01-01', today))
  assert.ok(dateOfBirthProblem('2008-12-04', today))
  assert.equal(dateOfBirthProblem('2008-12-03', today), null)
  assert.ok(dateOfBirthProblem('1800-01-01', today))
  assert.ok(nameProblem('123'))
  assert.equal(nameProblem("O'Neil-Ade"), null)
  assert.ok(streetProblem('P.O. Box 12'))
  assert.ok(streetProblem('12345'))
  assert.equal(streetProblem('12 Adeola Odeku Street'), null)
  assert.ok(taxIdProblem('123', 'NIN'))
  assert.equal(taxIdProblem('12345678901', 'NIN'), null)
  assert.ok(stateProblem('Lagos', true))
  assert.ok(postalProblem('abc', true))
})

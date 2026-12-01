import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import sql from '../src/db/schema.js'

test('schema.js matches schema.sql', async () => {
  const file = await readFile(new URL('../src/db/schema.sql', import.meta.url), 'utf8')
  assert.equal(sql, file)
})

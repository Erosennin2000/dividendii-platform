// Step 1 defects: sign-in code never on screen in production, staff-only
// webhook log, idempotency keys scoped to the customer, production secret.
import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'

test('production refuses to start without a real SESSION_SECRET', () => {
  const r = spawnSync('node', ['-e', "import('./src/config.js')"], {
    env: { ...process.env, NODE_ENV: 'production', SESSION_SECRET: '' },
    encoding: 'utf8',
  })
  assert.notEqual(r.status, 0)
  assert.match(r.stderr, /SESSION_SECRET/)
})

test('dev_code is off unless DEV_SHOW_CODE=true, and never in production', async () => {
  const run = (env) =>
    spawnSync('node', ['-e', "import('./src/config.js').then(m=>console.log(m.config.devShowCode))"], {
      env: { ...process.env, ...env }, encoding: 'utf8',
    }).stdout.trim()
  assert.equal(run({ NODE_ENV: 'development', DEV_SHOW_CODE: '' }), 'false')
  assert.equal(run({ NODE_ENV: 'development', DEV_SHOW_CODE: 'true' }), 'true')
  assert.equal(
    run({ NODE_ENV: 'production', DEV_SHOW_CODE: 'true', SESSION_SECRET: 'x'.repeat(40) }),
    'false',
  )
})

test('idempotency keys are scoped to the signed-in customer', async () => {
  const { idempotent } = await import('../src/middleware.js')
  const { idempotency } = await import('../src/db/index.js')
  const mk = (userId) => {
    const res = { statusCode: 200, setHeader() {}, json(p) { this.body = p; return this }, status(c) { this.statusCode = c; return this } }
    const req = { header: () => 'same-key', user: { id: userId } }
    return { req, res }
  }
  const a = mk('user-a')
  await new Promise((r) => idempotent('t')(a.req, a.res, r))
  a.res.json({ secret: 'A-data' })
  await new Promise((r) => setTimeout(r, 20))
  const b = mk('user-b')
  let reachedHandler = false
  await idempotent('t')(b.req, b.res, () => { reachedHandler = true })
  assert.equal(reachedHandler, true, 'user B must not receive user A saved reply')
  assert.equal(b.res.body, undefined)
  assert.ok(idempotency)
})

// Opt-in Staging Auth/API checks for the existing populated C02 WEB A/B fixtures.
// stdin configuration only; never store credentials, tokens or private IDs in Git.
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
import { createClient } from '@supabase/supabase-js'
let cfg, clients
try {
  cfg = JSON.parse(readFileSync(0, 'utf8'))
  assert.equal(cfg.environment, 'staging')
  assert.equal(createHash('sha256').update(cfg.expectedProjectRef).digest('hex'), 'baf8fef252f5ebf83edd444e192e375347d7bb72a820aace9f33a2e4cdd3c910')
  assert.equal(new URL(cfg.url).origin, 'https://' + cfg.expectedProjectRef + '.supabase.co')
  assert.ok(cfg.publishableKey?.startsWith('sb_publishable_'))
  assert.equal(cfg.accounts.length, 2)
  clients = cfg.accounts.map(() => createClient(cfg.url, cfg.publishableKey, {
    global: { fetch: (input, options) => fetch(input, { ...options, signal: AbortSignal.timeout(15000) }) },
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }
  }))
} catch { console.log(JSON.stringify({ status: 'FAIL', failed: 'configuration' })); process.exit(1) }
const passed = [], ids = [], sales = []
let current = 'configuration'
async function check(label, callback) { current = label; await callback(); passed.push(label) }
const params = { p_from: null, p_to: null, p_status: null, p_search: null, p_offset: 0, p_limit: 20, p_id: null }
try {
  for (const [i, client] of clients.entries()) await check('auth_' + i, async () => {
    const login = await client.auth.signInWithPassword(cfg.accounts[i]); assert.ifError(login.error)
    const verified = await client.auth.getUser(); assert.ifError(verified.error)
    assert.equal(verified.data.user.id, login.data.user.id); ids[i] = verified.data.user.id
  })
  assert.notEqual(ids[0], ids[1])
  for (const [i, client] of clients.entries()) {
    const amount = i === 0 ? 50000 : 140000
    await check('own_profile_' + i, async () => {
      const r = await client.from('profiles').select('id,full_name,role,is_active').eq('id', ids[i]); assert.ifError(r.error)
      assert.equal(r.data.length, 1); assert.equal(r.data[0].full_name, i === 0 ? 'Revendedor QA A' : 'Revendedor QA B')
      assert.equal(r.data[0].role, 'reseller'); assert.equal(r.data[0].is_active, true)
    })
    await check('operation_list_' + i, async () => {
      const r = await client.rpc('get_my_operation_sales_v2', params); assert.ifError(r.error)
      assert.equal(r.data.total, 1); assert.equal(r.data.rows.length, 1)
      assert.equal(r.data.rows[0].status, 'delivered_paid'); assert.equal(Number(r.data.rows[0].reseller_commission), amount)
      sales[i] = r.data.rows[0].id
    })
    await check('legacy_list_' + i, async () => {
      const r = await client.rpc('get_my_sales', { p_status: null, p_search: null, p_limit: 50, p_offset: 0, p_date_from: null, p_date_to: null })
      assert.ifError(r.error); assert.equal(r.data.length, 1); assert.equal(r.data[0].sale_id, sales[i])
      assert.equal(Number(r.data[0].quantity), i === 0 ? 1 : 2); assert.equal(Number(r.data[0].reseller_commission), amount)
    })
    await check('own_detail_' + i, async () => {
      const r = await client.rpc('get_my_operation_sales_v2', { ...params, p_id: sales[i] }); assert.ifError(r.error)
      assert.equal(r.data.rows.length, 1); assert.equal(r.data.rows[0].id, sales[i]); assert.equal(r.data.rows[0].items.length, 1)
      assert.equal(Number(r.data.rows[0].items[0].quantity), i === 0 ? 1 : 2)
    })
    await check('commission_' + i, async () => {
      const r = await client.rpc('get_commission_sales_v2', { p_reseller_id: ids[i], p_bucket: 'available', p_offset: 0 }); assert.ifError(r.error)
      assert.equal(r.data.length, 1); assert.equal(r.data[0].id, sales[i]); assert.equal(Number(r.data[0].reseller_commission), amount)
    })
    await check('balance_' + i, async () => {
      const r = await client.rpc('get_my_commission_balances_v2'); assert.ifError(r.error); assert.equal(Number(r.data.available), amount)
    })
    await check('foreign_commission_denied_' + i, async () => {
      const r = await client.rpc('get_commission_sales_v2', { p_reseller_id: ids[1-i], p_bucket: 'available', p_offset: 0 })
      assert.equal(r.error?.code, 'P0001'); assert.equal(r.error.message, 'Acceso denegado.')
    })
    await check('admin_operation_denied_' + i, async () => {
      const r = await client.rpc('admin_operate_sale_v2', { p_sale_id: sales[i], p_expected_status: 'out_for_delivery', p_next_status: 'delivered_paid', p_contacted: null })
      assert.equal(r.error?.code, 'P0001'); assert.equal(r.error.message, 'Solo administradores activos.')
    })
  }
  assert.notEqual(sales[0], sales[1])
  for (const [i, client] of clients.entries()) {
    await check('foreign_operation_hidden_' + i, async () => {
      const r = await client.rpc('get_my_operation_sales_v2', { ...params, p_id: sales[1-i] }); assert.ifError(r.error)
      assert.equal(r.data.total, 0); assert.deepEqual(r.data.rows, [])
    })
    await check('foreign_sale_hidden_' + i, async () => {
      const r = await client.from('sales').select('id').eq('id', sales[1-i]); assert.ifError(r.error); assert.deepEqual(r.data, [])
    })
  }
  console.log(JSON.stringify({ status: 'PASS', count: passed.length, passed }))
} catch { console.log(JSON.stringify({ status: 'FAIL', failed: current, count: passed.length, passed })); process.exitCode = 1 }
finally {
  const results = await Promise.allSettled(clients.map(client => client.auth.signOut({ scope: 'local' })))
  const ok = results.every(r => r.status === 'fulfilled' && !r.value.error)
  console.log(JSON.stringify({ sessionsSignedOut: ok })); if (!ok) process.exitCode = 1
}

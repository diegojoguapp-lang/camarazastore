import test from 'node:test'
import assert from 'node:assert/strict'
import { build } from 'esbuild'

const origin = 'https://qa-storage.example.test'
const prefix = origin + '/storage/v1/object/public/product-images/'
const oldUrl = prefix + 'main/qa-old.png'
const state = {}
const transport = {
  rpc: async (name, args) => {
    assert.equal(name, 'admin_prepare_main_image_cleanup')
    state.events.push(['prepare', args.p_path])
    return { data: state.retirement, error: state.rpcError }
  },
  storage: { from(bucket) {
    assert.equal(bucket, 'product-images')
    return {
      getPublicUrl: path => ({ data: { publicUrl: prefix + path } }),
      upload: async path => {
        state.events.push(['upload', path])
        await state.afterUpload?.()
        return { error: state.uploadError }
      },
      remove: async paths => {
        state.events.push(['remove', ...paths])
        return { data: state.removeEmpty ? [] : paths.map(name => ({ name })), error: state.removeError }
      }
    }
  } },
  from(table) {
    if (table === 'product_images') {
      return { delete: () => ({ in: async () => {
        state.events.push(['gallery-delete'])
        return { error: new Error('Gallery failure') }
      } }) }
    }
    assert.equal(table, 'products')
    let conditions = {}, payload
    const query = {
      select() { return this },
      update(value) { payload = value; return this },
      eq(column, value) {
        assert.notEqual(value, null, 'PostgREST needs IS NULL')
        conditions[column] = value
        return this
      },
      is(column, value) { assert.equal(value, null); conditions[column] = value; return this },
      single: async () => {
        if (payload) return query.maybeSingle()
        state.events.push(['read'])
        return { data: { ...state.product }, error: state.readError }
      },
      maybeSingle: async () => {
        state.events.push(['save'])
        if (state.saveError) return { data: null, error: state.saveError }
        if (!Object.entries(conditions).every(([key, value]) => state.product[key] === value)) return { data: null, error: null }
        Object.assign(state.product, payload)
        return { data: { ...state.product }, error: null }
      }
    }
    return query
  }
}
globalThis.__mainImageTransport = transport
const compiled = await build({
  entryPoints: ['src/lib/api.js'], bundle: true, write: false, format: 'esm', platform: 'node',
  define: { 'import.meta.env': '{}' },
  plugins: [{ name: 'main-image-transport', setup(builder) {
    builder.onResolve({ filter: /^\.\/supabase$/ }, () => ({ path: 'transport', namespace: 'main-image-test' }))
    builder.onLoad({ filter: /.*/, namespace: 'main-image-test' }, () => ({
      loader: 'js', contents: 'export const isSupabaseConfigured = true; export const supabase = globalThis.__mainImageTransport;'
    }))
  } }]
})
const api = await import('data:text/javascript;base64,' + Buffer.from(compiled.outputFiles[0].text).toString('base64'))

function reset(url = oldUrl) {
  Object.assign(state, {
    product: { id: 'qa-product', name: 'QA', main_image_url: url }, events: [],
    retirement: 'retired', readError: null, saveError: null, uploadError: null,
    afterUpload: null, rpcError: null, removeError: null, removeEmpty: false
  })
}
function edit(value, expected, mainFile) {
  return api.updateProduct('qa-product', { name: 'QA', main_image_url: value }, { main: mainFile }, [], [], expected)
}
const file = { name: 'replacement.png' }
const steps = () => state.events.map(([step]) => step)
function assertSavedWarning(result) {
  assert.equal(result.mainImageCleanupWarning?.code, 'PRODUCT_MAIN_IMAGE_CLEANUP_FAILED')
  assert.match(result.mainImageCleanupWarning.message, /producto ya se guardó/)
  assert.doesNotMatch(result.mainImageCleanupWarning.message, /Backend|secret|permission/i)
}

test('removal commits the null reference, retires the exact old key, then uses the Storage API', async () => {
  reset()
  const result = await edit('', oldUrl)
  assert.equal(result.main_image_url, null)
  assert.deepEqual(state.events, [['save'], ['prepare','main/qa-old.png'], ['remove','main/qa-old.png']])
  assert.equal(result.mainImageCleanupWarning, undefined)
})
test('replacement uploads and saves before retiring the old image', async () => {
  reset()
  const result = await edit(oldUrl, oldUrl, file)
  assert.ok(result.main_image_url.startsWith(prefix + 'main/'))
  assert.notEqual(result.main_image_url, oldUrl)
  assert.deepEqual(steps(), ['read', 'upload', 'save', 'prepare', 'remove'])
  assert.deepEqual(state.events.at(-1), ['remove','main/qa-old.png'])
})
test('failure to save never retires the original', async () => {
  reset()
  state.saveError = new Error('Save failed')
  await assert.rejects(edit('', oldUrl), /Save failed/)
  assert.equal(state.product.main_image_url, oldUrl)
  assert.deepEqual(steps(), ['save'])
})
test('an unchanged or omitted image field preserves a newer edit during an unrelated save', async () => {
  for (const snapshot of [null, oldUrl]) {
    reset(prefix + 'main/new.png')
    const result = await edit(snapshot ?? '', snapshot)
    assert.equal(result.main_image_url, prefix + 'main/new.png')
    assert.deepEqual(steps(), ['save'])
    await api.updateProduct('qa-product', { name: 'Renamed' })
    assert.equal(state.product.main_image_url, prefix + 'main/new.png')
  }
})
test('two editors removing or replacing the same starting image cannot overwrite the winning edit', async () => {
  reset()
  const result = await edit(prefix + 'main/winner.png', oldUrl)
  assert.equal(result.main_image_url, prefix + 'main/winner.png')
  state.events = []
  await assert.rejects(edit('', oldUrl), /Recargá la página/)
  await assert.rejects(edit(oldUrl, oldUrl, file), /Recargá la página/)
  assert.deepEqual(steps(), ['save', 'read'])
  assert.equal(state.product.main_image_url, prefix + 'main/winner.png')
})
test('guard tests null snapshots using IS NULL when another image is written while uploading', async () => {
  reset(null)
  state.afterUpload = () => { state.product.main_image_url = oldUrl }
  await assert.rejects(edit('', null, file), /Recargá la página/)
  assert.deepEqual(steps(), ['read', 'upload', 'save'])
  assert.equal(state.product.main_image_url, oldUrl)
})
test('a failed upload never writes the product or retires an image', async () => {
  reset()
  state.uploadError = new Error('network')
  await assert.rejects(edit(oldUrl, oldUrl, file), /Error al reemplazar imagen/)
  assert.deepEqual(steps(), ['read', 'upload'])
})
test('callers without a snapshot guard their write using a read', async () => {
  reset()
  await edit('', undefined)
  assert.deepEqual(steps(), ['read', 'save', 'prepare', 'remove'])
})
test('failure to determine the prior image aborts the write before cleanup', async () => {
  reset()
  state.readError = new Error('Unreadable')
  await assert.rejects(edit('', undefined), /Unreadable/)
  assert.equal(state.product.main_image_url, oldUrl)
  assert.deepEqual(steps(), ['read'])
})
test('only an exact local canonical ASCII main key can be a retirement candidate', async () => {
  const candidates = [
    'https://foreign.example.test/storage/v1/object/public/product-images/main/qa-old.png',
    origin + '/storage/v1/object/public/other/main/qa-old.png', prefix + 'gallery/qa-old.png',
    origin + '/embedded/storage/v1/object/public/product-images/main/qa-old.png',
    prefix + 'main/nested/../qa-old.png', prefix + 'main/%2e%2e%2fqa-old.png',
    oldUrl + '?version=1', oldUrl + '#fragment', prefix + 'main/%71a-old.png',
    origin + '/storage/v1/render/image/public/product-images/main/qa-old.png',
    prefix + 'main/' + 'a'.repeat(251)
  ]
  for (const url of candidates) {
    reset(url)
    await edit('', url)
    assert.deepEqual(steps(), ['save'], url)
  }
})
test('a shared result from the server preserves the file and does not report failure', async () => {
  reset()
  state.retirement = 'shared'
  const result = await edit('', oldUrl)
  assert.equal(result.mainImageCleanupWarning, undefined)
  assert.deepEqual(steps(), ['save', 'prepare'])
})
test('an unmanaged key or unrecognized RPC response fails closed and warns after saving', async () => {
  for (const status of ['unmanaged', 'unexpected', null]) {
    reset()
    state.retirement = status
    assertSavedWarning(await edit('', oldUrl))
    assert.equal(state.product.main_image_url, null)
    assert.deepEqual(steps(), ['save', 'prepare'])
  }
})
test('retirement errors do not request a physical delete', async () => {
  reset()
  state.rpcError = new Error('Backend permission detail')
  assertSavedWarning(await edit('', oldUrl))
  assert.deepEqual(steps(), ['save', 'prepare'])
})
test('Storage errors or an unconfirmed response surface a saved-product warning', async () => {
  for (const empty of [false, true]) {
    reset()
    state.removeEmpty = empty
    state.removeError = empty ? null : new Error('Backend secret permission detail')
    assertSavedWarning(await edit('', oldUrl))
    assert.deepEqual(steps(), ['save', 'prepare', 'remove'])
  }
})
test('a partial gallery failure still attempts guarded cleanup of the detached old image', async () => {
  for (const retirement of ['retired', 'shared', 'unmanaged']) {
    reset()
    state.retirement = retirement
    await assert.rejects(
      api.updateProduct('qa-product', { name: 'QA', main_image_url: '' }, {}, ['image-id'], [], oldUrl),
      error => error.code === 'PRODUCT_GALLERY_PARTIAL_SAVE' &&
        error.message.includes('galería quedó incompleta') && error.message.includes('limpieza') === (retirement === 'unmanaged')
    )
    assert.equal(state.product.main_image_url, null)
    const expected = ['save', 'gallery-delete', 'prepare']
    if (retirement === 'retired') expected.push('remove')
    assert.deepEqual(steps(), expected)
  }
})

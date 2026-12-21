// Only read the same anonymous projections as the storefront. No session or customer data.
export async function publicRetail(method, args = {}) {
  const origin = process.env.VITE_SUPABASE_URL
  const key = process.env.VITE_SUPABASE_ANON_KEY
  if (!origin || !key) throw new Error('Missing retail configuration')
  const response = await fetch(new URL('/rest/v1/rpc/get_retail_' + method + '_v3', origin), {
    method: 'POST',
    headers: { apikey: key, 'Content-Type': 'application/json' },
    body: JSON.stringify(args), signal: AbortSignal.timeout(4500)
  })
  if (!response.ok) throw new Error('Retail catalog unavailable')
  const payload = await response.text()
  const result = payload ? JSON.parse(payload) : null
  if (method !== 'product' && !Array.isArray(result)) throw new Error('Unexpected retail response')
  return result
}

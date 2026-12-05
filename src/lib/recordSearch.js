function normalizeText(value) {
  return String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
}
export function matchesWords(source, query) {
  const text = normalizeText(source)
  return normalizeText(query).split(/\s+/).filter(Boolean).every((word) => text.includes(word))
}

export async function allPages(query) {
  const rows = []
  const size = 500
  for (let offset = 0; ; offset += size) {
    const {data, error} = await query.range(offset, offset + size - 1)
    if (error) throw error
    rows.push(...(data || []))
    if (!data || data.length < size) return rows
  }
}

export class Problem extends Error {}
export function check(ok, message = 'Unexpected Linkwarden response. Check the API version and proxy.') {
  if (!ok) throw new Problem(message)
}

export function baseURL(value) {
  let u
  try { u = new URL(value.trim()) } catch { throw new Problem('Enter a full server URL.') }
  const loopback = ['localhost', '127.0.0.1'].includes(u.hostname)
  check(u.protocol === 'https:' || (loopback && u.protocol === 'http:'),
    'Use HTTPS or HTTP on localhost / 127.0.0.1 only.')
  check(!u.username && !u.password && !/[?#]/.test(u.href) && !/\/api\/v1\/*$/.test(u.pathname),
    'Use the instance root without credentials, query, fragment or /api/v1.')
  return u.href.replace(/\/+$/, '')
}

// WebExtension host patterns cover all ports. Fetch uses the exact configured base.
export function originPattern(base) {
  const u = new URL(baseURL(base))
  return u.protocol + '//' + u.hostname + '/*'
}

export function webURL(value) {
  try {
    const u = new URL(value)
    if (/^https?:$/.test(u.protocol) && !u.username && !u.password) return u.href
  } catch { /* Browser-internal or missing URL. */ }
  return null
}

export function capture(tabs) {
  const unique = new Map()
  let skipped = 0, repeated = 0
  for (const t of tabs) {
    const url = webURL(t.url)
    if (!url || t.incognito || url.length > 2048) { skipped++; continue }
    if (unique.has(url)) { repeated++; continue }
    unique.set(url, {url, ...(t.favIconUrl && {favIconUrl:t.favIconUrl}), name: (t.title?.trim() || url).slice(0, 2048)})
  }
  return {items: [...unique.values()], skipped, repeated}
}

export function parseTags(input) {
  const names = new Set(input.split(',').map(s => s.trim()).filter(Boolean))
  check([...names].every(s => s.length <= 50), 'Each tag must be at most 50 characters.')
  return [...names].map(name => ({name}))
}

export const validId = id => Number.isSafeInteger(id) && id > 0

// Accept explicit server cursors, or last ID on older flat lists. Never treat
// an ignored cursor as the end of a complete duplicate check.
export async function* pages(read) {
  let cursor
  const seen = new Set()
  const cursors = new Set()
  for (;;) {
    const result = await read(cursor)
    const rows = result.rows
    if (!rows.length) return
    const fresh = rows.filter(row => {
      if (seen.has(row.id)) return false
      seen.add(row.id)
      return true
    })
    check(fresh.length, 'Pagination stalled. Check server cursor support.')
    yield fresh
    cursor = result.next === undefined ? rows.at(-1).id : result.next
    if (cursor === null) return
    check((validId(cursor) || (typeof cursor === 'string' && cursor.length > 0)) &&
      !cursors.has(String(cursor)), 'Invalid or repeated cursor.')
    cursors.add(String(cursor))
  }
}

export async function saveBatch(items, existing, post, progress) {
  const known = new Set(existing.map(x => webURL(x.url)))
  let saved = 0, skipped = 0
  for (const item of items) {
    if (known.has(item.url)) skipped++
    else {
      await post(item)
      known.add(item.url)
      saved++
    }
    progress(saved, skipped)
  }
  return {saved, skipped}
}

import type {BrowserTab, SavedTab, Page, Cursor} from './models.js'

export class Problem extends Error {
  declare status?:number
  declare verification?:boolean
  declare network?:boolean
  declare shape?:boolean
}
export function isRecord(value:unknown):value is Record<string,unknown>{
  return !!value && typeof value==='object' && !Array.isArray(value)
}
export const fields=(value:unknown):Record<string,unknown>=>isRecord(value)?value:{}
export function check(ok: unknown, message = 'Unexpected Linkwarden response. Check the API version and proxy.'): asserts ok {
  if (!ok) throw new Problem(message)
}

export function baseURL(value: string) {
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
export function originPattern(base: string) {
  const u = new URL(baseURL(base))
  return u.protocol + '//' + u.hostname + '/*'
}

export function webURL(value: unknown): string | null {
  if(typeof value!=='string')return null
  try {
    const u = new URL(value)
    if (/^https?:$/.test(u.protocol) && !u.username && !u.password) return u.href
  } catch { /* Browser-internal or missing URL. */ }
  return null
}

export function capture(tabs: readonly BrowserTab[]) {
  const unique = new Map<string,SavedTab>()
  let skipped = 0, repeated = 0
  for (const t of tabs) {
    const url = webURL(t.url)
    if (!url || t.incognito || url.length > 2048) { skipped++; continue }
    const existing=unique.get(url)
    if(existing){
      // A discarded tab can precede an active copy of the same page.
      if(!existing.favIconUrl && t.favIconUrl)existing.favIconUrl=t.favIconUrl
      repeated++
      continue
    }
    unique.set(url, {url, ...(t.favIconUrl && {favIconUrl:t.favIconUrl}), name: (t.title?.trim() || url).slice(0, 2048)})
  }
  return {items: [...unique.values()], skipped, repeated}
}

export function parseTags(input: string) {
  const names = new Set(input.split(',').map(s => s.trim()).filter(Boolean))
  check([...names].every(s => s.length <= 50), 'Each tag must be at most 50 characters.')
  return [...names].map(name => ({name}))
}

export const validId = (id: unknown): id is number => typeof id==='number' && Number.isSafeInteger(id) && id > 0

// Accept explicit server cursors, or last ID on older flat lists. Never treat
// an ignored cursor as the end of a complete duplicate check.
export async function* pages<T extends {id:number}>(
  read: (cursor?: Cursor) => Promise<Page<T>>
): AsyncGenerator<T[]> {
  let cursor: Cursor | undefined
  const seen = new Set<number>()
  const cursors = new Set<string>()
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
    const next = result.next === undefined ? rows[rows.length-1].id : result.next
    if (next === null) return
    cursor = next
    check((validId(cursor) || (typeof cursor === 'string' && cursor.length > 0)) &&
      !cursors.has(String(cursor)), 'Invalid or repeated cursor.')
    cursors.add(String(cursor))
  }
}

export async function saveBatch<T extends {url:string}>(
  items: readonly T[], existing: readonly {url:string}[],
  post: (item:T) => Promise<unknown>, progress: (saved:number, skipped:number) => void
) {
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

export function errorMessage(value:unknown){return value instanceof Error?value.message:'Unexpected extension error.'}

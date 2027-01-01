import {validId,check,webURL} from './core.js'

// Linkwarden calls the PRECEDING link "beforeId". Omit the field for first place.
export function placement(ids,moved,anchor,after) {
  check(ids.every(validId) && new Set(ids).size===ids.length &&
    ids.includes(moved) && ids.includes(anchor),'Refresh this collection and try again.')
  if(moved===anchor) return null
  const order=ids.filter(id=>id!==moved)
  const index=order.indexOf(anchor)+Number(after)
  order.splice(index,0,moved)
  if(order.every((id,i)=>id===ids[i])) return null
  return {order,beforeId:order[index-1] ?? null}
}

export async function verifyPrefix(stream,expected) {
  let i=0
  for await (const page of stream) {
    for(const row of page) {
      if(!webURL(row.url)) continue
      if(row.id!==expected[i++]) return false
      if(i===expected.length) return true
    }
  }
  return false
}

export function tagPage(data) {
  const payload=data?.data ?? data?.response ?? data
  const tags=Array.isArray(payload) ? payload : payload?.tags
  check(Array.isArray(tags) && tags.every(t=>validId(t?.id)&&typeof t.name==='string'),
    'Tag format unavailable. Check your Linkwarden version.')
  const next=payload && Object.hasOwn(payload,'nextCursor') ? payload.nextCursor :
    Object.hasOwn(data,'nextCursor') ? data.nextCursor : tags.length>=50 ? tags.at(-1).id : null
  check(!next || validId(next) || typeof next==='string','Invalid tag cursor.')
  return {rows:tags.map(({id,name})=>({id,name})),next:next || null}
}

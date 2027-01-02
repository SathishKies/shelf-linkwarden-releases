import type {Page} from './models.js'
import {validId,check,webURL} from './core.js'

// Linkwarden calls the PRECEDING link "beforeId". Omit the field for first place.
export function placement(ids:readonly number[],moved:number,anchor:number,after:boolean) {
  check(ids.every(validId) && new Set(ids).size===ids.length &&
    ids.includes(moved) && ids.includes(anchor),'Refresh this collection and try again.')
  if(moved===anchor) return null
  const order=ids.filter(id=>id!==moved)
  const index=order.indexOf(anchor)+Number(after)
  order.splice(index,0,moved)
  if(order.every((id,i)=>id===ids[i])) return null
  return {order,beforeId:order[index-1] ?? null}
}

type LinkBatch = readonly {id:number,url:string|null}[]
export async function verifyPrefix(stream:Iterable<LinkBatch>|AsyncIterable<LinkBatch>,expected:readonly number[]) {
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

type Tag = {id:number,name:string}
function isRecord(value:unknown):value is Record<string,unknown>{
  return !!value && typeof value==='object'
}
function isTag(value:unknown):value is Tag{
  return isRecord(value) && validId(value.id) && typeof value.name==='string'
}
export function tagPage(data:unknown):Page<Tag>{
  const envelope=isRecord(data)?data:{}
  const payload=envelope.data ?? envelope.response ?? data
  const tags:unknown=Array.isArray(payload)?payload:isRecord(payload)?payload.tags:null
  check(Array.isArray(tags) && tags.every(isTag),'Tag format unavailable. Check your Linkwarden version.')
  const next=isRecord(payload) && Object.hasOwn(payload,'nextCursor') ? payload.nextCursor :
    Object.hasOwn(envelope,'nextCursor') ? envelope.nextCursor : tags.length>=50 ? tags[tags.length-1].id : null
  const rows=tags.map(({id,name})=>({id,name}))
  if(!next)return {rows,next:null}
  check(validId(next) || typeof next==='string','Invalid tag cursor.')
  return {rows,next}
}

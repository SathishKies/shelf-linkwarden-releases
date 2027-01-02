import type {Filter,Changes,RequestAPI} from './contracts.js'
import type {Collection} from './models.js'
import {check,Problem,validId,webURL,pages,isRecord,fields} from './core.js'

// Support both the flat list and search envelopes. Never use an arbitrary
// nested array (e.g. facets, collections or tags) as a page of bookmarks.
export function linkPage(data:unknown, id?:number|null) {
  const search = id == null
  function malformed():never { throw Object.assign(new Problem(search ?
    'Unsupported search result format.' : 'Invalid link list. Check the Linkwarden version.'), {shape:true}) }
  let r = data, next:unknown, total:unknown
  for (let i=0;i<6 && !Array.isArray(r);i++) {
    if (!isRecord(r)) malformed()
    for (const meta of [r,fields(r.pagination),fields(r.meta)]) {
      if (meta && Object.hasOwn(meta,'nextCursor')) next=meta.nextCursor
      if (Number.isInteger(meta?.total)) total=meta.total
    }
    r = r.response ?? r.links ?? r.results ?? r.hits ?? r.data ?? r.items
  }
  if (!Array.isArray(r)) malformed()
  if (next === '' || next === 0 || next === false || total === 0) next=null
  if(next!=null && !validId(next) && typeof next!=='string')malformed()
  const rows=r.map((raw:unknown)=>{
    const value=fields(raw)
    const x=fields(value.document ?? value._source ?? value.link ?? value)
    const number=(v:unknown)=>typeof v==='string' && /^\d+$/.test(v) ? Number(v) : v
    const rowId=number(x.id)
    if (!validId(rowId) || (x.url!=null && typeof x.url!=='string') ||
        (search && !Object.hasOwn(x,'url'))) malformed()
    const collectionId=number(x.collectionId ?? fields(x.collection).id)
    check(search || collectionId===id,'Collection filter mismatch. Check server compatibility.')
    if(collectionId!=null && !validId(collectionId))malformed()
    return {id:rowId,url:x.url,name:String(x.name || x.url || 'Untitled'),collectionId,
       ...(typeof x.createdAt==='string' && Number.isFinite(Date.parse(x.createdAt)) ? {createdAt:x.createdAt} : {}),
       ...(typeof x.description==='string' && x.description.trim() ? {description:x.description.trim().slice(0,2048)} : {}),
      tags:Array.isArray(x.tags) ? x.tags.map(t=>typeof t==='string'?t:String(t?.name||'')) : []}
  })
  return {rows,next}
}

// If a server returns an unfamiliar search schema, use the same authenticated
// collection pages used for browsing. Stream results and preserve pagination.
type ListPage=ReturnType<typeof linkPage> & {unsupported?:boolean}
type ReadList=(op:'list',filter:Filter)=>Promise<ListPage>
export async function* libraryPages(api:ReadList,filter:Filter,folders:Collection[],notice:(text:string)=>void):AsyncGenerator<ListPage["rows"]> {
  const yielded=new Set<number>()
  let unsupported=false
  const read=(params:Filter)=>pages<ListPage['rows'][number]>(async cursor=>{
    const result=await api('list',{...params,cursor})
    if(result.unsupported) unsupported=true
    return result
  })
  for await (const rows of read(filter)) {
    for(const row of rows) yielded.add(row.id)
    yield rows
  }
  if (!filter.query || !unsupported) return
  const query=filter.query.trim().toLowerCase()
  let batch:ListPage['rows']=[]
  for (const [index,folder] of folders.entries()) {
    notice('Checking collections locally · '+(index+1)+' of '+folders.length)
    for await(const rows of read({id:folder.id})) {
      for(const row of rows) {
        if (!row.url || !webURL(row.url) || yielded.has(row.id)) continue
        if (![row.name,row.url,folder.name,...row.tags].some(v=>v.toLowerCase().includes(query))) continue
        yielded.add(row.id)
        batch.push(row)
        if (batch.length===30) {yield batch;batch=[]}
      }
    }
  }
  if(batch.length) yield batch
}

interface FullLink {
  id:number,url:string,tags:{name:string}[],name?:string|null,description?:string|null,
  collectionId?:number,collection?:{id:number},updatedAt?:string|null
}
function complete(link:unknown,id:number):link is FullLink{
  return isRecord(link) && link.id===id && !!webURL(link.url) && Array.isArray(link.tags) &&
    link.tags.every((t:unknown)=>typeof fields(t).name==='string') &&
    [link.name,link.description,link.updatedAt].every(v=>v==null || typeof v==='string') &&
    (link.collectionId==null || validId(link.collectionId)) &&
    (link.collection==null || validId(fields(link.collection).id))
}
export function editable(link:FullLink) {
  return {id:link.id,name:link.name ?? '',url:link.url,description:link.description ?? '',
    tags:link.tags.map(t=>t.name),collectionId:link.collectionId ?? link.collection?.id,
    updatedAt:link.updatedAt ?? null}
}

export async function fullLink(request:RequestAPI,id:number) {
  check(validId(id),'Invalid bookmark ID.')
  const link=fields(await request('links/'+id))?.response
  check(complete(link,id),'Could not read all bookmark details. No changes made.')
  return link
}

export async function updateLink(request:RequestAPI,{id,target,patch,expected,publicApproved}:Changes["update"]) {
  check(validId(target),'Select a destination collection.')
  const original=await fullLink(request,id)
  const current=editable(original)
  check(!expected || JSON.stringify(current)===JSON.stringify(expected),
    'This bookmark changed elsewhere. Close the editor and reopen it.')
  const folder=fields(await request('collections/'+target))?.response
  check(isRecord(folder) && folder.id===target && validId(folder.ownerId),'Could not verify the destination collection.')
  check(!folder.isPublic || publicApproved===true,'Public destination. Refresh to confirm its visibility.')
  const payload={...original,collectionId:target,collection:folder}
  if (patch) {
    check(typeof patch.name==='string' && patch.name.trim() && patch.name.length<=2048 &&
      webURL(patch.url) && patch.url.length<=2048 && typeof patch.description==='string' &&
      patch.description.length<=2048 && Array.isArray(patch.tags) &&
      patch.tags.every(t=>typeof t==='string' && t.trim() && t.length<=50),
      'Check the title, web address, description and tag lengths.')
    payload.name=patch.name.trim()
    payload.url=webURL(patch.url) ?? patch.url
    payload.description=patch.description
    payload.tags=[...new Set(patch.tags)].map(name=>original.tags.find(t=>t.name===name) ?? {name})
  }
  const saved=fields(await request('links/'+id,payload,'PUT'))?.response
  const result=isRecord(saved) && saved.id===id && (saved.collectionId ?? fields(saved.collection).id) ?
    saved : await fullLink(request,id)
  check(result.id===id && (result.collectionId ?? fields(result.collection).id)===target,
    'Could not confirm the move. Check Linkwarden before trying again.')
  if(patch) {
    const actual=await fullLink(request,id)
    const tags=actual.tags.map(t=>t.name.toLowerCase())
    check(actual.name===payload.name && webURL(actual.url)===payload.url &&
      (actual.description ?? '')===payload.description &&
      payload.tags.every(t=>tags.includes(t.name.toLowerCase())),
      'The server returned different bookmark details. Check Linkwarden before retrying.')
  }
  return id
}

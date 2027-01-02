import type {Bookmark} from './models.js'
import type {Changes,Folder} from './contracts.js'
import type {client} from './api.js'

type API=ReturnType<typeof client>
type Action=keyof Changes
type Metadata={
  create:{temp:number}
  add:{temp?:number}
  update:{expected:Bookmark}
  editCollection:object
  reorder:{prior:number[],order:number[]}
}
type Pending={ [K in Action]:{op:K} & Changes[K] & Metadata[K] }[Action]
export type Row=Bookmark & {updatedAt?:string|null}
export interface Snapshot {
  folders:Folder[]
  rows:Row[]
  time:number
  key?:string
  ids?:Record<number,number>
  sequence?:number
  pending?:Pending[]
  unreachable?:boolean
}

import {mergeFolder} from './collections.js'
import {check,webURL,pages,validId,isRecord} from './core.js'

export const writes=new Set(['create','add','update','reorder','editCollection'])
const same=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b)
const normalized=(r:Bookmark)=>[r.name||r.url,webURL(r.url),r.description?.trim()||'',[...r.tags??[]].sort(),r.collectionId]
export const matches=(a:Bookmark,b:Bookmark)=>same(normalized(a),normalized(b))
export const detail=(r:Row)=>({id:r.id,name:r.name,url:r.url,description:r.description||'',tags:r.tags,
  collectionId:r.collectionId,updatedAt:r.updatedAt??null})

function replaceIds(m:unknown,from:number,to:number){
  if(!isRecord(m))return
  for(const key of ['id','beforeId','target','collectionId'])if(m[key]===from)m[key]=to
  if(m.expected)replaceIds(m.expected,from,to)
  for(const name of ['order','prior'])if(Array.isArray(m[name]))m[name]=m[name].map(id=>id===from?to:id)
}
export function resolveIds<T>(copy:Snapshot,m:T){
  for(const [from,to] of Object.entries(copy.ids||{}))replaceIds(m,Number(from),to)
  return m
}

// The visible local state and its pending operations share one storage record.
// Temporary IDs are positive so existing ordering and pagination checks apply.
export function stage<K extends Action>(copy:Snapshot,op:K,data:Changes[K]){
  // Keep the existing wire format while narrowing each operation and its payload together.
  const entry={op,data:resolveIds(copy,structuredClone(data))} as {
    [A in Action]:{op:A,data:Changes[A]}
  }[Action]
  const {folders,rows}=copy
  const pending=copy.pending??=[]
  const temp=()=>copy.sequence=(copy.sequence??Number.MAX_SAFE_INTEGER)-1
  if(entry.op==='create'){
    const name=entry.data.name?.trim()
    check(name,'Enter a collection name.')
    check(!folders.some(f=>f.name===name),'Choose a unique collection name while offline.')
    const value={id:temp(),name,isPublic:false}
    folders.unshift(value)
    pending.push({name,temp:value.id,op:'create'})
    return value
  }
  const prior=rows.find(r=>r.id===entry.data.id)
  if(entry.op==='editCollection'){
    const m=entry.data
    const i=folders.findIndex(f=>f.id===m.id)
    check(i!==-1,'Missing collection.')
    const value=folders[i]=mergeFolder(folders[i],m)
    pending.push({...m,op:'editCollection'})
    return value
  }
  if(entry.op==='add'||entry.op==='update'){
    const target=entry.op==='add'?entry.data.id:entry.data.target
    const dest=folders.find(f=>f.id===target)
    check(dest,'Destination unavailable.')
    check(!dest.isPublic || entry.data.publicApproved,'Confirm this public destination before saving.')
  }
  if(entry.op==='add'){
    const m=entry.data
    const url=webURL(m.item.url)
    check(url,'Invalid bookmark address.')
    const existing=rows.find(r=>r.collectionId===m.id && webURL(r.url)===url)
    if(existing)return existing.id
    const id=temp(),item={url,name:m.item.name}
    rows.push({...item,id,collectionId:m.id,tags:m.tags.map(t=>t.name)})
    pending.push({...m,item,temp:id,op:'add'})
    return id
  }
  if(entry.op==='update'){
    const m=entry.data
    check(prior && (!m.expected || matches(prior,m.expected)),'Bookmark changed. Reopen the editor.')
    if(m.patch){
      const url=webURL(m.patch.url)
      check(url && m.patch.name.trim(),'Check the title and address.')
      m.patch.name=m.patch.name.trim()
      m.patch.url=url
    }
    rows[rows.indexOf(prior)]={...prior,...m.patch,collectionId:m.target,updatedAt:null}
    pending.push({...m,expected:detail(prior),op:'update'})
    return m.id
  }
  const m=entry.data
  check(entry.op==='reorder' && prior && prior.collectionId===m.collectionId,'Invalid position.')
  const group=rows.filter(r=>r.collectionId===m.collectionId)
  const before=group.map(r=>r.id)
  group.splice(group.indexOf(prior),1)
  const index=m.beforeId===null?0:group.findIndex(r=>r.id===m.beforeId)+1
  check(index || m.beforeId===null,'Missing neighboring bookmark.')
  group.splice(index,0,prior)
  let i=0
  copy.rows=rows.map(r=>r.collectionId===m.collectionId?group[i++]:r)
  pending.push({...m,prior:before,order:group.map(r=>r.id),op:'reorder'})
  return m.id
}

async function collection(api:API,id:number){
  const rows=[]
  for await(const batch of pages(cursor=>api.list({id,cursor,strictOrder:true}))){
    for(const row of batch)if(webURL(row.url))rows.push(row)
  }
  return rows
}

// Retry only after checking the server. A timed-out write may have succeeded.
export async function replay(api:API,m:Pending){
  if(m.op==='editCollection')return api.editCollection(m)
  if(m.op==='create'){
    const existing=(await api.collections()).filter(f=>f.name===m.name)
    check(!existing.length,'A collection with this name already exists. Check Linkwarden before retrying.')
    return (await api.create(m.name)).id
  }
  if(m.op==='add'){
    const found=(await collection(api,m.id)).find(r=>webURL(r.url)===m.item.url)
    if(found)return found.id
    const dest=(await api.collections()).find(f=>f.id===m.id)
    check(dest && (!dest.isPublic || m.publicApproved),'Destination missing or changed to public. Sync paused.')
    return api.add(m)
  }
  if(m.op==='update'){
    const actual=await api.detail(m.id)
    check(actual.collectionId && actual.url,'Cannot confirm bookmark details.')
    const current={...actual,collectionId:actual.collectionId}
    if(matches(current,{...m.expected,...m.patch,collectionId:m.target}))return m.id
    check(matches(current,m.expected),'Bookmark changed on another device. Sync paused to preserve both versions.')
    return api.update({...m,expected:current})
  }
  check(m.op==='reorder','Unknown queued change.')
  const ids=(await collection(api,m.collectionId)).map(r=>r.id)
  if(same(ids,m.order))return m.id
  check(same(ids,m.prior),'Collection order changed on another device. Sync paused.')
  return api.reorder(m)
}

// A conflict blocks dependent changes while unrelated work can proceed.
export function dependencies(m:Pending){
  if(m.op==='editCollection')return ['folder:'+m.id]
  if(m.op==='create')return ['folder:'+m.temp]
  if(m.op==='add')return ['folder:'+m.id,'link:'+m.temp]
  if(m.op==='update')return ['link:'+m.id,'folder:'+m.target,'folder:'+m.expected.collectionId]
  return ['folder:'+m.collectionId,...m.prior.map(id=>'link:'+id)]
}

export function acknowledge(copy:Snapshot,id:number,index=0){
  check(copy.pending?.[index])
  const [entry]=copy.pending.splice(index,1)
  if(!('temp' in entry) || !entry.temp)return
  const {temp,op}=entry
  check(validId(id))
  copy.ids??={}
  copy.ids[temp]=id
  for(const change of copy.pending)replaceIds(change,temp,id)
  if(op==='create'){
    for(const f of copy.folders)if(f.id===temp)f.id=id
    for(const r of copy.rows)if(r.collectionId===temp)r.collectionId=id
  }else{
    copy.rows=copy.rows.filter(r=>r.id!==id)
    for(const r of copy.rows)if(r.id===temp)r.id=id
  }
}

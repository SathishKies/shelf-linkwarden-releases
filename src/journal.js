import {mergeFolder} from './collections.js'
import {check,webURL,pages} from './core.js'

export const writes=new Set(['create','add','update','reorder','editCollection'])
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b)
const normalized=r=>[r.name||r.url,webURL(r.url),r.description?.trim()||'',[...r.tags].sort(),r.collectionId]
export const matches=(a,b)=>same(normalized(a),normalized(b))
export const detail=r=>({id:r.id,name:r.name,url:r.url,description:r.description||'',tags:r.tags,
  collectionId:r.collectionId,updatedAt:r.updatedAt??null})

function replaceIds(m,from,to){
  for(const key of ['id','beforeId','target','collectionId'])if(m[key]===from)m[key]=to
  if(m.expected)replaceIds(m.expected,from,to)
  for(const name of ['order','prior'])if(m[name])m[name]=m[name].map(id=>id===from?to:id)
}
export function resolveIds(copy,m){
  for(const [from,to] of Object.entries(copy.ids||{}))replaceIds(m,Number(from),to)
  return m
}

// The visible local state and its pending operations share one storage record.
// Temporary IDs are positive so existing ordering and pagination checks apply.
export function stage(copy,op,data){
  const m=resolveIds(copy,structuredClone(data))
  const {folders,rows}=copy
  const prior=rows.find(r=>r.id===m.id)
  const dest=folders.find(f=>f.id===(op==='add'?m.id:m.target))
  if(op==='add'||op==='update'){
    check(dest,'Destination unavailable.')
    check(!dest.isPublic || m.publicApproved,'Confirm this public destination before saving.')
  }
  copy.pending??=[]
  const temp=()=>copy.sequence=(copy.sequence??Number.MAX_SAFE_INTEGER)-1
  let value=m.id
  if(op==='create'){
    check(m.name?.trim(),'Enter a collection name.')
    m.name=m.name.trim()
    check(!folders.some(f=>f.name===m.name),'Choose a unique collection name while offline.')
    m.temp=temp()
    value={id:m.temp,name:m.name,isPublic:false}
    folders.unshift(value)
  }else if(op==='editCollection'){
    const i=folders.findIndex(f=>f.id===m.id)
    check(i!==-1,'Missing collection.')
    value=folders[i]=mergeFolder(folders[i],m)
  }else if(op==='add'){
    check(webURL(m.item.url),'Invalid bookmark address.')
    m.item={url:webURL(m.item.url),name:m.item.name}
    const existing=rows.find(r=>r.collectionId===m.id && webURL(r.url)===m.item.url)
    if(existing)return existing.id
    value=m.temp=temp()
    rows.push({...m.item,id:value,collectionId:m.id,tags:m.tags.map(t=>t.name)})
  }else if(op==='update'){
    check(prior && (!m.expected || matches(prior,m.expected)),'Bookmark changed. Reopen the editor.')
    m.expected=detail(prior)
    if(m.patch){
      check(webURL(m.patch.url) && m.patch.name.trim(),'Check the title and address.')
      m.patch.name=m.patch.name.trim()
      m.patch.url=webURL(m.patch.url)
    }
    rows[rows.indexOf(prior)]={...prior,...m.patch,collectionId:m.target,updatedAt:null}
  }else{
    check(op==='reorder' && prior?.collectionId===m.collectionId,'Invalid position.')
    const group=rows.filter(r=>r.collectionId===m.collectionId)
    m.prior=group.map(r=>r.id)
    group.splice(group.indexOf(prior),1)
    const index=m.beforeId===null?0:group.findIndex(r=>r.id===m.beforeId)+1
    check(index || m.beforeId===null,'Missing neighboring bookmark.')
    group.splice(index,0,prior)
    m.order=group.map(r=>r.id)
    let i=0
    copy.rows=rows.map(r=>r.collectionId===m.collectionId?group[i++]:r)
  }
  copy.pending.push({...m,op})
  return value
}

async function collection(api,id){
  const rows=[]
  for await(const batch of pages(cursor=>api.list({id,cursor,strictOrder:true}))){
    for(const row of batch)if(webURL(row.url))rows.push(row)
  }
  return rows
}

// Retry only after checking the server. A timed-out write may have succeeded.
export async function replay(api,m){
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
    if(matches(actual,{...m.expected,...m.patch,collectionId:m.target}))return m.id
    check(matches(actual,m.expected),'Bookmark changed on another device. Sync paused to preserve both versions.')
    return api.update({...m,expected:actual})
  }
  check(m.op==='reorder','Unknown queued change.')
  const ids=(await collection(api,m.collectionId)).map(r=>r.id)
  if(same(ids,m.order))return m.id
  check(same(ids,m.prior),'Collection order changed on another device. Sync paused.')
  return api.reorder(m)
}

// A conflict blocks dependent changes while unrelated work can proceed.
export function dependencies(m){
  if(m.op==='editCollection')return ['folder:'+m.id]
  if(m.op==='create')return ['folder:'+m.temp]
  if(m.op==='add')return ['folder:'+m.id,'link:'+m.temp]
  if(m.op==='update')return ['link:'+m.id,'folder:'+m.target,'folder:'+m.expected.collectionId]
  return ['folder:'+m.collectionId,...m.prior.map(id=>'link:'+id)]
}

export function acknowledge(copy,id,index=0){
  const [{temp,op}]=copy.pending.splice(index,1)
  if(!temp)return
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

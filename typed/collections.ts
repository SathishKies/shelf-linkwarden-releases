import type {RequestAPI,Changes,Folder} from './contracts.js'
import {named} from './contracts.js'
import {validId,check,fields,isRecord} from './core.js'

export function folderData({id,name,description,isPublic,icon,iconWeight,color,createdAt}:Folder){
  return {id,name,...(createdAt?{createdAt}:{}),description:description??'',isPublic,icon,iconWeight,color}
}
export function mergeFolder(folder:Folder,{id,expected,patch}:Changes["editCollection"]){
  check(validId(id) && id===folder.id && expected?.id===id && patch,'Missing collection details.')
  const next:Folder={...folder}
  for(const [key,value] of Object.entries(patch)){
    check(['name','description','color','icon','iconWeight'].includes(key) &&
      typeof value==='string' && value.length<=(['name','description'].includes(key)?2048:50),'Invalid collection field.')
    if(key==='color')check(/^#[a-f0-9]{6}$/i.test(value),'Choose a valid color.')
    if(key==='iconWeight')check(['','regular','bold','light','thin','fill','duotone'].includes(value),'Invalid icon style.')
    if(key==='name')check(value.trim(),'Name the collection.')
    const current=folder[key]??''
    check(current===(expected[key]??'') || current===value.trim(),
      'Collection changed elsewhere. Reopen it before editing.')
    next[key]=value.trim()
  }
  return next
}

export async function updateCollection(request:RequestAPI,data:Changes["editCollection"]){
  const {id,patch}=data
  check(validId(id),'Invalid collection.')
  const route='collections/'+id
  const original=fields(await request(route))?.response
  check(named(original) && original.id===id,'Collection unavailable.')
  const next=mergeFolder(original,data)
  const keys=Object.keys(patch)
  const matches=(f:Folder)=>keys.every(k=>(f[k]??'')===(next[k]??''))
  if(matches(original))return folderData(original)
  // Linkwarden replaces all membership rows on PUT. Never infer an empty list.
  check(Array.isArray(original.members),'Cannot verify sharing settings. No changes saved.')
  const members=original.members.map((member:unknown)=>{
    check(isRecord(member),'Incomplete sharing settings. No changes saved.')
    const {userId,canCreate,canUpdate,canDelete}=member
    check(validId(userId) && [canCreate,canUpdate,canDelete].every(x=>typeof x==='boolean'),
      'Incomplete sharing settings. No changes saved.')
    return {userId,canCreate,canUpdate,canDelete}
  })
  const body:Record<string,unknown>={id,name:next.name,members,propagateToSubcollections:false}
  for(const k of keys)body[k]=next[k]
  const result=fields(await request(route,body,'PUT'))?.response
  check(named(result) && result.id===id && matches(result),'Could not confirm the collection update. Refresh to check it.')
  return folderData(result)
}

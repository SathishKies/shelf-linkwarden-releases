import {detail} from './journal.js'
import {check, pages, webURL} from './core.js'

// Build in memory. A failed page must never replace the previous snapshot.
export async function download(api, progress) {
  const folders=await api('collections')
  const rows=[]
  for(const [i,folder] of folders.entries()){
    progress(i+1,folders.length)
    for await(const batch of pages(cursor=>api('list',{id:folder.id,cursor}))){
      for(const row of batch)if(webURL(row.url))rows.push(row)
    }
  }
  return {folders,rows,time:Date.now()}
}

export function localLibrary({folders,rows}){
  const names=new Map(folders.map(f=>[f.id,f.name]))
  const tags=[...new Set(rows.flatMap(r=>r.tags).filter(Boolean))].sort((a,b)=>a.localeCompare(b))
    .map((name,i)=>({name,id:i+1}))
  return async (op,{id,query,tagId,tagName,cursor=0}={})=>{
    if(op==='collections')return folders
    if(op==='detail'){
      const row=rows.find(r=>r.id===id)
      check(row,'Bookmark is not in the local library.')
      return detail(row)
    }
    if(op==='tags')return {rows:tags,next:null}
    check(op==='list','Reconnect to access this operation.')
    const q=query?.trim().toLowerCase()
    const matches=rows.filter(r=>q ?
      [r.name,r.url,r.description,names.get(r.collectionId),...r.tags].some(s=>s?.toLowerCase().includes(q)) :
      tagName || tagId ? r.tags.includes(tagName || tags[tagId-1]?.name) : r.collectionId===id)
    return {rows:matches.slice(cursor,cursor+60),next:matches.length>cursor+60 ? cursor+60 : null}
  }
}


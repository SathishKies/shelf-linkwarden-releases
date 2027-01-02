import type {Row,Snapshot} from './journal.js'
import type {client} from './api.js'
type API=ReturnType<typeof client>
type Reader={
  (op:'collections'):ReturnType<API['collections']>
  (op:'list',params:Parameters<API['list']>[0]):ReturnType<API['list']>
}
import {localIndex} from './library.js'
import {detail} from './journal.js'
import {check, pages, webURL,validId} from './core.js'

// Build in memory. A failed page must never replace the previous snapshot.
export async function download(api:Reader, progress:(done:number,total:number)=>void):Promise<Snapshot> {
  const folders=await api('collections')
  const rows:Row[]=[]
  for(const [i,folder] of folders.entries()){
    progress(i+1,folders.length)
    for await(const batch of pages(cursor=>api('list',{id:folder.id,cursor}))){
      for(const row of batch)if(row.url && webURL(row.url)){
        check(validId(row.collectionId))
        rows.push({...row,url:row.url,collectionId:row.collectionId})
      }
    }
  }
  return {folders,rows,time:Date.now()}
}

export function localLibrary({folders,rows}:Snapshot){
  const {list,tags}=localIndex(folders,rows)
  return async (op:string,filter:Parameters<typeof list>[0]={})=>{
    if(op==='collections')return folders
    if(op==='detail'){
      const row=rows.find(r=>r.id===filter.id)
      check(row,'Bookmark is not in the local library.')
      return detail(row)
    }
    if(op==='tags')return {rows:tags,next:null}
    check(op==='list','Reconnect to access this operation.')
    return list(filter)
  }
}

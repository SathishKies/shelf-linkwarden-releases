import type {Bookmark,Collection,Page} from './models.js'

const pageSize=60

// Build once per cached overview. The server is still authoritative for edits.
function byCollection<T extends Bookmark>(rows:readonly T[]){
  const groups=new Map<number,T[]>()
  for(const link of rows){
    const group=groups.get(link.collectionId)
    if(group)group.push(link)
    else groups.set(link.collectionId,[link])
  }
  return groups
}

export function previewRead<T extends Bookmark>(copy:{rows:readonly T[]}){
  const groups=byCollection(copy.rows)
  return async function*({id}:{id:number}){
    const rows=groups.get(id) ?? []
    for(let i=0;i<rows.length;i+=pageSize)yield rows.slice(i,i+pageSize)
  }
}

// Stop yielding as soon as another query or navigation supersedes this one.
export async function* insidePages<T extends Bookmark>(
  batches:AsyncIterable<readonly T[]>,query:string,active:()=>boolean
){
  const term=query.toLowerCase()
  let matches:T[]=[]
  for await(const rows of batches){
    if(!active())return
    for(const link of rows){
      const fields=[link.name,link.description,link.url,...link.tags??[]]
      if(fields.some(field=>field?.toLowerCase().includes(term)))matches.push(link)
      if(matches.length===pageSize){
        yield matches
        if(!active())return
        matches=[]
      }
    }
  }
  if(matches.length && active())yield matches
}

interface Filter {
  id?:number
  query?:string
  tagId?:number
  tagName?:string
  cursor?:number
}

// Never cache across snapshots. A staged write creates a new library instance.
export function localIndex<T extends Bookmark>(folders:readonly Collection[],rows:readonly T[]){
  const groups=byCollection(rows)
  const names=new Map(folders.map(f=>[f.id,f.name]))
  const tags=[...new Set(rows.flatMap(r=>r.tags??[]).filter(Boolean))]
    .sort((a,b)=>a.localeCompare(b)).map((name,i)=>({name,id:i+1}))
  function list({id,query,tagId,tagName,cursor=0}:Filter):Page<T>{
    const q=query?.trim().toLowerCase()
    const tag=tagName || (tagId ? tags[tagId-1]?.name : undefined)
    let matches:readonly T[]
    if(q){
      matches=rows.filter(r=>[r.name,r.url,r.description,names.get(r.collectionId),...r.tags??[]]
        .some(field=>field?.toLowerCase().includes(q)))
    }else if(tagName||tagId){
      matches=tag ? rows.filter(r=>r.tags?.includes(tag)) : []
    }else{
      matches=id===undefined ? [] : groups.get(id)??[]
    }
    const end=cursor+pageSize
    return {rows:matches.slice(cursor,end),next:matches.length>end ? end : null}
  }
  return {tags,list}
}

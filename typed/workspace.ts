import type {BrowserTab,Collection,Bookmark} from './models.js'
import {webURL} from './core.js'

export interface LayoutFlags {
  sort?: 'server'|'reverse'|'alpha'|'desc'|'date'|'old'|'custom'|'star'
  order?: readonly number[]
  [key: `star${number}`]: boolean | undefined
}
export function arrange<T extends Collection>(folders:readonly T[],flags:LayoutFlags,starred=false){
  const order=new Map((flags.order||[]).map((id,i)=>[id,i]))
  const result=folders.filter(f=>!starred||flags[`star${f.id}`])
  switch(flags.sort){
    case 'reverse':return result.reverse()
    case 'alpha':case 'desc':return result.sort((a,b)=>(flags.sort==='alpha'?1:-1)*a.name.localeCompare(b.name,undefined,{numeric:true}))
    case 'date':case 'old':{
      const direction=flags.sort==='date'?-1:1
      const key=(f:Collection)=>direction*Date.parse(f.createdAt??'')||Infinity
      return result.sort((a,b)=>key(a)-key(b))
    }
    case 'custom':return result.sort((a,b)=>(order.get(a.id)??Infinity)-(order.get(b.id)??Infinity))
    case 'star':return result.sort((a,b)=>Number(!!flags[`star${b.id}`])-Number(!!flags[`star${a.id}`]))
    default:return result
  }
}

export function repeats<T extends Pick<Bookmark,'id'|'url'>>(rows:readonly T[]){
  const urls=new Map<string,T[]>(),seen=new Set<number>()
  for(const link of rows){
    if(!webURL(link.url)||seen.has(link.id))continue
    seen.add(link.id)
    const group=urls.get(link.url)
    if(group)group.push(link)
    else urls.set(link.url,[link])
  }
  return [...urls.values()].filter(group=>group.length>1)
}

export function groupTabs<T extends BrowserTab>(tabs:readonly T[],current:number){
  const windows=new Map<number,T[]>()
  for(const t of tabs){
    if(t.incognito||t.windowId===undefined||!Number.isInteger(t.windowId))continue
    const group=windows.get(t.windowId)
    if(group)group.push(t)
    else windows.set(t.windowId,[t])
  }
  return [...windows].sort(([a],[b])=>Number(b===current)-Number(a===current)||a-b)
}

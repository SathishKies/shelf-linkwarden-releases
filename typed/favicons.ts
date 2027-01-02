import {fetchIcon} from './icons.js'
export {fetchIcon}
import {webURL,check} from './core.js'
const DAY=86400000
const prefix='shelf-icons-'
const inflight=new Map<string,Promise<string>>()

export async function clearIcons() {
  if (!globalThis.caches) return
  const names=await caches.keys()
  await Promise.all(names.filter(n=>n.startsWith(prefix)).map(n=>caches.delete(n)))
}

export async function refreshCached(cache:Cache,key:string,load:()=>Promise<string>,now=Date.now()) {
  const old=await cache.match(key)
  const value=old ? await old.json() : null
  if(value && value.until>now && value.until-now<=DAY) return value.src
  let src:string,until=now+DAY
  try {src=await load()}
  catch {src=value?.src || '';until=now+3600000}
  try {
    await cache.put(key,Response.json({src,until}))
    const keys=await cache.keys()
    if(keys.length>400) await Promise.all(keys.slice(0,-400).map(k=>cache.delete(k)))
  } catch { /* quota pressure must not prevent displaying the image */ }
  return src
}

export async function favicon(account:import('./vault.js').Account,origin:string,cachedOnly=false) {
  check(webURL(origin) && new URL(origin).origin===origin,'Invalid website origin.')
  const identity=account.key+'|'+origin
  if(inflight.has(identity)) return inflight.get(identity)!
  const task=(async()=>{
    const get=()=>fetchIcon(account,origin)
    if(!globalThis.caches) return cachedOnly?'':get()
    const cache=await caches.open(prefix+account.key)
    const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(origin))
    // Synthetic cache key only. No request goes to this hostname.
    const key='https://shelf.invalid/'+Array.from(new Uint8Array(digest)).join('-')
    if(cachedOnly)return (await (await cache.match(key))?.json())?.src || ''
    return refreshCached(cache,key,get)
  })()
  inflight.set(identity,task)
  try{return await task}finally{inflight.delete(identity)}
}

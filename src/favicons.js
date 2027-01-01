import {webURL,check} from './core.js'
const DAY=86400000, LIMIT=192*1024
const prefix='shelf-icons-'
const inflight=new Map()

export async function clearIcons() {
  if (!globalThis.caches) return
  const names=await caches.keys()
  await Promise.all(names.filter(n=>n.startsWith(prefix)).map(n=>caches.delete(n)))
}

export async function fetchIcon(account,origin,transport=fetch) {
  // Send only scheme + host to the configured instance. No credentialed redirects.
  check(webURL(origin) && new URL(origin).origin===origin,'Invalid website origin.')
  const get=url=>transport(account.base+'/api/v1/getFavicon?url='+encodeURIComponent(url),{
    credentials:'omit',redirect:'manual',cache:'no-store',referrerPolicy:'no-referrer',
    headers:{Authorization:'Bearer '+account.token,Accept:'image/*'},signal:AbortSignal.timeout(9000)
  })
  let res=await get(origin)
  // Some releases canonicalize the target with a trailing slash. Construct
  // the second request locally rather than forwarding a token to Location.
  if(res.type==='opaqueredirect' || res.status===308) res=await get(origin+'/')
  if(res.status===204) return ''
  const type=res.headers.get('content-type')?.split(';')[0].trim().toLowerCase()
  check(res.ok && /^image\/(png|x-icon|vnd.microsoft.icon|webp|gif|jpeg|ico|svg\+xml)$/.test(type) &&
    Number(res.headers.get('content-length') || 0)<=LIMIT,'No usable icon.')
  const reader=res.body.getReader()
  let raw=''
  for (;;) {
    const {done,value}=await reader.read()
    if(done) break
    if(raw.length+value.length>LIMIT) {await reader.cancel();throw Error('Image too large')}
    for(let i=0;i<value.length;i+=8192) raw+=String.fromCharCode(...value.subarray(i,i+8192))
  }
  return raw ? 'data:'+type+';base64,'+btoa(raw) : ''
}

export async function refreshCached(cache,key,load,now=Date.now()) {
  const old=await cache.match(key)
  const value=old ? await old.json() : null
  if(value && value.until>now && value.until-now<=DAY) return value.src
  let src,until=now+DAY
  try {src=await load()}
  catch {src=value?.src || '';until=now+3600000}
  try {
    await cache.put(key,Response.json({src,until}))
    const keys=await cache.keys()
    if(keys.length>400) await Promise.all(keys.slice(0,-400).map(k=>cache.delete(k)))
  } catch { /* quota pressure must not prevent displaying the image */ }
  return src
}

export async function favicon(account,origin,cachedOnly=false) {
  check(webURL(origin) && new URL(origin).origin===origin,'Invalid website origin.')
  const identity=account.key+'|'+origin
  if(inflight.has(identity)) return inflight.get(identity)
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

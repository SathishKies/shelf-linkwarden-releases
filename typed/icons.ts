import type {Account} from './vault.js'
import {webURL,check} from './core.js'
const LIMIT=192*1024
export async function fetchIcon(account:Account,origin:string,transport=fetch) {
  // Send only scheme + host to the configured instance. No credentialed redirects.
  check(webURL(origin) && new URL(origin).origin===origin,'Invalid website origin.')
  const get=(url:string)=>transport(account.base+'/api/v1/getFavicon?url='+encodeURIComponent(url),{
    credentials:'omit',redirect:'manual',cache:'no-store',referrerPolicy:'no-referrer',
    headers:{Authorization:'Bearer '+account.token,Accept:'image/*'},signal:AbortSignal.timeout(9000)
  })
  let res=await get(origin)
  // Some releases canonicalize the target with a trailing slash. Construct
  // the second request locally rather than forwarding a token to Location.
  if(res.type==='opaqueredirect' || res.status===308) res=await get(origin+'/')
  if(res.status===204) return ''
  return imageData(res)
}

export async function imageData(res:Response,limit=LIMIT){
  const type=res.headers.get('content-type')?.split(';')[0].trim().toLowerCase()
  check(res.ok && type && res.body && /^image\/(png|x-icon|vnd.microsoft.icon|webp|gif|jpeg|jpg|ico|svg\+xml)$/.test(type) &&
    Number(res.headers.get('content-length') || 0)<=limit,'No usable icon.')
  const reader=res.body.getReader()
  let raw=''
  for (;;) {
    const {done,value}=await reader.read()
    if(done) break
    if(raw.length+value.length>limit) {await reader.cancel();throw Error('Image too large')}
    for(let i=0;i<value.length;i+=8192) raw+=String.fromCharCode(...value.subarray(i,i+8192))
  }
  return raw ? 'data:'+type+';base64,'+btoa(raw) : ''
}

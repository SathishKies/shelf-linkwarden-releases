import {baseURL,check,fields,validId} from './core.js'
import {imageData} from './icons.js'
import type {Account} from './vault.js'

export async function loadProfile({base,token}:Account,transport=fetch){
  const get=(path:string)=>transport(baseURL(base)+'/api/v1/'+path,{
    headers:{Authorization:'Bearer '+token},credentials:'omit',referrerPolicy:'no-referrer',
    redirect:'error',cache:'no-store',signal:AbortSignal.timeout(8000)
  })
  const res=await get('users/me')
  check(res.ok)
  const user=fields(fields(await res.json()).response)
  check(validId(user.id))
  const value=[user.name,user.username].find((s):s is string=>typeof s==='string' && !!s.trim())
  const name=value?.trim().slice(0,120) || 'My account'
  // Ignore external OAuth image URLs. Only use the configured server's avatar endpoint.
  let avatar=''
  try{
    const image=await get('avatar/'+user.id)
    if(/^image\/(jpeg|jpg|png|webp|gif)(;|$)/i.test(image.headers.get('content-type')||''))
      avatar=await imageData(image,1024*1024)
  }catch{ /* Initials remain available without a photo. */ }
  return {name,avatar}
}

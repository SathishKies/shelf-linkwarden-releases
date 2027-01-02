import type {Credentials} from './models.js'
import {baseURL,check,Problem} from './core.js'

// Linkwarden 2.18 app sessions are independent of website cookies and API keys.
function request(base:string,options:RequestInit,timeout:number){
  return fetch(baseURL(base)+'/api/v1/session',{
    ...options,credentials:'omit',referrerPolicy:'no-referrer',redirect:'error',
    cache:'no-store',signal:AbortSignal.timeout(timeout)
  })
}
export async function signIn(base:string,{username,password,code}:Credentials):Promise<string>{
  check(typeof username==='string' && username.trim().length>=3 && username.trim().length<=50,
    'Enter your Linkwarden username or email (3–50 characters).')
  check(typeof password==='string' && password.length>=8,'Enter your Linkwarden password (at least 8 characters).')
  check(!code || typeof code==='string' && code.trim().length<=20,'Check your verification code.')
  const body:Credentials & {sessionName:string}={username:username.trim(),password,sessionName:'Shelf for Linkwarden'}
  if(code?.trim())body.code=code.trim()
  let res
  try{
    res=await request(base,{method:'POST',headers:{Accept:'application/json','Content-Type':'application/json'},
      body:JSON.stringify(body)},20000)
  }catch{
    throw new Problem('Could not reach Linkwarden. Check the server URL, TLS and network connection.')
  }
  const response:unknown=await res.json().catch(()=>null)
  const data=response && typeof response==='object' ? response : {}
  const codeFromServer='code' in data ? data.code : undefined
  const value='response' in data ? data.response : undefined
  if(!res.ok){
    if(res.status===429){
      const retry=res.headers.get('Retry-After') ?? ''
      throw new Problem('Too many attempts. '+(/^\d{1,6}$/.test(retry)?'Try again in '+retry+' seconds.':'Wait before trying again.'))
    }
    if(codeFromServer==='EMAIL_NOT_VERIFIED'||codeFromServer==='INVALID_VERIFICATION_CODE'){
      const error=new Problem(codeFromServer==='EMAIL_NOT_VERIFIED'?
        'Check your email for a verification code.':'The verification code is invalid or expired. Try again.')
      throw Object.assign(error,{verification:true})
    }
    if(value==='Login with credentials is disabled.')
      throw new Problem('Password sign-in is disabled on this server. Use an access token.')
    if(res.status===404 || res.status===405)
      throw new Problem('Session API unavailable. Check the server URL or use an access token.')
    if([400,401].includes(res.status))
      throw new Problem('Sign-in failed. Check your username and password. Email sign-in requires email support on the server.')
    throw new Problem('Sign-in failed (HTTP '+res.status+'). Check Linkwarden and your proxy.')
  }
  const token=value && typeof value==='object' && 'token' in value ? value.token : undefined
  check(typeof token==='string' && /^[!-~]+$/.test(token),'Invalid session response. Check your server version or use an access token.')
  return token
}

// Only report success when the instance confirms revocation.
export async function revokeSession({base,token}:{base:string,token:string}):Promise<boolean>{
  try{
    const res=await request(base,{method:'DELETE',headers:{Accept:'application/json',Authorization:'Bearer '+token}},7000)
    return res.ok && (await res.json()).response==='Session revoked.'
  }catch{return false}
}

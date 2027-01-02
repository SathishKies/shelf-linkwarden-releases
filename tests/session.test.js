import test from 'node:test'
import assert from 'node:assert/strict'
import {signIn,revokeSession} from '../src/lib/session.js'
import {seal,unlock} from '../src/vault.js'

const base='https://home.test/lw'
const auth={username:'  example  ',password:'  keep spaces  ',code:' 012345 '}
test('session exchange keeps server prefix, password whitespace and leading zeroes',async t=>{
  const requests=[]
  t.mock.method(globalThis,'fetch',async(url,init)=>{
    requests.push({url,...init})
    return Response.json({response:init.method==='POST'?{token:'device-value'}:'Session revoked.'})
  })
  const token=await signIn(base+'/',auth)
  assert.equal(token,'device-value')
  assert.ok(await revokeSession({base,token}))
  const [post,del]=requests
  for(const request of requests){
    assert.equal(request.url,base+'/api/v1/session')
    assert.equal(request.credentials,'omit')
    assert.equal(request.redirect,'error')
    assert.equal(request.cache,'no-store')
    assert.equal(request.referrerPolicy,'no-referrer')
  }
  assert.deepEqual(JSON.parse(post.body),{sessionName:'Shelf for Linkwarden',username:'example',password:auth.password,code:'012345'})
  assert.equal(post.headers.Authorization,undefined)
  assert.equal(del.method,'DELETE')
  assert.equal(del.headers.Authorization,'Bearer device-value')
  assert.equal(del.body,undefined)
})
test('no credentials sent to insecure or malformed servers',async t=>{
  const request=t.mock.method(globalThis,'fetch',async()=>Response.json({}))
  for(const url of ['http://home.test','https://name@home.test','https://home.test/api/v1','https://home.test?redirect=1'])
    await assert.rejects(signIn(url,auth))
  assert.equal(request.mock.callCount(),0)
})
test('credential errors never reflect private error bodies or silently retry',async t=>{
  let reply
  const request=t.mock.method(globalThis,'fetch',async()=>reply)
  for(const [status,code,pattern,verification] of [
    [401,'EMAIL_NOT_VERIFIED',/Check your email/,true],
    [400,'INVALID_VERIFICATION_CODE',/code is invalid/,true],
    [400,'INVALID_CREDENTIALS',/Sign-in failed/],
    [429,'TOO_MANY_ATTEMPTS',/30 seconds/],
    [404,null,/Session API/],[200,null,/Invalid session/]
  ]){
    reply=Response.json({code,response:'private data'},{status,headers:{'Retry-After':'30'}})
    await assert.rejects(signIn(base,auth),e=>pattern.test(e.message)&&!e.message.includes('private')&&e.verification===verification)
  }
  reply=Response.json({response:'Login with credentials is disabled.'},{status:400})
  await assert.rejects(signIn(base,auth),/disabled/)
  assert.equal(request.mock.callCount(),7)
})
test('device session identity survives vault persistence and cannot be changed',async()=>{
  const account={base,token:'device-value',key:'generation',device:true}
  const stored=structuredClone(await seal(account))
  assert.deepEqual(await unlock(stored),account)
  assert.equal(stored.token,undefined)
  await assert.rejects(unlock({...stored,device:false}),/unlock/)
})
test('unconfirmed sign-out is reported even for a proxy success page',async t=>{
  t.mock.method(globalThis,'fetch',async()=>new Response('<html>Login</html>'))
  assert.equal(await revokeSession({base,token:'device'}),false)
})

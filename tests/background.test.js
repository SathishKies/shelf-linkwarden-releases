import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,existsSync} from 'node:fs'
for (const target of ['chrome','firefox']) test(target+' packaged entry points',()=>{
  const dir='dist/'+target+'/'
  const m=JSON.parse(readFileSync(dir+'manifest.json'))
  assert.deepEqual(m.permissions,['storage','tabs','alarms',...(target==='chrome'?['favicon','sidePanel']:[])])
  const config=existsSync('firefox-release.json')?JSON.parse(readFileSync('firefox-release.json')):{}
  assert.equal(m.version,config.version??'1.11.0')
  assert.equal(m.browser_specific_settings?.gecko?.update_url,target==='firefox'?config.update_url:undefined)
  assert.deepEqual(m.icons,m.action.default_icon)
  for(const size of [16,32,48,128]){
    const png=readFileSync(dir+m.icons[size])
    assert.equal(png.readUInt32BE(16),size)
    assert.equal(png.readUInt32BE(20),size)
  }
  if (target==='firefox') assert.equal(m.browser_specific_settings.gecko.strict_min_version,'140.0')
  for(const file of [m.action.default_popup,m.chrome_url_overrides.newtab,m.options_ui.page,
    m.background.service_worker ?? m.background.scripts[0]]) assert.ok(existsSync(dir+file))
})
test('worker access boundaries and session invalidation',async()=>{
  const stored=database()
  const store=()=>({data:{},get(k){return {[k]:this.data[k]}},set(o){Object.assign(this.data,o)},remove(k){delete this.data[k]}})
  const local=store(),session=store()
  let listener,access=true,requests=0
  const getURL=p=>'chrome-extension://id/'+p
  globalThis.chrome={storage:{local,session},permissions:{contains:()=>access,remove:()=>true},
    runtime:{id:'id',getURL,onMessage:{addListener:fn=>listener=fn}}}
  globalThis.fetch=async()=>{requests++;return Response.json({response:[]})}
  await import('../src/background.js')
  const send=(name,m)=>new Promise(resolve=>listener(m,{id:'id',url:getURL(name+'.html')},resolve))
  const connect={op:'connect',base:'https://home.test',token:'test-secret'}
  assert.ok((await send('unknown',connect)).error)
  assert.ok((await send('board',connect)).error)
  assert.equal((await send('options',connect)).value,true)
  const state=(await send('board',{op:'status'})).value
  assert.equal(state.token,undefined)
  assert.deepEqual(local.data,{base:connect.base})
  await send('options',{...connect,base:'https://other.test'})
  assert.match((await send('board',{op:'collections',key:state.key})).error,/changed/)
  const key=session.data.account.key
  const copy={folders:[],rows:[],time:1}
  session.set({offlineCopy:copy})
  assert.deepEqual((await send('board',{op:'snapshot',key})).value,copy)
  assert.deepEqual(session.data.offlineCopy,copy)
  assert.equal(local.data.offlineCopy,undefined)
  assert.match((await send('board',{op:'snapshot',key:state.key})).error,/changed/)
  access=false
  assert.match((await send('board',{op:'collections',key:session.data.account.key})).error,/access/)
  assert.equal(requests,2)
  await send('options',{op:'clear'})
  assert.deepEqual(session.data,{})
  access=true
  const remember={...connect,remember:true}
  assert.equal((await send('options',remember)).value,true)
  assert.deepEqual(session.data,{})
  assert.deepEqual(local.data,{base:connect.base})
  assert.ok(stored().ciphertext)
  assert.equal(stored().token,undefined)
  const before=(await send('board',{op:'status'})).value
  assert.equal(before.remember,true)
  // New worker instance with no in-memory state.
  session.data={}
  await import('../src/background.js?restart')
  const after=(await send('board',{op:'status'})).value
  assert.deepEqual(before,after)
  local.set({offlineCopy:copy})
  assert.deepEqual(local.data.offlineCopy,copy)
  assert.deepEqual((await send('popup',{op:'snapshot',key:after.key})).value,copy)
  const list={op:'collections',key:after.key}
  globalThis.fetch=async()=>{throw Error('offline')}
  assert.equal((await send('board',list)).network,true)
  globalThis.fetch=async(url,options)=>{
    assert.equal(options.headers.Authorization,'Bearer test-secret')
    return Response.json({response:[]})
  }
  assert.deepEqual((await send('board',list)).value,[])
  globalThis.fetch=async()=>new Response(null,{status:503})
  assert.match((await send('board',list)).error,/503/)
  assert.ok(stored())
  globalThis.fetch=async()=>new Response(null,{status:401})
  assert.match((await send('options',{...remember,token:'rejected'})).error,/401/)
  assert.equal((await send('board',{op:'status'})).value.key,before.key)
  assert.match((await send('board',list)).error,/401/)
  assert.equal(stored(),undefined)
  assert.equal(local.data.offlineCopy,undefined)
  globalThis.fetch=async()=>Response.json({response:[]})
  await send('options',remember)
  const current=(await send('board',{op:'status'})).value
  let finish
  const pending=new Promise(resolve=>{finish=resolve})
  let started
  const ready=new Promise(resolve=>{started=resolve})
  globalThis.fetch=()=>{started();return pending}
  const previous=send('board',{op:'collections',key:current.key})
  await ready
  globalThis.fetch=async()=>Response.json({response:[]})
  await send('options',{...remember,token:'replacement'})
  finish(new Response(null,{status:401}))
  assert.match((await previous).error,/401/)
  assert.ok(stored())
  await send('options',connect)
  assert.equal(stored(),undefined)
  assert.ok(session.data.account)
  await send('options',remember)
  await send('options',{op:'clear'})
  assert.equal(stored(),undefined)
  assert.deepEqual(local.data,{})
  assert.deepEqual(session.data,{})
})

// Structured cloning is real. Only the database transaction/events are simulated.
function database() {
  let saved
  globalThis.indexedDB={open(){
    const request={result:{
      close(){},
      transaction(){
        const tx={objectStore:()=>({
          get:()=>({result:structuredClone(saved)}),
          put:x=>{saved=structuredClone(x);return {}},
          clear:()=>{saved=undefined;return {}}
        })}
        queueMicrotask(()=>tx.oncomplete())
        return tx
      }
    }}
    queueMicrotask(()=>request.onsuccess())
    return request
  }}
  return ()=>saved
}

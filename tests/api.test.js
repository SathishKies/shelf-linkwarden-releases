import test from 'node:test'
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {client} from '../src/api.js'
const account={base:'https://example.org/app/',token:'fixture-secret'}
const item={url:'https://test.org/',name:'Test'}
const response = value => async()=>Response.json({response:value})
test('real loopback HTTP, prefix, auth, collection, save, search and cursor',async t=>{
  const seen=[]
  const server=createServer(async(req,res)=>{
    let raw=''
    for await(const part of req) raw+=part
    seen.push([req.method,req.url,req.headers.authorization,raw && JSON.parse(raw)])
    const c = {id:7,name:'Work'}
    const link = {...item,id:9,collectionId:7}
    res.setHeader('Content-Type','application/json')
    res.end(JSON.stringify({response:req.url.endsWith('/collections') ?
      (raw ? c : [c]) : raw ? link : [link],nextCursor:null}))
  })
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
  t.after(()=>server.close())
  const api=client({...account,base:'http://127.0.0.1:'+server.address().port+'/app/'})
  assert.equal((await api.collections())[0].id,7)
  assert.equal((await api.create('Work')).id,7)
  assert.equal(await api.add({id:7,item,tags:[{name:'dev'}]}),9)
  assert.equal((await api.list({id:7,cursor:2})).rows[0].url,item.url)
  assert.equal((await api.list({query:'x & #'})).next,null)
  assert.ok(seen.every(x=>x[2]==='Bearer fixture-secret'))
  assert.deepEqual(seen.map(x=>x[1]),['collections','collections','links','search?collectionId=7&sort=4&cursor=2',
    'search?searchQueryString=x+%26+%23'].map(s=>'/app/api/v1/'+s))
  assert.deepEqual(seen[2][3],{...item,type:'url',collection:{id:7},tags:[{name:'dev'}]})
})
for(const code of [400,401,403,404,409,429,502]) test('safe HTTP '+code,async()=>{
  let calls=0
  const api=client(account,async(url,opts)=>{
    calls++
    assert.equal(opts.redirect,'error')
    assert.equal(opts.credentials,'omit')
    return new Response(account.token,{status:code,headers:{'Retry-After':'17'}})
  })
  await assert.rejects(api.collections(),e=>e.message.includes(String(code)) &&
    !e.message.includes(account.token) && (code!==429 || e.message.includes('17 s')))
  assert.equal(calls,1)
})
test('invalid JSON, wrong schema and ignored collection filter fail closed',async()=>{
  await assert.rejects(client(account,async()=>new Response('<html>')).collections(),/JSON/)
  await assert.rejects(client(account,response({})).collections(),/Unexpected/)
  await assert.rejects(client(account,response([{id:4,collectionId:8}])).list({id:7}),/mismatch/)
})
test('transport and timeout failures are sanitized',async()=>{
  await assert.rejects(client(account,async()=>{throw Error(account.token)}).collections(),/Cannot reach/)
  await assert.rejects(client(account,async(_,opts)=>{
    await new Promise(resolve=>setTimeout(resolve,15))
    opts.signal.throwIfAborted()
  },2).collections(),/timed out/)
})
test('malicious URL never sent',async()=>{
  let calls=0
  await assert.rejects(client(account,async()=>calls++).add({id:1,item:{...item,url:'data:,x'},tags:[]}),/Invalid/)
  assert.equal(calls,0)
})
test('server duplicate wording is recognized without echoing details',async()=>{
  const api=client(account,async()=>Response.json({response:'Already exists '+account.token},{status:400}))
  await assert.rejects(api.create('Work'),e=>e.message.includes('duplicate') && !e.message.includes(account.token))
})

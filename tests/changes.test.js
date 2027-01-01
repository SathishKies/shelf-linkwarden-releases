import {test} from 'node:test'
import assert from 'node:assert/strict'
import {client} from '../src/api.js'
import {linkPage,libraryPages} from '../src/links.js'
import {fetchIcon,refreshCached} from '../src/favicons.js'
import {collectionIcon} from '../src/collection-icon.js'
import {watchTabs} from '../src/live.js'
import {readFileSync} from 'node:fs'
const account={base:'https://server.example/lw',token:'fixture-only'}
const bookmark={id:3,url:'https://example.org/',name:'Book',tags:[{id:7,name:'dev'}],
  collectionId:2,collection:{id:2},description:'A note',updatedAt:'today',icon:'Book'}
const folder={id:4,ownerId:2,name:'Resources',icon:'Globe',color:'#ef4455',iconWeight:'bold'}
test('search accepts nested envelopes, numeric IDs, document wrappers, tags and cursors',()=>{
  for (const payload of [[bookmark],{response:[bookmark]},{response:{links:[bookmark]}},
    {response:{data:{items:[bookmark]}}},{results:[{link:bookmark}]},
    {response:{hits:[{document:{...bookmark,id:'3',tags:['dev']}}]}}]) {
    const row=linkPage(payload).rows[0]
    assert.equal(row.id,3)
    assert.deepEqual(row.tags,['dev'])
  }
  assert.equal(linkPage({response:{data:[bookmark],pagination:{nextCursor:'x'}}}).next,'x')
  assert.throws(()=>linkPage({collections:[folder]}))
})
test('unknown search response scans authenticated collection pages and filters locally',async()=>{
  const seen=[]
  const c=client(account,async url=>{
    const u=new URL(url)
    seen.push(u.pathname)
    if(u.searchParams.has('searchQueryString'))return Response.json({response:{unknown:true}})
    return Response.json({response:u.searchParams.has('cursor')?[bookmark]:[{...bookmark,id:9,tags:[]}],
      nextCursor:u.searchParams.has('cursor') ? null : 9})
  })
  const rows=[]
  for await(const part of libraryPages((_,p)=>c.list(p),{query:'DEV'},[{id:2,name:'Library'}],()=>{})) rows.push(...part)
  assert.deepEqual(rows.map(x=>x.id),[3])
  assert.equal(seen.length,3)
})
test('empty search does not scan the entire server, 401 and 429 do not fall back',async()=>{
  for(const status of [200,401,429]){
    let calls=0
    const c=client(account,async()=>{calls++;return Response.json({response:[]},{status})})
    const task=libraryPages((_,p)=>c.list(p),{query:'x'},[folder],()=>{}).next()
    if(status===200)assert.ok((await task).done)
    else await assert.rejects(task,new RegExp(String(status)))
    assert.equal(calls,1)
  }
})
function server(){
  const writes=[]
  const state={link:structuredClone(bookmark),folder:structuredClone(folder)}
  const c=client(account,async(url,opts)=>{
    if(url.endsWith('/collections/4')) return Response.json({response:state.folder})
    assert.ok(url.endsWith('/links/3'))
    if(opts.method==='PUT'){
      state.link=JSON.parse(opts.body)
      writes.push(state.link)
    }
    return Response.json({response:state.link})
  })
  return {state,writes,c}
}
test('move uses one PUT with full destination and preserves tags and fields',async()=>{
  const {c,writes}=server()
  await c.update({id:3,target:4})
  assert.deepEqual(writes,[{...bookmark,collectionId:4,collection:folder}])
})
test('editing preserves tag IDs, supports new tags, and rejects stale edits',async()=>{
  const {c,writes}=server(),expected=await c.detail(3)
  const patch={name:'Revised',url:'https://example.org/new',description:'Changed',tags:['dev','new']}
  await c.update({id:3,target:4,expected,patch})
  assert.deepEqual(writes[0].tags,[...bookmark.tags,{name:'new'}])
  assert.equal(writes[0].name,'Revised')
  await assert.rejects(c.update({id:3,target:4,expected,patch}),/changed elsewhere/)
  assert.equal(writes.length,1)
})
test('no writes on unsafe URLs, missing metadata or unapproved public moves',async()=>{
  const {c,state,writes}=server()
  await assert.rejects(c.update({id:3,target:4,patch:{...bookmark,url:'javascript:alert(1)'}}))
  state.folder.isPublic=true
  await assert.rejects(c.update({id:3,target:4}),/Public/)
  delete state.link.tags
  await assert.rejects(c.update({id:3,target:4,publicApproved:true}),/details/)
  assert.equal(writes.length,0)
})
test('favicon request goes only to the instance with origin, rejects HTML and oversized bodies',async()=>{
  const src=await fetchIcon(account,'https://example.org',async(url,opts)=>{
    assert.equal(url,'https://server.example/lw/api/v1/getFavicon?url=https%3A%2F%2Fexample.org')
    assert.equal(opts.redirect,'manual')
    assert.equal(opts.credentials,'omit')
    return new Response(readFileSync('src/icons/16.png'),{headers:{'Content-Type':'image/png'}})
  })
  assert.match(src,/^data:image\/png;base64,/)
  for(const [type,size] of [['text/html',1],['image/png',200000]]){
    await assert.rejects(fetchIcon(account,'https://example.org',async()=>new Response(new Uint8Array(size),{headers:{'Content-Type':type}})))
  }
})
test('24h icon cache revalidates and serves stale on network errors',async()=>{
  const db=new Map()
  const cache={match:k=>db.get(k)?.clone(),put:(k,v)=>db.set(k,v),keys:()=>[...db.keys()]}
  let calls=0
  const run=t=>refreshCached(cache,'host',()=>String(++calls),t)
  assert.equal(await run(0),'1')
  assert.equal(await run(86399999),'1')
  assert.equal(await run(86400000),'2')
  assert.equal(await refreshCached(cache,'host',()=>{throw Error()},172800000),'2')
  assert.equal(await run(172800001),'2')
})
test('Phosphor shapes, weights, missing icons and unsafe inputs',async()=>{
  const src=decodeURIComponent((await collectionIcon(folder)).src)
  assert.match(src,/#ef4455/)
  assert.match(src,/256 256/)
  assert.notEqual(src,decodeURIComponent((await collectionIcon({...folder,iconWeight:'fill'})).src))
  for(const icon of ['PhGithubLogo','ph-address-book','DiscordLogoIcon','TreePalm'])
    assert.match((await collectionIcon({icon})).src,/^data:image/)
  for(const icon of ['',null,'NoSuchIcon','<img src=x>'])
    assert.equal((await collectionIcon({icon})).src,'icons/linkwarden.svg')
})
test('tab events coalesce, re-read URLs and unsubscribe cleanly',async()=>{
  const tabs={},seen=[],listeners={}
  for (const name of ['onCreated','onUpdated','onRemoved','onAttached','onDetached','onMoved','onReplaced','onActivated'])
    tabs[name]={addListener:fn=>listeners[name]=fn,removeListener:()=>delete listeners[name]}
  tabs.query=async()=>[{url:'https://new.test/'}]
  const stop=watchTabs({tabs,runtime:{getURL:x=>x}},s=>seen.push(s),()=>false,assert.fail,2)
  listeners.onCreated()
  listeners.onUpdated(1,{title:'change'})
  listeners.onMoved()
  await new Promise(r=>setTimeout(r,20))
  assert.equal(seen.length,1)
  assert.equal(seen[0].items[0].url,'https://new.test/')
  tabs.query=async()=>[]
  listeners.onRemoved()
  await new Promise(r=>setTimeout(r,20))
  assert.equal(seen[1].items.length,0)
  stop()
  assert.equal(Object.keys(listeners).length,0)
})
test('icon canonicalization does not follow a foreign Location header',async()=>{
  const calls=[]
  await fetchIcon(account,'https://example.org',async url=>{
    calls.push(url)
    return calls.length===1 ? new Response(null,{status:308,headers:{Location:'https://other.invalid/'}}) :
      new Response(null,{status:204})
  })
  assert.equal(calls.length,2)
  assert.ok(calls.every(url=>url.startsWith(account.base+'/api/v1/getFavicon?url=')))
})

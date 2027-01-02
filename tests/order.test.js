import test from 'node:test'
import assert from 'node:assert/strict'
import {placement,verifyPrefix,tagPage} from '../src/lib/order.js'
import {client} from '../src/api.js'
import {tabIcon} from '../src/live.js'
import {capture} from '../src/lib/core.js'

const account={base:'https://server.test',token:'fixture'}
test('drop order uses predecessor after removing the dragged card',()=>{
  assert.deepEqual(placement([1,2,3,4],4,1,false),{order:[4,1,2,3],beforeId:null})
  assert.deepEqual(placement([1,2,3,4],1,3,true),{order:[2,3,1,4],beforeId:3})
  assert.deepEqual(placement([1,2,3,4],1,4,false),{order:[2,3,1,4],beforeId:3})
  assert.equal(placement([1,2],1,2,false),null)
  assert.throws(()=>placement([1,2],1,9,true))
})
test('multi-page preflight skips non-web entries and detects a stale view',async()=>{
  const stream=[[{id:20,url:null},{id:2,url:'https://a.test'}],[{id:1,url:'https://b.test'}]]
  assert.ok(await verifyPrefix(stream,[2,1]))
  assert.equal(await verifyPrefix(stream,[1,2]),false)
  assert.equal(await verifyPrefix(stream,[2,1,5]),false)
})
test('two clients share custom order by server reads; move to top sends {}',async()=>{
  const ids=[1,2,3]
  const sent=[]
  const transport=async(url,opts)=>{
    const u=new URL(url)
    if(opts.method==='PUT'){
      const body=JSON.parse(opts.body)
      sent.push(body)
      assert.equal(u.pathname,'/api/v1/links/3/order')
      ids.splice(ids.indexOf(3),1)
      ids.splice(body.beforeId ? ids.indexOf(body.beforeId)+1 : 0,0,3)
      return Response.json({response:{id:3,collectionId:8}})
    }
    assert.equal(u.pathname,'/api/v1/search')
    assert.equal(u.searchParams.get('sort'),'4')
    assert.equal(u.searchParams.get('collectionId'),'8')
    return Response.json({data:{links:ids.map(id=>({id,url:'https://test/'+id,collection:{id:8}})),nextCursor:null}})
  }
  const a=client(account,transport),b=client(account,transport)
  await a.reorder({id:3,beforeId:null,collectionId:8})
  assert.deepEqual((await b.list({id:8})).rows.map(x=>x.id),[3,1,2])
  await b.reorder({id:3,beforeId:1,collectionId:8})
  assert.deepEqual((await a.list({id:8})).rows.map(x=>x.id),[1,3,2])
  assert.deepEqual(sent,[{},{beforeId:1}])
})
test('unsupported order and restricted collection are explicit errors',async()=>{
  for(const status of [404,401]){
    const c=client(account,async()=>Response.json({response:'Collection is not accessible.'},{status}))
    await assert.rejects(c.reorder({id:3,beforeId:null,collectionId:8}),status===404 ? /2.17/ : /Access denied/)
  }
})
test('older list endpoint remains read-only fallback',async()=>{
  const c=client(account,async url=>url.includes('search?')?new Response(null,{status:400}):Response.json({response:[]}))
  assert.deepEqual((await c.list({id:3})).rows,[])
  await assert.rejects(c.list({id:3,strictOrder:true}),/verify custom/)
})
test('tags preserve the cursor, expose names and use tagId across collections',async()=>{
  const tag={id:12,name:'Docs'}
  assert.deepEqual(tagPage({response:[tag]}),{rows:[tag],next:null})
  const c=client(account,async url=>{
    const u=new URL(url)
    if(u.pathname.endsWith('/tags')){
      assert.equal(u.searchParams.get('cursor'),'27')
      return Response.json({data:{tags:[tag],nextCursor:28}})
    }
    assert.equal(u.searchParams.get('tagId'),'12')
    assert.ok(!u.searchParams.has('sort'))
    return Response.json({data:{links:[{id:5,url:'https://example.com',collectionId:9,tags:[tag]}],nextCursor:null}})
  })
  assert.equal((await c.tags(27)).next,28)
  assert.equal((await c.list({tagId:12})).rows[0].collectionId,9)
})
test('open tab icons use the Chrome cache or Firefox icon, with no Linkwarden call',()=>{
  const ext=scheme=>({runtime:{getURL:p=>scheme+'://id/'+p}})
  const item=capture([{url:'https://example.org/?x=2',favIconUrl:'https://example.org/icon.png'}]).items[0]
  const url=new URL(tabIcon(ext('chrome-extension'),item))
  assert.equal(url.pathname,'/_favicon/')
  assert.equal(url.searchParams.get('pageUrl'),item.url)
  assert.equal(tabIcon(ext('moz-extension'),item),item.favIconUrl)
  assert.equal(tabIcon(ext('moz-extension'),{favIconUrl:'javascript:alert(1)'}),null)
})

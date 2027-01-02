import test from 'node:test'
import assert from 'node:assert/strict'
import {tabMove} from '../src/lib/tabOrder.js'
import {loadProfile} from '../src/lib/profile.js'
const tabs=['one','two','two','three'].map((name,i)=>({id:i+1,index:i+1,url:'https://example.test/'+name,windowId:14}))
test('browser reorder counts hidden and repeated tabs and adjusts the destination after removal',()=>{
  assert.deepEqual(tabMove(tabs,14,tabs[0],tabs[3],true),{id:1,index:4})
  assert.deepEqual(tabMove(tabs,14,tabs[3],tabs[0],false),{id:4,index:1})
  assert.equal(tabMove(tabs,14,tabs[1],tabs[0],true),null)
  assert.deepEqual(tabMove(tabs,14,tabs[3],tabs[1],true),{id:4,index:3})
})
test('stale, private, pinned and different window tabs cannot be accidentally moved',()=>{
  for(const patch of [{incognito:true},{url:'https://elsewhere.test/'},{windowId:2},{pinned:true}]){
    const live=structuredClone(tabs)
    Object.assign(live[0],patch)
    assert.throws(()=>tabMove(live,14,tabs[0],tabs[1],true))
  }
  const pinned=[{...tabs[0],pinned:true},tabs[1]]
  assert.throws(()=>tabMove(pinned,14,pinned[0],pinned[1],true),/Pinned/)
})
const account={base:'https://example.test/lw',token:'test'}
test('profile uses only configured host, returns just name and image, falls back to username',async()=>{
  const requests=[]
  const value=await loadProfile(account,async(url,init)=>{
    requests.push(url)
    assert.equal(init.credentials,'omit')
    assert.equal(init.redirect,'error')
    assert.equal(init.headers.Authorization,'Bearer test')
    if(requests.length===1)return Response.json({response:{id:9,name:' ',username:'guest',email:'private',image:'https://other.test/'}})
    return new Response('not a photo',{headers:{'Content-Type':'text/html'}})
  })
  assert.deepEqual(requests,['https://example.test/lw/api/v1/users/me','https://example.test/lw/api/v1/avatar/9'])
  assert.deepEqual(value,{name:'guest',avatar:''})
})
test('an oversized avatar cannot prevent use of the display name',async()=>{
  const result=await loadProfile(account,async url=>url.endsWith('/me')?
    Response.json({response:{id:33,name:'Alex Doe',username:'alex'}}):
    new Response('image',{headers:{'Content-Type':'image/jpeg','Content-Length':'3000000'}}))
  assert.deepEqual(result,{name:'Alex Doe',avatar:''})
})

import test from 'node:test'
import assert from 'node:assert/strict'
import {download,localLibrary} from '../src/offline.js'
const folders=[{id:3,name:'Work'},{id:4,name:'Team',isPublic:true}]
const rows=Array.from({length:66},(_,i)=>({id:i+1,name:'Title '+i,url:'https://example.org/'+i,
  collectionId:3,tags:['research'],description:i===3?'Zebra':''}))
const api=async(op,m)=>op==='collections'?folders:m.id===4?{rows:[],next:null}:
  m.cursor?{rows:rows.slice(40),next:null}:{rows:rows.slice(0,40),next:40}
test('snapshot includes every page, empty collections, local search, tag filtering and paging',async()=>{
  const copy=await download(api,()=>{})
  assert.equal(copy.rows.length,66)
  const read=localLibrary(copy)
  assert.equal((await read('list',{id:4})).rows.length,0)
  assert.equal((await read('list',{query:'ZEBRA'})).rows[0].id,4)
  assert.equal((await read('list',{query:'work'})).next,60)
  const tag=(await read('tags')).rows[0]
  assert.equal(tag.name,'research')
  assert.equal((await read('list',{tagId:tag.id,cursor:60})).rows.length,6)
  await assert.rejects(read('update'),/Reconnect/)
})
test('download aborts on a failed second page',async()=>{
  await assert.rejects(download((op,m)=>{if(m?.cursor)throw Error('offline');return api(op,m)},()=>{}),/offline/)
})

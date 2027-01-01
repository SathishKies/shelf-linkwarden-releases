import test from 'node:test'
import assert from 'node:assert/strict'
import {synchronizer} from '../src/sync.js'
import {stage,acknowledge,replay} from '../src/journal.js'

Object.defineProperty(navigator,'locks',{value:{request:(_,opts,fn)=>fn({})}})
const item={name:'Test',url:'https://example.org/'}
function fixture(){
  const data={}
  const local={async get(k){return {[k]:structuredClone(data[k])}},async set(o){Object.assign(data,structuredClone(o))},async remove(k){delete data[k]}}
  const folders=[{id:1,name:'One'},{id:2,name:'Two'}]
  const rows=[10,11].map(id=>({id,name:'Link '+id,url:'https://a.test/'+id,collectionId:1,tags:[]}))
  const api={
    collections:async()=>structuredClone(folders),
    list:async({id})=>({rows:structuredClone(rows.filter(r=>r.collectionId===id)),next:null}),
    detail:async id=>structuredClone(rows.find(r=>r.id===id)),
    create:async name=>{const f={name,id:folders.length+1};folders.push(f);return f},
    add:async({id,item,tags})=>{const r={...item,id:10+rows.length,tags:tags.map(t=>t.name),collectionId:id};rows.push(r);return r.id},
    update:async({id,patch,target})=>{Object.assign(rows.find(r=>r.id===id),patch,{collectionId:target});return id},
    reorder:async({id,beforeId})=>{
      const [row]=rows.splice(rows.findIndex(r=>r.id===id),1)
      rows.splice(rows.findIndex(r=>r.id===beforeId)+1,0,row)
      return id
    }
  }
  let key='a'
  const init=()=>synchronizer({ext:{storage:{local}},ordered:fn=>fn(),summary:async()=>({remember:true,key}),accountAPI:async()=>api})
  return {data,folders,rows,api,init,s:init(),switchAccount(){key='b'}}
}
test('automatic cache, worker restart, temp ID mapping, save, edit, move, order, refresh',async()=>{
  const {s,data,rows,folders,init}=fixture()
  await s.start()
  assert.equal(data.offlineCopy.rows.length,2)
  await s.change('a','reorder',{collectionId:1,id:11,beforeId:null})
  const {result:f}=await s.change('a','create',{name:'New'})
  const {result:id}=await s.change('a','add',{item,id:f.id,tags:[{name:'old'}]})
  await s.change('a','update',{id,target:2,patch:{...item,name:'Edited',description:'local',tags:['news']}})
  assert.equal(data.offlineCopy.rows.find(r=>r.id===id).name,'Edited')
  assert.equal(rows.length,2)
  await init().start()
  assert.equal(data.syncState.error,undefined)
  assert.equal(data.offlineCopy.pending,undefined)
  assert.equal(data.offlineCopy.ids[id],12)
  assert.equal(data.offlineCopy.ids[f.id],3)
  assert.equal(folders.at(-1).name,'New')
  assert.deepEqual(rows.map(r=>r.id),[11,10,12])
  assert.equal(rows.at(-1).collectionId,2)
  assert.deepEqual(rows.at(-1).tags,['news'])
})
test('a lost POST response is reconciled by URL without a second POST',async()=>{
  const {s,data,init,api,rows}=fixture()
  await s.start()
  await s.change('a','add',{item,id:1,tags:[]})
  const add=api.add
  api.add=async m=>{await add(m);throw Object.assign(Error('timeout'),{network:true})}
  await s.start()
  assert.equal(data.offlineCopy.pending.length,1)
  assert.equal(data.syncState.offline,true)
  await init().start()
  assert.equal(data.offlineCopy.pending,undefined)
  assert.equal(rows.length,3)
})
test('server edit and newly public destination do not silently overwrite or publish',async()=>{
  const {s,data,rows,folders,api}=fixture()
  await s.start()
  await s.change('a','update',{id:10,target:2})
  rows[0].name='Other device'
  await s.start()
  assert.match(data.syncState.error,/another device/)
  assert.equal(rows[0].collectionId,1)
  folders[0].isPublic=true
  await assert.rejects(replay(api,{op:'add',id:1,item,tags:[]}),/public/)
})
test('stale downloads cannot replace a new edit or cross accounts',async()=>{
  const {s,data,api,switchAccount}=fixture()
  await s.start()
  const before=api.list
  let first=true
  api.list=async m=>{
    if(first){first=false;await s.change('a','add',{item,id:1,tags:[]})}
    return before(m)
  }
  await s.start(true)
  assert.equal(data.offlineCopy.pending.length,1)
  switchAccount()
  await assert.rejects(s.snapshot('a'),/changed/)
})
test('legacy queued saves migrate and automatically sync',async()=>{
  const {s,data,rows}=fixture()
  await s.start()
  data.pendingTabs=[{id:1,item,tags:[]}]
  await s.start()
  assert.equal(rows.at(-1).url,item.url)
  assert.equal(data.pendingTabs,undefined)
})
test('references in later reorder operations follow server IDs',()=>{
  const copy={folders:[{id:1}],rows:[]}
  const temp=stage(copy,'add',{id:1,item,tags:[]})
  stage(copy,'reorder',{id:temp,collectionId:1,beforeId:null})
  acknowledge(copy,20)
  assert.deepEqual(copy.pending[0].prior,[20])
  assert.equal(copy.pending[0].id,20)
})

test('an edit conflict does not prevent automatic saves to unrelated collections',async()=>{
  const {s,rows,folders,data}=fixture()
  folders.push({id:3,name:'Independent'})
  await s.start()
  await s.change('a','update',{id:10,target:2})
  await s.change('a','add',{item,id:3,tags:[]})
  rows[0].name='Changed elsewhere'
  await s.start()
  assert.equal(rows.at(-1).url,item.url)
  assert.equal(data.offlineCopy.pending.length,1)
  assert.equal(data.offlineCopy.pending[0].op,'update')
})

test('online changes are cached before a full refresh and never queued twice',async()=>{
  const {s,data}=fixture()
  await s.start()
  await s.confirmed('a',{op:'create',name:'Online'}, {id:55})
  await s.confirmed('a',{op:'add',id:55,item,tags:[]},77)
  const copy=data.offlineCopy
  assert.equal(copy.folders[0].id,55)
  assert.equal(copy.rows.at(-1).id,77)
  assert.equal(copy.pending.length,0)
})

import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {arrange,repeats,groupTabs} from '../src/lib/workspace.js'
import {preferences} from '../src/preferences.js'

const folders=[{id:1,name:'Beta',createdAt:'2026-02-14'},{id:2,name:'Alpha'},{id:3,name:'Alpha 2',createdAt:'2026-01-04'}]
test('personal collection order leaves server data intact and puts unknown dates last',()=>{
  const order=sort=>arrange(folders,{sort,order:[2,1],star3:true}).map(f=>f.id)
  assert.deepEqual(order('alpha'),[2,3,1])
  assert.deepEqual(order('desc'),[1,3,2])
  assert.deepEqual(order('reverse'),[3,2,1])
  assert.deepEqual(order('custom'),[2,1,3])
  assert.deepEqual(order('date'),[1,3,2])
  assert.deepEqual(order('old'),[3,1,2])
  assert.deepEqual(order('star'),[3,1,2])
  assert.deepEqual(order('server'),[1,2,3])
})
test('starred filters and custom IDs persist across offline creation and connection changes',async()=>{
  const data={}
  const storage={get:async()=>data,set:async patch=>Object.assign(data,patch)}
  const first=await preferences(storage,'one',folders,assert.fail)
  first.save({star98:true,group98:true,order:[1,98],view:'columns',right:305})
  const next=await preferences(storage,'one',folders,assert.fail,{98:2})
  assert.deepEqual(arrange(folders,next.flags,true),[folders[1]])
  assert.deepEqual(next.flags.order,[1,2])
  assert.equal(next.flags.group2,true)
  assert.equal(next.flags.right,305)
  next.save({star2:false})
  assert.equal((await preferences(storage,'one',folders,assert.fail,{98:2})).flags.star2,false)
  assert.deepEqual(arrange(folders,(await preferences(storage,'two',folders,assert.fail)).flags,true),[])
})
test('duplicate review ignores repeated IDs and preserves fragments and query parameters',()=>{
  const rows=['a','a','a','a?x=1','a#go'].map((path,i)=>({url:'https://host/'+path,id:i||1}))
  assert.deepEqual(repeats(rows).map(group=>group.map(r=>r.id)),[[1,2]])
})
test('current window first, exclude private tabs and missing IDs',()=>{
  const windows=groupTabs([{windowId:2},{windowId:4},{windowId:5,incognito:true},{windowId:2},{}],4)
  assert.deepEqual(windows.map(([id,tabs])=>[id,tabs.length]),[[4,1],[2,2]])
})
test('each browser exposes the verified board page in its own sidebar',()=>{
  const config=name=>JSON.parse(readFileSync('dist/'+name+'/manifest.json'))
  assert.equal(config('chrome').side_panel.default_path,'board.html')
  assert.equal(config('firefox').sidebar_action.default_panel,'board.html')
  assert.equal(config('firefox').sidebar_action.open_at_install,false)
})

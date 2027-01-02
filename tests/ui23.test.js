import test from 'node:test'
import assert from 'node:assert/strict'
import {capture} from '../src/lib/core.js'
import {tabSources,watchTabs} from '../src/lib/live.js'
const chrome={runtime:{getURL:path=>'chrome-extension://shelf/'+path}}
const firefox={runtime:{getURL:path=>'moz-extension://shelf/'+path}}
const item={url:'https://example.org/path?q=1#heading',favIconUrl:'https://assets.example.org/favicon.png'}
test('keep local favicon candidates while offline and omit network sources',()=>{
  const sources=tabSources(chrome,item,false)
  assert.deepEqual(sources.map(s=>new URL(s).searchParams.get('pageUrl')),
    [item.url,'https://example.org/path?q=1','https://example.org/'])
  assert.ok(sources.every(s=>s.startsWith('chrome-extension://shelf/_favicon/')))
  assert.deepEqual(tabSources(firefox,item,false),[])
  assert.equal(tabSources(chrome,item).at(-1),item.favIconUrl)
  assert.equal(tabSources(firefox,item)[0],item.favIconUrl)
})
test('an active duplicate can fill a discarded tab icon, never a private duplicate',()=>{
  const favIconUrl='data:image/png;base64,AA=='
  const result=capture([{url:item.url},{...item,incognito:true},{...item,favIconUrl}])
  assert.equal(result.items.length,1)
  assert.equal(result.repeated,1)
  assert.equal(result.skipped,1)
  for(const ext of [chrome,firefox])assert.equal(tabSources(ext,result.items[0],false)[0],favIconUrl)
})
test('reject unsafe icons and do not manufacture a website request for absent tab metadata',()=>{
  for(const favIconUrl of ['https://user:pass@host.test/','file:///path','javascript:alert(1)','data:text/html,hi','http://host.test/icon','']){
    assert.deepEqual(tabSources(firefox,{...item,favIconUrl}),[])
    assert.ok(tabSources(chrome,{...item,favIconUrl}).every(s=>s.startsWith('chrome-extension:')))
  }
})
test('ignore stale tab reads after late favicon changes and after teardown',async()=>{
  let updated
  const ext={tabs:{onUpdated:{addListener:fn=>updated=fn,removeListener:()=>updated=null}}}
  const reads=[],seen=[]
  const stop=watchTabs(ext,v=>seen.push(v),()=>false,assert.fail,1,()=>new Promise(r=>reads.push(r)))
  const tick=()=>new Promise(r=>setTimeout(r,20))
  await tick()
  updated(2,{favIconUrl:'data:image/png;base64,AA=='})
  await tick()
  reads[1]('new')
  reads[0]('old')
  await tick()
  updated(2,{status:'complete'})
  await tick()
  stop()
  reads[2]('closed')
  await tick()
  assert.deepEqual(seen,['new'])
  assert.equal(updated,null)
})

import test from 'node:test'
import assert from 'node:assert/strict'
import {capture, parseTags, pages, saveBatch, baseURL, originPattern, webURL} from '../src/lib/core.js'

test('proxy prefix, port and grant boundary',()=>{
  assert.equal(baseURL(' https://Example.org:9443/lw/ '),'https://example.org:9443/lw')
  assert.equal(originPattern('https://example.org:9443/lw'),'https://example.org/*')
  assert.equal(baseURL('http://127.0.0.1:3030/'),'http://127.0.0.1:3030')
  for(const b of ['http://home.lan','ftp://localhost','https://user:pass@host','https://host/?token=s',
    'https://host/api/v1','bad']) assert.throws(()=>baseURL(b))
})
test('private, unsafe, internal, credentialed and overlong pages excluded',()=>{
  const invalid = ['javascript:alert(1)','about:blank','file:///a','chrome://newtab/',
    'data:text/html,foo','https://a:b@host/','https://host/'+'a'.repeat(2048),undefined]
  const result = capture([...invalid.map(url=>({url})),{incognito:true,url:'https://secret'}])
  assert.equal(result.skipped,9)
  assert.equal(webURL('javascript:alert(1)'),null)
})
test('capture preserves order, fragments, query and first title',()=>{
  const result = capture([{url:'https://EXAMPLE.org',title:' First '},{url:'https://example.org/'},
    {url:'https://example.org/#1'},{url:'https://example.org/?x=2'}])
  assert.equal(result.repeated,1)
  assert.equal(result.items.length,3)
  assert.equal(result.items[0].name,'First')
  assert.equal(result.items[2].url,'https://example.org/?x=2')
})
test('tags trim, deduplicate and reject oversized names',()=>{
  assert.deepEqual(parseTags('a, b,,a'),[{name:'a'},{name:'b'}])
  assert.throws(()=>parseTags('a'.repeat(51)))
})
test('explicit next cursor, overlapping rows and null termination',async()=>{
  const ids=[]
  for await(const rows of pages(async cursor=>cursor === 'next' ?
    {rows:[{id:2},{id:3}],next:null} : {rows:[{id:1},{id:2}],next:'next'}))
    ids.push(...rows.map(x=>x.id))
  assert.deepEqual(ids,[1,2,3])
})
test('legacy paging stops on empty and rejects ignored cursor',async()=>{
  const iter = pages(async cursor=>({rows:cursor===8 ? [] : [{id:8}]}))
  await iter.next()
  assert.equal((await iter.next()).done,true)
  const bad = pages(async()=>({rows:[{id:5}]}))
  await bad.next()
  await assert.rejects(bad.next(),/stalled/)
})
test('partial write stops on failure and retry skips confirmed URLs',async()=>{
  const items = capture(['a','b','c','d'].map(h=>({url:'https://'+h}))).items
  const existing = [{url:'https://A'}], progress=[]
  await assert.rejects(saveBatch(items,existing,async item=>{
    if(item===items[2]) throw Error('429')
    existing.push(item)
  },(...x)=>progress.push(x)),/429/)
  assert.deepEqual(progress,[[0,1],[1,1]])
  assert.deepEqual(await saveBatch(items,existing,async item=>existing.push(item),()=>{}),{saved:2,skipped:2})
  assert.equal(existing.length,4)
})

import test from 'node:test'
import {recentLinks} from '../src/lib/canvas.js'
import assert from 'node:assert/strict'
import {previewRead,insidePages,localIndex} from '../src/lib/library.js'
import {readdirSync,readFileSync} from 'node:fs'
const rows=Array.from({length:127},(_,i)=>({
  id:i+1,collectionId:i%2+1,url:'https://example.org/'+i,
  name:'Record '+i,tags:['Docs'],description:'Note '+i
}))
test('cached overview and offline collection pages keep identical order across pages',async()=>{
  const index=localIndex([{id:1,name:'First'},{id:2,name:'Second'}],rows)
  const preview=previewRead({rows})
  for(const id of [1,2,3]){
    const pages=await Array.fromAsync(preview({id}))
    const all=[]
    let cursor=0
    do{
      const page=index.list({id,cursor})
      all.push(...page.rows)
      cursor=page.next
    }while(cursor!==null)
    assert.deepEqual(all,pages.flat())
    assert.deepEqual(all,rows.filter(r=>r.collectionId===id))
  }
  assert.equal(index.list({query:'FIRST'}).next,60)
  assert.equal(index.list({tagId:7}).rows.length,0)
  assert.equal(index.list({tagName:'Docs',cursor:120}).rows.length,7)
})
test('scoped search stops yielding an old batch after navigation',async()=>{
  async function* source(){yield rows}
  let active=true
  const results=insidePages(source(),'DOCS',()=>active)
  assert.equal((await results.next()).value.length,60)
  active=false
  assert.ok((await results.next()).done)
  const notes=await Array.fromAsync(insidePages(source(),'note 125',()=>true))
  assert.deepEqual(notes,[[rows[125]]])
})
test('both targets ship the same JavaScript modules without TypeScript sources',()=>{
  const names=readdirSync('typed').filter(f=>f.endsWith('.ts')&&!f.endsWith('.d.ts')).map(f=>f.replace(/\.ts$/,'.js'))
  for(const target of ['chrome','firefox']){
    const dir='dist/'+target
    const files=readdirSync(dir,{recursive:true})
    assert.ok(!files.some(f=>f.endsWith('.ts')||f.includes('node_modules')))
    assert.deepEqual(readdirSync(dir+'/lib').sort(),names.sort())
    for(const name of names)assert.deepEqual(readFileSync(dir+'/lib/'+name),readFileSync('src/lib/'+name))
  }
})

test('Canvas recent view uses creation dates, handles older caches and preserves library order',()=>{
  const samples=[{id:7,createdAt:'2025-01-01'},{id:4,createdAt:'2025-03-01'}]
  assert.deepEqual(recentLinks(samples).map(r=>r.id),[4,7])
  assert.deepEqual(samples.map(r=>r.id),[7,4])
  assert.equal(recentLinks(rows).length,30)
  assert.equal(recentLinks(rows)[0].id,127)
  assert.deepEqual(recentLinks([]),[])
})

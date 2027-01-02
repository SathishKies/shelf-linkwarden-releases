// Lightweight document doubles run the actual view modules. Native permission
// prompts, drag events and new-tab routing still require a browser.
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
class Element {
  constructor(text='',value='') {
    Object.assign(this,{textContent:text,value,children:[],dataset:{},style:{},classList:{toggle(){},add(){},remove(){}}})
  }
  get childElementCount(){return this.children.length}
  showModal(){this.open=true}
  close(){this.open=false}
  showPopover(){this.open=true}
  hidePopover(){this.open=false}
  select(){this.focus()}
  focus(){this.focused=true}
  getBoundingClientRect(){return {left:0,width:120,right:120,bottom:40}}
  setAttribute(k,v){this[k]=v}
  prepend(...els){this.children.unshift(...els)}
  append(...els){this.children.push(...els)}
  add(e){this.append(e)}
  replaceChildren(...els){this.children=els}
  querySelectorAll(){return this.children.map(x=>x.children[0]).filter(x=>x.checked)}
}
const rows=[],opened=[]
let elements
globalThis.innerWidth=1200
globalThis.innerHeight=900
globalThis.Option=Element
globalThis.document={getElementById:id=>elements[id],createElement:()=>new Element()}
globalThis.confirm=()=>true
globalThis.prompt=()=> 'My window'
Object.defineProperty(navigator,'locks',{value:{request:(_,opts,fn)=>fn({})}})
globalThis.chrome={
  runtime:{getURL:p=>'chrome-extension://id/'+p,sendMessage:async m=>{
    assert.ok(m.op==='status' || m.key==='k')
    switch(m.op){
      case 'status':return {value:{key:'k',base:'https://server'}}
      case 'collections':return {value:[{id:7,name:'Example'},{id:10,name:'Other'}]}
      case 'tags':return {value:{rows:[{id:4,name:'dev'}],next:null}}
      case 'reorder':{
        const [moved]=rows.splice(rows.findIndex(r=>r.id===m.id),1)
        rows.splice(m.beforeId===null ? 0 : rows.findIndex(r=>r.id===m.beforeId)+1,0,moved)
        return {value:m.id}
      }
      case 'favicon':return {value:''}
      case 'detail':return {value:{description:'',...rows.find(r=>r.id===m.id)}}
      case 'update':Object.assign(rows.find(r=>r.id===m.id),m.patch,{collectionId:m.target});return {value:m.id}
      case 'create':return {value:{id:8,name:m.name}}
      case 'list':return {value:{rows:rows.filter(x=>m.query ? x.name.includes(m.query) : m.tagId ? x.tags.includes('dev') : x.collectionId===m.id),next:null}}
      case 'add':rows.push({...m.item,id:rows.length+1,collectionId:m.id,tags:m.tags.map(t=>t.name)})
        return {value:rows.length}
      default:throw Error(m.op)
    }
  }},
  tabs:{query:async q=>[{title:'Alpha',url:'https://a.org'},...q.active?[]:[
    {title:'Beta',url:'https://b.org'},{url:'https://a.org/'},{url:'about:blank'}]],
    create:async o=>opened.push(o)}
}
const tick=()=>new Promise(resolve=>setImmediate(resolve))
let sequence=0
async function mount(page,focus=true){
  const html=readFileSync('src/'+page+'.html','utf8')
  elements=Object.fromEntries([...html.matchAll(/ id="(.*?)"/g)].map(x=>[x[1],new Element()]))
  await import('../src/app.js?'+page+(++sequence))
  await tick()
  if(focus && page==='board')await elements.groups.children[0].children[0].children[1].onclick()
  return elements
}
test('popup save → board selection → search → session → restore',async()=>{
  const popup=await mount('popup')
  popup.tags.value='dev'
  await popup.save.onclick()
  assert.equal(rows[0].collectionId,7)
  assert.deepEqual(rows[0].tags,['dev'])
  const board=await mount('board')
  assert.equal(board.tabs.children.length,2)
  assert.equal(board.links.children.length,1)
  assert.equal(board.save.disabled,true)
  board.tabs.children[1].children[0].checked=true
  board.tabs.children[1].children[0].onchange()
  assert.equal(board.save.textContent,'Save 1 tab')
  await board.save.onclick()
  assert.equal(board.links.children.length,2)
  board.query.value='Beta'
  board.search.onsubmit({preventDefault(){}})
  await tick()
  assert.equal(board.links.children.length,1)
  board.session.onclick()
  assert.equal(board.naming.open,true)
  board.folderName.value='My window'
  await board.nameForm.onsubmit({preventDefault(){}})
  assert.equal(rows.filter(x=>x.collectionId===8).length,2)
  await board.open.onclick()
  assert.deepEqual(opened.map(x=>x.url),['https://a.org/','https://b.org/'])
})
test('internal drag moves a saved card, copies an open tab and ignores external text',async()=>{
  rows.splice(0,rows.length,{id:1,name:'One',url:'https://one.org/',collectionId:7,tags:['dev']})
  const b=await mount('board')
  const event={dataTransfer:{setData(){}},preventDefault(){}}
  await b.home.onclick()
  await tick()
  let target=b.groups.children[1]
  await target.ondrop(event)
  assert.equal(rows[0].collectionId,7)
  b.groups.children[0].children[1].children[0].children[0].ondragstart(event)
  target.ondragover(event)
  assert.equal(event.dataTransfer.dropEffect,'move')
  await target.ondrop(event)
  assert.equal(rows[0].collectionId,10)
  assert.equal(rows.length,1)
  await b.home.onclick()
  target=b.groups.children[1]
  b.tabs.children[0].ondragstart(event)
  target.ondragover(event)
  assert.equal(event.dataTransfer.dropEffect,'copy')
  await target.ondrop(event)
  assert.equal(rows.length,2)
  assert.equal(rows[1].collectionId,10)
})
test('context menu and hover controls open editor; submit updates card',async()=>{
  rows.splice(0,rows.length,{id:1,name:'One',url:'https://one.org/',collectionId:7,tags:['dev']})
  const b=await mount('board')
  const card=b.links.children[0]
  await card.children[1].children[0].onclick()
  assert.ok(b.editor.open)
  b.editor.close()
  card.oncontextmenu({clientX:200,clientY:100,preventDefault(){}})
  await b.edit.onclick()
  assert.ok(b.editor.open)
  assert.equal(b.editName.value,'One')
  b.editName.value='New title'
  b.editForm.onsubmit({preventDefault(){}})
  await tick()
  assert.equal(b.editor.open,false)
  assert.equal(rows[0].name,'New title')
})
test('left-edge drop persists first position, tag selection hides ordering and cards omit tag chips',async()=>{
  rows.splice(0,rows.length,...[1,2,3].map(id=>({id,name:'Link '+id,url:'https://test/'+id,collectionId:7,tags:id===2 ? ['dev']:[]})))
  const b=await mount('board')
  assert.equal(b.links.children[1].children[0].children.length,2)
  assert.equal(b.tagList.children.length,1)
  const e={clientX:1,preventDefault(){},dataTransfer:{setData(){}}}
  b.links.children[2].ondragstart(e)
  b.links.children[0].ondragover(e)
  await b.links.children[0].ondrop(e)
  assert.deepEqual(rows.map(r=>r.id),[3,1,2])
  assert.equal(b.status.textContent,'Order saved in Linkwarden.')
  await b.tagList.children[0].onclick()
  assert.equal(b.links.children.length,1)
  assert.equal(b.links.children[0].dataset.link,'2')
  assert.equal(b.links.children[0].ondrop,undefined)
  assert.equal(b.orderHint.hidden,true)
  assert.equal(b.tabs.children[0].children[1].className,'tabIcon')
})

test('overview shows all links, reorders in place and keeps other groups expanded',async()=>{
  rows.splice(0,rows.length,...Array.from({length:12},(_,i)=>({
    id:i+1,name:'Bookmark '+i,url:'https://example.org/'+i,collectionId:7,tags:[],description:'Detail '+i
  })))
  const b=await mount('board')
  await b.home.onclick()
  await tick()
  const [first,second]=b.groups.children
  const grid=first.children[1].children[0]
  assert.equal(grid.childElementCount,12)
  assert.equal(grid.children[0].children[0].children[1].textContent,'Detail 0')
  assert.equal(second.children[1].hidden,true)
  b.expand.onclick()
  await tick()
  assert.equal(second.children[1].hidden,false)
  const e={clientX:0,dataTransfer:{setData(){}},preventDefault(){}}
  grid.children[3].ondragstart(e)
  await grid.children[0].ondrop(e)
  assert.equal(grid.children[0].dataset.link,'4')
  assert.equal(second.children[1].hidden,false)
  assert.equal(b.groups.hidden,false)
  b.collapse.onclick()
  assert.equal(first.children[1].hidden,true)
  await first.children[0].children[1].onclick()
  assert.equal(b.links.childElementCount,12)
})

test('overview accepts internal tab drops on collapsed groups and creates an empty collection',async()=>{
  rows.length=0
  const b=await mount('board')
  await b.home.onclick()
  const target=b.groups.children[1]
  const e={dataTransfer:{setData(){}},preventDefault(){}}
  b.tabs.children[0].ondragstart(e)
  await target.ondrop(e)
  assert.equal(rows[0].collectionId,10)
  await b.home.onclick()
  b.addFolder.onclick()
  assert.equal(b.naming.open,true)
  b.folderName.value='My window'
  await b.nameForm.onsubmit({preventDefault(){}})
  assert.equal(b.heading.textContent,'My window')
  assert.equal(b.links.childElementCount,0)
  assert.equal(b.empty.hidden,false)
})

test('a fresh board restores individual groups, both panels, sort and density including all collapsed',async()=>{
  const data={}
  chrome.storage={local:{async get(){return data},async set(changes){Object.assign(data,changes)}}}
  try{
    let b=await mount('board',false)
    b.groups.children[1].children[0].children[0].onclick()
    b.sortGroups.value='alpha';b.sortGroups.onchange()
    b.density.onclick()
    b.toggleLibrary.onclick()
    b.toggleTabs.onclick()
    b=await mount('board',false)
    assert.ok(b.groups.children.every(g=>!g.children[1].hidden))
    assert.equal(b.sortGroups.value,'alpha')
    assert.equal(b.density['aria-pressed'],'true')
    assert.equal(b.toggleLibrary['aria-expanded'],'false')
    assert.equal(b.toggleTabs['aria-expanded'],'false')
    b.collapse.onclick()
    b.groups.children[1].children[0].children[0].onclick()
    b=await mount('board',false)
    assert.deepEqual(b.groups.children.map(g=>g.children[1].hidden),[true,false])
    b.collapse.onclick()
    b.spacious.onclick()
    b.sortGroups.value='server';b.sortGroups.onchange()
    b=await mount('board',false)
    assert.ok(b.groups.children.every(g=>g.children[1].hidden))
    assert.equal(b.sortGroups.value,'server')
    assert.equal(b.spacious['aria-pressed'],'true')
  }finally{delete chrome.storage}
})

test('a failed second page can retry without duplicate cards',async()=>{
  const original=chrome.runtime.sendMessage
  let fail=true
  chrome.runtime.sendMessage=async m=>{
    if(m.op!=='list')return original(m)
    if(m.cursor && fail)return {error:'Rate limited'}
    const id=m.cursor||1
    return {value:{rows:[{id,name:'Link '+id,url:'https://example.org/'+id,collectionId:m.id}],next:m.cursor?null:2}}
  }
  try{
    const b=await mount('board',false)
    const [grid,note,retry]=b.groups.children[0].children[1].children
    assert.equal(grid.childElementCount,1)
    assert.equal(note.textContent,'Rate limited')
    assert.equal(retry.hidden,false)
    fail=false
    retry.onclick()
    await tick()
    assert.deepEqual(grid.children.map(c=>c.dataset.link),['1','2'])
    assert.equal(retry.hidden,true)
  }finally{chrome.runtime.sendMessage=original}
})
test('offline popup and board save locally, display pending rows and wake the worker',async()=>{
  const {stage}=await import('../src/journal.js')
  const original=chrome.runtime.sendMessage
  const previousStorage=chrome.storage
  let wake=0
  const copy={folders:[{id:7,name:'Work'}],rows:[{id:1,name:'Offline test',url:'https://example.test/',collectionId:7,tags:['work']}],time:1,key:'k'}
  chrome.storage={local:{async get(){return {}},async set(){}},onChanged:{addListener(){}}}
  chrome.runtime.sendMessage=async m=>{
    switch(m.op){
      case 'status':return {value:{key:'k',base:'https://server',supportsOffline:true}}
      case 'snapshot':return {value:structuredClone(copy)}
      case 'wake':wake++;return {value:true}
      case 'stage':return {value:{result:stage(copy,m.action,m.data),copy:structuredClone(copy)}}
      case 'collections':return {network:true,error:'network'}
      case 'favicon':assert.ok(m.cachedOnly);return {value:''}
      default:throw Error(m.op)
    }
  }
  try{
    const p=await mount('popup')
    assert.match(p.offline.textContent,/Offline/)
    p.dest.value='7'
    await p.save.onclick()
    assert.equal(copy.pending.length,1)
    const b=await mount('board')
    assert.equal(b.links.children.length,2)
    assert.equal(b.links.children[0].children.length,2)
    const box=b.tabs.children[1].children[0]
    box.checked=true
    box.onchange()
    await b.save.onclick()
    assert.equal(copy.pending.length,2)
    assert.equal(copy.rows.length,3)
    assert.ok(wake>=2)
  }finally{chrome.runtime.sendMessage=original;chrome.storage=previousStorage}
})

test('cached board opens without online list reads, then uses live reads on navigation',async()=>{
  const original=chrome.runtime.sendMessage
  const previousStorage=chrome.storage
  const copy={key:'k',time:1,folders:[{id:7,name:'Work'}],
    rows:Array.from({length:123},(_,i)=>({id:i+1,name:'Cached '+i,url:'https://example.org/'+i,collectionId:7,tags:[]}))}
  const calls=[]
  chrome.storage={local:{async get(){return {}},async set(){}},onChanged:{addListener(){}}}
  chrome.runtime.sendMessage=async m=>{
    calls.push(m.op)
    switch(m.op){
      case 'status':return {value:{key:'k',base:'https://server',supportsOffline:true}}
      case 'snapshot':return {value:structuredClone(copy)}
      case 'wake':return {value:true}
      case 'list':return {value:{rows:[{...copy.rows[0],id:456}],next:null}}
      default:return original(m)
    }
  }
  try{
    const b=await mount('board',false)
    const grid=b.groups.children[0].children[1].children[0]
    assert.equal(grid.childElementCount,123)
    assert.equal(calls.includes('list')||calls.includes('collections'),false)
    assert.ok(calls.includes('wake'))
    await b.groups.children[0].children[0].children[1].onclick()
    assert.equal(b.links.children[0].dataset.link,'456')
    copy.key='another-account'
    calls.length=0
    await mount('board',false)
    assert.ok(calls.includes('collections')&&calls.includes('list'))
  }finally{chrome.runtime.sendMessage=original;chrome.storage=previousStorage}
})

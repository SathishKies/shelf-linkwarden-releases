import {arrange,groupTabs,repeats,splitters} from './workspace.js'
import {selectionTools} from './selection.js'
import {enhanceSelect} from './picker.js'
import {folderEditor} from './folder-editor.js'
import {localLibrary} from './offline.js'
import {writes,resolveIds} from './journal.js'
import {setupLayout} from './layout.js'
import {toolbar} from './brand.js'
import {editor,icons} from './board-tools.js'
import {placement,verifyPrefix} from './order.js'
import {watchTabs,tabIcon} from './live.js'
import {libraryPages} from './links.js'
import {capture, check, parseTags, saveBatch, webURL} from './core.js'
import {ask, ext, $, status, call, node} from './shared.js'

import {collectionView} from './overview.js'

import {preferences} from './preferences.js'
let overview,prefs,searchTimer,revision=0
function cancelSearch(){
  clearTimeout(searchTimer)
  revision++
}
const board = !!$('groups')
const layout=board && setupLayout($)
for(const id of ['sortGroups','dest','editDest','iconWeight','windowChoice','bulkDest'])enhanceSelect($(id))
let key, folders, snapshot, stream, current, dragged, busy = false
let offline, cache, automatic, focusNext, hoverTimer, hoverGroup
async function api(op,data={}){
  if(op==='favicon')return remote(op,{...data,cachedOnly:!!offline})
  if(!offline){
    try{return await remote(op,data)}
    catch(e){
      if(!automatic || !e.network)throw e
      const copy=await remote('snapshot')
      if(!copy)throw e
      useCopy(copy)
      wake(true)
    }
  }
  if(writes.has(op)){
    const {result,copy}=await remote('stage',{action:op,data})
    useCopy(copy)
    return result
  }
  const params=resolveIds(cache,{...data})
  if(params.tagName)delete params.tagId
  return offline(op,params)
}
const remote = (op, data) => call(op,{...data,key})
const label = f => f.name + ' · #' + f.id + (f.isPublic ? ' · public' : '')
const sessionName = () => 'Session · ' + new Date().toLocaleString()
const read = filter => libraryPages(api,filter,folders,status)
let windowId,ownerId,knownWindows=[],savedIds={},starred=false,searchOrigin
const bulk=board&&selectionTools({api,run,folders:()=>folders,label,refresh:id=>browse({id})})
const actions=board && editor({api,run,pick:bulk.pick,browse:filter=>{void loadTags(true);return browse(filter)},folders:()=>folders,label})
const paint=board && icons(api)
let tagNext,tagBusy=false
const knownTags=new Map()
async function loadTags(reset=false) {
  if(tagBusy)return
  tagBusy=true
  $('tagMore').disabled=true
  $('tagState').textContent='Loading tags…'
  try {
    const page=await api('tags',{cursor:reset ? undefined : tagNext})
    if(reset){knownTags.clear();$('tagList').replaceChildren();tagNext=null}
    const prior=knownTags.size
    for(const tag of page.rows){
      if(knownTags.has(tag.id))continue
      const btn=node('button','','tagRow')
      btn.append(node('span','#'),node('span',tag.name))
      btn.title=tag.name
      btn.dataset.id=String(tag.id)
      btn.onclick=()=>run(()=>browse({tagId:tag.id,tagName:tag.name}))
      knownTags.set(tag.id,{btn,name:tag.name})
      $('tagList').append(btn)
    }
    tagNext=knownTags.size===prior || page.next===tagNext ? null : page.next
    $('tagFilter').hidden=knownTags.size<8
    $('tagMore').textContent='More tags'
    $('tagMore').hidden=!tagNext
    filterTags()
  } catch(e) {
    $('tagState').textContent=e.message
    $('tagMore').textContent='Retry tags'
    $('tagMore').hidden=false
  } finally {tagBusy=false;$('tagMore').disabled=false}
}
function filterTags(){
  $('allCollections').setAttribute('aria-current',String(!!current && !current.id && !current.tagId && !current.query&&!current.duplicates&&!starred))
  $('stars').setAttribute('aria-current',String(starred&&!!current&&!current.id&&!current.query&&!current.tagId&&!current.duplicates))
  $('duplicates').setAttribute('aria-current',String(!!current?.duplicates))
  const q=($('tagFilter').value||'').trim().toLowerCase()
  let count=0
  for(const [id,{btn,name}] of knownTags){
    btn.hidden=!name.toLowerCase().includes(q)
    if(!btn.hidden) count++
    btn.setAttribute('aria-current',current?.tagId===id?'true':'false')
  }
  $('tagState').textContent=count ? '' : knownTags.size?'No matches in loaded tags.':'No tags yet.'
}

const visibleIds=(grid=$('links'))=>[...grid.children].map(card=>Number(card.dataset.link))
async function moveCard(id,anchor,after,grid,collectionId) {
  if(!collectionId)return
  const scroll=layout.scroller('center').scrollTop
  check(grid.dataset.loading!=='true','Wait for this collection to finish loading before reordering.')
  const ids=visibleIds(grid)
  const plan=placement(ids,id,anchor,after)
  if(!plan)return
  await navigator.locks.request('shelf-save',{ifAvailable:true},async lock=>{
    check(lock,'A save is running. Try again in a moment.')
    status('Checking collection order…')
    const safe=await verifyPrefix(read({id:collectionId,strictOrder:true}),ids)
    check(safe,'Collection changed elsewhere. Refresh before moving a bookmark.')
    status('Saving your order…')
    await api('reorder',{collectionId,id,beforeId:plan.beforeId})
    // Rebuild the iterator too, so Load more follows current server cursors.
    try {
      if(overview){
        const confirmed=await verifyPrefix(read({id:collectionId,strictOrder:true}),plan.order)
        check(confirmed,'Server order changed. Refresh before moving another bookmark.')
        const cards=new Map([...grid.children].map(card=>[Number(card.dataset.link),card]))
        grid.replaceChildren(...plan.order.map(id=>cards.get(id)))
      }else{
        await browse({id:collectionId})
        while(grid.childElementCount<ids.length && !$('more').hidden)await more()
      }
    }catch(e){throw Error('Order submitted. Refresh to verify. '+e.message)}
    const confirmed=visibleIds(grid)
    check(plan.order.every((id,i)=>id===confirmed[i]),
      'Linkwarden returned a different order. Check Custom Order and refresh.')
    status(offline?'Order saved locally.':'Order saved in Linkwarden.')
    layout.scroller('center').scrollTop=scroll
    const focus=grid.children[plan.order.indexOf(id)]?.children[0]
    setTimeout(()=>{
      focus?.focus({preventScroll:true})
      focus?.scrollIntoView?.({block:'nearest',inline:'nearest'})
    },0)
  })
}

function clearTarget(card){
  card.classList.remove('insertBefore','insertAfter')
}
function cardOrder(card,link,a,grid,collectionId){
  card.dataset.link=String(link.id)
  if(!collectionId)return
  const after=e=>{
    const rect=card.getBoundingClientRect()
    return prefs.flags.view==='listView'||prefs.flags.view==='columns'?e.clientY>=rect.top+rect.height/2:e.clientX>=rect.left+rect.width/2
  }
  card.ondragover=e=>{
    if(dragged?.link?.collectionId!==collectionId || dragged.link.id===link.id)return
    e.preventDefault()
    e.dataTransfer.dropEffect='move'
    clearTarget(card)
    card.classList.add(after(e)?'insertAfter':'insertBefore')
  }
  card.ondragleave=e=>{if(!card.contains(e.relatedTarget))clearTarget(card)}
  card.ondrop=e=>{
    if(dragged?.link?.collectionId!==collectionId)return
    e.stopPropagation?.()
    e.preventDefault()
    const id=dragged?.link?.id
    endDrag()
    if(id)return run(()=>moveCard(id,link.id,after(e),grid,collectionId))
  }
  a.onkeydown=e=>{
    if(!e.altKey || !['ArrowLeft','ArrowRight'].includes(e.key))return
    e.preventDefault()
    const ids=visibleIds(grid),right=e.key==='ArrowRight'
    const anchor=ids[ids.indexOf(link.id)+(right?1:-1)]
    if(anchor)return run(()=>moveCard(link.id,anchor,right,grid,collectionId))
  }
}

function cancelHover(){
  clearTimeout(hoverTimer)
  hoverGroup=null
}
if(board){
  document.addEventListener?.('keydown',e=>{if(e.key==='Escape' && dragged)endDrag()})
  let frame,velocity=0,lastEvent=0
  function edgeScroll(now){
    frame=null
    if(!dragged || !velocity || now-lastEvent>500)return
    layout.scroller('center').scrollTop+=velocity
    frame=requestAnimationFrame(edgeScroll)
  }
  $('centerPane').addEventListener?.('dragleave',e=>{
    if(!$('centerPane').contains(e.relatedTarget))velocity=0
  })
  $('centerPane').addEventListener?.('dragover',e=>{
    if(!dragged)return
    const pane=layout.scroller('center')
    const rect=pane.getBoundingClientRect()
    const top=e.clientY-rect.top,bottom=rect.bottom-e.clientY
    velocity=Math.min(10,Math.max(0,Math.ceil((44-Math.min(top,bottom))/5)))*(top<bottom?-1:1)
    lastEvent=performance.now()
    if(velocity && !frame)frame=requestAnimationFrame(edgeScroll)
  })
}
function endDrag() {
  cancelHover()
  $('addFolder').classList.remove('target')
  delete $('workspace').dataset.drag
  for(const card of $('links').children) clearTarget(card)
  for(const el of document.querySelectorAll?.('#groups .insertBefore,#groups .insertAfter,#groups .target')||[]){
    clearTarget(el)
    el.classList.remove('target')
  }
  dragged?.source.classList.remove('dragging')
  dragged=null

}
function draggable(source,record) {
  source.draggable=true
  source.ondragstart=e=>{
    if(busy||(record.link&&$('centerPane').classList.contains?.('selecting'))) {e.preventDefault();return}
    dragged={...record,source}
    if(record.item)dragged.items=source.querySelector?.('input')?.checked?selectedTabs():[record.item]
    e.dataTransfer.effectAllowed=record.link?'move':'copy'
    e.dataTransfer.setData('application/x-shelf',record.link?'bookmark':'tab')
    $('workspace').dataset.drag=record.link?'move':'copy'
    source.classList.add('dragging')
  }
  source.ondragend=endDrag
}

function notice(text){
  $('offline').hidden=!text
  $('offline').textContent=text
}
function useCopy(copy){
  cache=copy
  offline=localLibrary(copy)
  const count=copy.pending?.length||0
  notice(count ? count+' local change'+(count===1?'':'s')+' · Syncs automatically when connected' :
    'Offline · Saved '+new Date(copy.time).toLocaleString()+' · Reconnecting automatically')
}
function wake(force=false){
  void remote('wake',{force}).catch(e=>notice(e.message))
}
function watchConnection(){
  globalThis.addEventListener?.('online',()=>wake(true))
  globalThis.addEventListener?.('offline',async()=>{
    try{
      const copy=await remote('snapshot')
      if(copy)useCopy(copy)
    }catch(e){notice(e.message)}
  })
  ext.storage?.onChanged?.addListener(changes=>{
    const state=changes.syncState?.newValue
    if(state?.key===key && state.error){notice(state.error);return}
    const copy=changes.offlineCopy?.newValue
    if(!copy || copy.key!==key)return
    if(copy.pending?.length){useCopy(copy);return}
    if(!state?.time || state.key!==key)return
    if(!offline){notice('');return}
    // Switch to the new server IDs without discarding a form in progress.
    const resume=()=>{
      if(busy || dragged || (board && ($('editor').open || $('naming').open || $('folderEditor').open||$('moving').open))){setTimeout(resume,300);return}
      if(cache?.time>copy.time || cache?.pending?.length && cache!==old)return
      const id=Number($('dest').value)
      offline=cache=null
      folders=copy.folders
      prefs?.remap(copy.ids)
      renderFolders(copy.ids?.[id] || id)
      notice('')
      if(!board)return
      void loadTags(true)
      if(searchOrigin?.id)searchOrigin.id=copy.ids?.[searchOrigin.id]||searchOrigin.id
      if(current?.id || current?.query || current?.tagId || current?.duplicates){
        const filter=current.id?{id:copy.ids?.[current.id] || current.id}:current
        void run(()=>browse(filter))
      }else showGroups()
    }
    const old=cache
    resume()
  })
  wake(!!offline)
}
function setupMenu(){
  const menu=$('extraActions')
  menu.onbeforetoggle=e=>{
    if(e.newState!=='open')return
    const r=$('extras').getBoundingClientRect()
    menu.style.left=Math.max(6,Math.min(innerWidth-198,r.right-192))+'px'
    menu.style.top=Math.max(6,Math.min(r.bottom+4,innerHeight-172))+'px'
  }
  menu.onclick=()=>menu.hidePopover()
}

async function run(action) {
  if (busy) return
  const prior=document.activeElement
  busy = true
  $('workspace').inert = true
  if (board) $('search').inert = true
  $('workspace').setAttribute('aria-busy','true')
  try { await action() }
  catch (e) { status(e.message,true) }
  finally {
    busy = false
    $('workspace').setAttribute('aria-busy','false')
    $('workspace').inert = false
    if (board) $('search').inert = false
    const next=focusNext
    focusNext=null
    if(next)next.focus()
    else if(document.activeElement===document.body && prior?.isConnected)prior.focus({preventScroll:true})
  }
}

function destination() {
  $('dest').sync?.()
  $('newLabel').hidden = !!$('dest').value
}
function dropTarget(button,f) {
    button.ondragover = e => {
      if (dragged && dragged.link?.collectionId!==f.id) {
        e.preventDefault()
        e.dataTransfer.dropEffect=dragged.link?'move':'copy'
        button.classList.add('target')
        if(hoverGroup!==button){
          cancelHover()
          hoverGroup=button
          hoverTimer=setTimeout(()=>button.querySelector?.('.disclosure[aria-expanded="false"]')?.click(),650)
        }
      }
    }
    button.ondragleave = e => { if(!button.contains(e.relatedTarget)){button.classList.remove('target');if(hoverGroup===button)cancelHover()} }
    button.ondrop = e => {
      e.preventDefault()
      // Ignore external URLs and untrusted dataTransfer contents.
      const active=dragged
      endDrag()
      if (active && active.link?.collectionId!==f.id) return run(() => active.link ? actions.move(active.link,f.id) : save(active.items,f.id))
    }
}
function renderFolders(id) {
  $('dest').replaceChildren(new Option('+ New collection', ''))
  for(const f of folders)$('dest').add(new Option(label(f),String(f.id)))
  $('dest').value = id || ''
  destination()
}

// Retain one accessible link per item for tab navigation, selection and
// server ordering. Only mount expensive contents near the viewport.
const virtual=board&&globalThis.IntersectionObserver?new IntersectionObserver(entries=>{
  for(const {target:card,isIntersecting} of entries){
    if(!card.isConnected){virtual.unobserve(card);continue}
    if(isIntersecting)mount(card)
    else if(!card.matches(':focus-within,.dragging')&&card.dataset.ready){
      const a=card.firstChild
      a.replaceChildren()
      card.replaceChildren(a)
      delete card.dataset.ready
    }
  }
},{rootMargin:'500px'}):null

function mount(card){
  if(card.dataset.ready)return
  card.dataset.ready='true'
  const {record:link}=card
  const a=card.firstChild||card.children[0]
  const url=webURL(link.url),host=new URL(url).hostname
  const domain=node('small','','domain')
  domain.append(node('span',link.name,'domainName'))
  const mark=node('span',host.replace(/^www\./,'')[0]?.toUpperCase()||'•','mark')
  mark.setAttribute('aria-hidden','true')
  domain.prepend(mark)
  a.append(domain,node('strong',link.description||host))
  if(card.origin)a.append(node('small',card.origin,'originFolder'))
  if(document.body?.append){
    a.dataset.host=host
    const tags=(link.tags||[]).filter(Boolean)
    if(tags.length){
      const chips=node('span','','chips')
      for(const name of tags.slice(0,2))chips.append(node('span',name))
      if(tags.length>2)chips.append(node('span','+'+(tags.length-2)))
      chips.title=tags.join(', ')
      a.title=link.name+' · '+url+' · '+chips.title
      a.append(chips)
    }
  }
  actions.attach(card,link)
  if(document.body?.append)bulk.append(card)
  paint(mark,url)
}
function renderCards(rows,grid,collectionId){
  for(const link of rows){
    const url=webURL(link.url)
    if(!url)continue
    const card=node('article','','card')
    card.record=link
    if(!collectionId)card.origin=folders.find(f=>f.id===link.collectionId)?.name
    const a=node('a','','cardLink')
    a.draggable=false
    a.href=url
    a.target='_blank'
    a.rel='noopener noreferrer'
    a.title=link.name+' · '+url
    a.setAttribute('aria-label',a.title+(link.tags?.length?' · '+link.tags.join(', '):''))
    cardOrder(card,link,a,grid,collectionId)
    card.append(a)
    draggable(card,{link})
    grid.append(card)
    if(virtual&&(grid.childElementCount>80||document.getElementsByClassName('card').length>180)){
      card.dataset.virtual='true'
      a.onfocus=()=>mount(card)
      card.onpointerenter=()=>mount(card)
      virtual.observe(card)
    }else mount(card)
  }
}
function clearView(){
  virtual?.disconnect()
  bulk.finish()
  $('scope').hidden=true
  $('matches').hidden=true
  $('matches').replaceChildren()
}

let windowRevision=0
async function windowSnapshot(){
  const ticket=++windowRevision
  const current=await ext.tabs.query({currentWindow:true})
  const owner=current.find(t=>!t.incognito)?.windowId
  const groups=Number.isInteger(owner)?groupTabs(await ext.tabs.query({windowType:'normal'}),owner):[]
  if(ticket!==windowRevision)return snapshot
  ownerId=owner
  knownWindows=groups
  const select=$('windowChoice')
  const missing=windowId!==undefined&&!groups.some(([id])=>id===windowId)
  if(missing){
    windowId=undefined
    status('Window closed. Switched to the current window.')
  }
  $('windows').hidden=groups.length<2
  const options=groups.map(([id,tabs],i)=>new Option((id===owner?'Current window':'Window '+(i+1))+' · '+capture(tabs).items.length,String(id)))
  select.replaceChildren(...options)
  select.value=String(windowId??owner)
  select.sync?.()
  const tabs=groups.find(([id])=>id===(windowId??owner))?.[1]||current
  const result=capture(tabs.filter(t=>t.url!==ext.runtime.getURL('board.html')))
  const pinned=new Set(tabs.filter(t=>t.pinned&&!t.incognito).map(t=>webURL(t.url)))
  for(const item of result.items)if(pinned.has(item.url))item.pinned=true
  result.items.sort((a,b)=>Number(!!b.pinned)-Number(!!a.pinned))
  result.window=windowId??owner
  if(current?.query&&!current.scoped)showMatches(current.query)
  return result
}

function selectedTabs(){
  return [...$('tabs').querySelectorAll(':checked')].map(b=>snapshot.items[b.value])
}
function showMatches(query){
  const q=query.toLowerCase(),root=$('matches')
  root.replaceChildren()
  function group(name,rows,label,go){
    if(!rows.length)return
    root.append(node('h2',name+' · '+rows.length))
    const list=node('div','','matchList')
    for(const row of rows){
      const btn=node('button',label(row),'quiet')
      btn.title=btn.textContent
      btn.onclick=()=>run(()=>go(row))
      list.append(btn)
    }
    root.append(list)
  }
  const matches=v=>v?.toLowerCase().includes(q)
  group('Open tabs',knownWindows.flatMap(([,tabs])=>tabs).filter(t=>webURL(t.url)&&(matches(t.title)||matches(t.url))),
    t=>'↗  '+(t.title||t.url),async t=>{
      const live=await ext.tabs.get(t.id)
      check(!live.incognito&&live.url===t.url,'Tab changed. Search again.')
      await ext.tabs.update(t.id,{active:true})
      await ext.windows.update(live.windowId,{focused:true})
    })
  group('Collections',folders.filter(f=>matches(f.name)),f=>'▱  '+f.name,f=>browse({id:f.id}))
  group('Tags',[...knownTags].filter(([,t])=>matches(t.name)),([,t])=>'# '+t.name,([id,t])=>browse({tagId:id,tagName:t.name}))
  root.hidden=!root.childElementCount
  if(!root.hidden)root.append(node('h2','Bookmarks'))
}

async function more() {
  const iterator=stream
  const {value,done} = await iterator.next()
  if(iterator!==stream)return
  $('more').hidden = done
  renderCards(value || [],$('links'),current.id)
  $('empty').hidden = !!$('links').childElementCount
  $('empty').textContent = (current.query || current.tagId) ? 'No matching web links. Try another search.' :
    'No web links here yet. Choose a tab to save or drag one onto the collection.'
  status($('links').childElementCount + ' web links loaded' + (done ? '.' : ' · More may be available.'))
}

function showGroups(){
  clearView()
  searchOrigin=null
  cancelSearch()
  stream=null
  const origin=current?.id
  overview?.disconnect()
  current={}
  layout.show('center')
  layout.scroller('center').scrollTop=0
  $('query').value=''
  $('links').replaceChildren()
  $('links').hidden=$('open').hidden=$('orderHint').hidden=$('more').hidden=true
  $('empty').hidden=!!folders.length
  $('empty').textContent='Add a collection to start saving tabs.'
  $('groups').hidden=$('tools').hidden=false
  $('home').hidden=true
  $('editCurrent').hidden=true
  $('heading').title=$('heading').textContent='Collections'
  $('folderCount').hidden=false
  $('libraryTotal').textContent=$('folderCount').textContent=String(folders.length)

  filterTags()
  if(starred){
    const count=arrange(folders,prefs.flags,true).length
    $('heading').title=$('heading').textContent='Starred'
    $('folderCount').textContent=String(count)
    $('empty').hidden=count>0
    $('empty').textContent='Star a collection in All collections to see it here.'
  }
  overview=collectionView({prefs,folders,starred,onStar:showGroups,read,renderCards,dropTarget,open:id=>run(()=>browse({id}))})
  if(origin)focusNext=$('focus-'+origin) || $('heading')
  status('')
}

async function browse(filter,live=false) {
  if(!live)cancelSearch()
  clearView()
  if(!filter.query)searchOrigin=null
  if(filter.query){
    if(!filter.scoped)showMatches(filter.query)
    const scopeName=searchOrigin?.tagName||folders.find(f=>f.id===searchOrigin?.id)?.name
    if(scopeName){
      $('scope').hidden=false
      $('inside').textContent='In '+scopeName
      $('globalSearch').setAttribute('aria-pressed',String(!filter.scoped))
      $('inside').setAttribute('aria-pressed',String(!!filter.scoped))
    }
  }
  const ticket=revision
  overview?.disconnect()
  overview=null
  $('groups').replaceChildren()
  $('groups').hidden=$('tools').hidden=true
  $('links').hidden=false
  $('home').hidden=false
  $('folderCount').hidden=true
  current = filter
  layout.show('center')
  layout.scroller('center').scrollTop=0
  filterTags()
  $('orderHint').hidden=!filter.id
  if(filter.tagId)$('query').value=''
  $('links').replaceChildren()
  $('more').hidden = true
  const f = folders.find(x => x.id === filter.id)
  $('open').hidden = $('editCurrent').hidden = !f
  if (f) {
    $('query').value = ''
    $('dest').value = f.id
    destination()
  }

  $('heading').textContent = f ? f.name : filter.tagId ? '# '+filter.tagName : 'Results for “' + filter.query + '”'
  $('heading').title=$('heading').textContent
  if(!live)focusNext=$('heading')
  $('empty').hidden=true
  if(filter.duplicates){
    stream=null
    $('heading').textContent=$('heading').title='Duplicates'
    $('query').value=''
    status('Checking for repeated URLs…')
    const rows=[]
    const copy=offline?cache:automatic?await remote('snapshot'):null
    if(copy)for(const link of copy.rows)rows.push(link)
    else for(const [i,folder] of folders.entries()){
      status('Checking collection '+(i+1)+' of '+folders.length)
      for(const link of await all(folder.id))rows.push(link)
    }
    const groups=repeats(rows)
    for(const group of groups){
      const title=node('h2',group[0].url,'duplicateTitle')
      title.title=group[0].url
      $('links').append(title)
      renderCards(group,$('links'))
    }
    $('empty').hidden=!!groups.length
    $('empty').textContent='No repeated web addresses.'
    status(groups.length+' repeated URLs · Exact matches only'+(copy?' · Cached '+new Date(copy.time).toLocaleString():''))
    return
  }
  stream = filter.scoped&&searchOrigin?insidePages(searchOrigin,filter.query,ticket):!live?read(filter):libraryPages(async(op,m)=>{
    if(ticket!==revision)return {rows:[],next:null}
    const result=await api(op,m)
    if(ticket!==revision)throw Error('Search superseded.')
    return result
  },filter,folders,message=>{if(ticket===revision)status(message)})
  status('Loading links…')
  await more()
}

async function* insidePages(scope,query,ticket){
  let matches=[]
  for await(const rows of read(scope)){
    if(ticket!==revision)return
    for(const link of rows){
      if([link.name,link.description,link.url,...link.tags||[]].some(field=>field?.toLowerCase().includes(query.toLowerCase())))matches.push(link)
      if(matches.length>=60){yield matches;matches=[]}
    }
  }
  if(matches.length)yield matches
}

async function all(id) {
  const links = []
  for await (const part of read({id})) links.push(...part)
  return links
}

async function restore() {
  status('Reading the complete collection…')
  const urls = [...new Set((await all(current.id)).map(x => webURL(x.url)).filter(Boolean))]
  check(urls.length, 'No web links to open.')
  if (!await ask('Open all bookmarks?',urls.length+' unique links will open in background tabs.','Open all')) {
    status('Cancelled.')
    return
  }
  let failed = 0
  for (const url of urls) {
    try { await ext.tabs.create({url,active:false}) } catch { failed++ }
  }
  status((urls.length-failed) + ' opened · ' + failed + ' failed.',failed > 0)
}

async function save(items,id,name) {
  check(items.length, 'Select at least one eligible tab.')
  const tags = parseTags(board && $('saveFields').hidden ? '' : $('tags').value)
  let summary = '0 confirmed'
  let folder = folders.find(x => x.id === id)
  if(board&&snapshot.window!==undefined){
    const fresh=await ext.tabs.query({windowId:snapshot.window})
    const urls=new Set(capture(fresh).items.map(t=>t.url))
    check(items.every(item=>urls.has(item.url)),'Tabs changed. Check the selected window before saving.')
  }
  if (!folder) check(name?.trim(), 'Name the new collection.')
  if (folder?.isPublic && !await ask('Save publicly?',label(folder)+' is public. Anyone with access to this collection can see the saved links.','Save publicly')) return
  // One lock across extension documents. The server remains authoritative
  // across devices. Closing the page cancels remaining work, never rolls back.
  await navigator.locks.request('shelf-save',{ifAvailable:true},async lock => {
    check(lock, 'Another save is running. Try again when it finishes.')
    try {
      status('Checking destination… Keep this view open.')
      if (!folder) {
        folder = await api('create',{name})
        folders.unshift(folder)
        renderFolders(folder.id)
        $('newName').value = ''
      }
      const existing = await all(folder.id)
      await saveBatch(items, existing,
        item => api('add',{item,id:folder.id,tags,publicApproved:!!folder.isPublic}),
        (saved,skipped) => {
          summary = saved + ' saved · ' + skipped + ' already present'
          status(summary + ' of ' + items.length + ' · Keep this view open.')
        })
    } catch (e) {
      throw new Error(summary + ' of ' + items.length + '. ' + e.message +
        ' Check ' + (folder ? label(folder) : 'Linkwarden') + ' before retrying.')
    }
  })
  const result = summary + ' in ' + label(folder) + '.'
  if (board) {
    if(tags.length) void loadTags(true)
    try { await browse({id:folder.id}) }
    catch (e) { throw new Error(result + ' Refresh failed. ' + e.message) }
  }
  status(result)
}

function selection() {
  const count = $('tabs').querySelectorAll(':checked').length
  const reveal=$('saveFields').hidden && count
  $('saveFields').hidden=$('saveBar').hidden=!count
  if(reveal)document.activeElement?.closest?.('.tab')?.scrollIntoView({block:'nearest'})
  $('save').disabled = count === 0
  $('save').textContent = count ? 'Save ' + count + (count === 1 ? ' tab' : ' tabs') : 'Select tabs to save'
}

function renderTabs(selected=new Set(),focused) {
  const {items,skipped,repeated} = snapshot
  if (!board) {
    $('title').textContent = items[0]?.name || 'This tab cannot be saved'
    $('url').textContent = items[0]?.url || 'Open a regular HTTP or HTTPS page.'
    $('save').disabled = !items.length
    return
  }
  $('tabs').replaceChildren()
  $('tabCount').textContent=String(items.length)
  $('count').textContent = items.length + ' tabs · ' + skipped + ' excluded · ' + repeated + ' repeats'
  items.forEach((item,i) => {
    if(item.pinned&&!i)$('tabs').append(node('small','Pinned','tabSection'))
    if(!item.pinned&&items[i-1]?.pinned)$('tabs').append(node('small','Other tabs','tabSection'))
    const row = node('label','','tab')
    row.title = item.url
    draggable(row,{item})
    const box = document.createElement('input')
    box.type = 'checkbox'
    box.checked = selected.has(item.url)
    box.value = i
    box.onchange = selection
    const text = node('span',item.name)
    text.append(node('small',new URL(item.url).hostname))
    const host=new URL(item.url).hostname
    const icon=node('i',host.replace(/^www\./,'')[0]?.toUpperCase()||'•','tabIcon')
    icon.setAttribute('aria-hidden','true')
    const src=(!offline && tabIcon(ext,item)) || 'icons/linkwarden.svg'
    if(src) {
      const img=node('img','')
      img.alt=''
      img.draggable=false
      img.referrerPolicy='no-referrer'
      img.loading='lazy'
      icon.append(img)
      img.onerror=()=>{img.onerror=null;img.src='icons/linkwarden.svg'}
      img.onload=()=>icon.replaceChildren(img)
      img.src=src
    }
    row.append(box,icon,text)
    $('tabs').append(row)
    if(item.url===focused) box.focus({preventScroll:true})
  })
  if(!items.length){
    const empty=node('div','','emptyTabs')
    empty.append(node('b','No tabs to save'),node('p','Open an HTTP or HTTPS page in this window to see it here.'))
    $('tabs').append(empty)
  }
  selection()
  $('session').disabled = !items.length
}

$('connect').onclick = $('settings').onclick = () => run(() => ext.runtime.openOptionsPage())
$('dest').onchange = destination
$('save').onclick = () => run(() => {
  const items = board ? [...$('tabs').querySelectorAll(':checked')].map(b => snapshot.items[b.value]) : snapshot.items
  return save(items,Number($('dest').value),$('newName').value)
})
if (board) {
  const nameDialog=$('naming')
  const launchEditor=folderEditor({api,run,updated:result=>{
    const folder=folders.find(f=>f.id===result.id)
    Object.assign(folder,result)
    const scroll=layout.scroller('center').scrollTop
    renderFolders($('dest').value)
    if(overview){
      overview.refreshHeading(folder)
      layout.scroller('center').scrollTop=scroll
      focusNext=$('edit-folder-'+result.id)
    }else{
      $('heading').title=$('heading').textContent=result.name
      focusNext=$('editCurrent')
    }
    status(offline?'Collection saved locally.':'Collection updated.')
  }})
  const editFolder=folder=>{cancelSearch();launchEditor(folder)}
  $('groups').addEventListener?.('click',e=>{
    const button=e.target.closest('[data-edit-folder]')
    if(button)editFolder(folders.find(f=>f.id===Number(button.dataset.editFolder)))
  })
  $('editCurrent').onclick=()=>editFolder(folders.find(f=>f.id===current.id))
  function nameCollection(session,items=snapshot.items,dropped=false){
    cancelSearch()
    $('nameHeading').textContent=dropped?'New collection from tabs':session?'Save window':'Add collection'
    $('nameSubmit').textContent=session?'Save '+items.length+(items.length===1?' tab':' tabs'):'Create'
    $('folderName').value=session&&!dropped?sessionName():''
    nameDialog.showModal()
    $('folderName').select()
    $('nameForm').onsubmit=e=>{
      e.preventDefault()
      const name=$('folderName').value.trim()
      if(!name)return $('folderName').focus()
      nameDialog.close()
      return run(()=>session?save(items,0,name):createCollection(name))
    }
  }
  $('nameCancel').onclick=()=>nameDialog.close()
  $('addFolder').onclick=()=>nameCollection(false)
  $('session').onclick=()=>nameCollection(true)
  $('addFolder').ondragover=e=>{
    if(!dragged?.items)return
    e.preventDefault()
    e.dataTransfer.dropEffect='copy'
    $('addFolder').classList.add('target')
  }
  $('addFolder').ondragleave=()=>$('addFolder').classList.remove('target')
  $('addFolder').ondrop=e=>{
    if(!dragged?.items)return
    e.preventDefault()
    const items=dragged.items
    endDrag()
    nameCollection(true,items,true)
  }
  $('windowChoice').onchange=()=>run(async()=>{
    const id=Number($('windowChoice').value)
    windowId=id===ownerId?undefined:id
    snapshot=await windowSnapshot()
    renderTabs()
    layout.scroller('tabs').scrollTop=0
  })
  $('stars').onclick=()=>run(()=>{starred=true;showGroups()})
  $('duplicates').onclick=()=>run(()=>browse({duplicates:true}))
  function clearSearch(){
    const prior=searchOrigin
    if(prior?.tagId||prior?.id||prior?.duplicates)return run(()=>browse(prior))
    showGroups()
  }
  document.addEventListener?.('keydown',e=>{
    if(document.querySelector?.('dialog[open]')||busy || e.ctrlKey || e.metaKey || e.altKey || $('editor').open || nameDialog.open || $('folderEditor').open || $('search').hidden)return
    if(e.key==='/' && !e.target.matches('input,textarea,select,[contenteditable]')){
      e.preventDefault()
      layout.show('center')
      $('query').focus()
      $('query').select()
    }else if(e.key==='Escape' && e.target===$('query')){
      e.preventDefault()
      cancelSearch()
      $('query').value=''
      if(current?.query)return clearSearch()
      else $('query').blur()
    }
  })
  $('allCollections').onclick=()=>run(()=>{starred=false;showGroups()})
  $('home').onclick=()=>run(()=>{focusNext=$('heading');showGroups()})
  async function createCollection(name){
    check(name.trim() && name.length<=2048,'Enter a collection name up to 2048 characters.')
    const folder=await api('create',{name:name.trim()})
    folders.unshift(folder)
    renderFolders(folder.id)
    await browse({id:folder.id})
  }
  $('tagMore').onclick=()=>loadTags()
  $('tagFilter').oninput=filterTags
  $('refresh').onclick = () => {
    if(busy)return
    try{
      sessionStorage.setItem('shelf.refresh',JSON.stringify({key,id:current?.id,query:current?.query}))
    }catch{}
    location.reload()
  }
  $('more').onclick = () => run(async()=>{
    const previous=$('links').childElementCount
    await more()
    const next=$('links').children[previous]?.children[0]
    if(next)setTimeout(()=>next.focus(),0)
  })
  $('open').onclick = () => run(restore)
  const input=$('query')
  function search(now=false,scoped=!!current?.scoped){
    cancelSearch()
    const ticket=revision
    const query=input.value.trim()
    if(current?.query){stream=null;$('more').hidden=true}
    if(!query){
      if(current?.query)return clearSearch()
      return
    }
    if(!current?.query)searchOrigin=current
    const start=async()=>{
      if(ticket!==revision || busy)return
      try{await browse({query,scoped},true)}
      catch(e){if(ticket===revision)status(e.message,true)}
    }
    if(now)return start()
    searchTimer=setTimeout(start,220)
  }
  $('globalSearch').onclick=()=>search(true,false)
  $('inside').onclick=()=>search(true,true)
  input.oncompositionstart=cancelSearch
  input.oncompositionend=()=>search()
  input.oninput=e=>{if(!e.isComposing)search()}
  $('search').onsubmit=e=>{e.preventDefault();return search(true)}
} else {
  const sidebar=$('sidebar')
  sidebar.hidden=!(ext.sidePanel?.open||ext.sidebarAction?.open)
  sidebar.onclick=async()=>{
    try{
      if(ext.sidebarAction)await ext.sidebarAction.open()
      else await ext.sidePanel.open({windowId:ownerId})
    }catch(e){status(e.message,true)}
  }
  $('board').onclick = () => run(() => ext.tabs.create({url:ext.runtime.getURL('board.html')}))
}

run(async () => {
  const state = await call('status')
  key = state.key
  if (!key) {
    status('')
    $('welcome').hidden = false
    return
  }
  if(board)snapshot=await windowSnapshot()
  else {
    const tabs=await ext.tabs.query({currentWindow:true,active:true})
    ownerId=tabs[0]?.windowId
    snapshot=capture(tabs.filter(t=>t.url!==ext.runtime.getURL('board.html')))
  }
  automatic=state.supportsOffline
  if(automatic){
    const copy=await remote('snapshot',{initial:true})
    savedIds=copy?.ids||{}
    if(copy && (navigator.onLine===false || copy.pending?.length || copy.unreachable))useCopy(copy)
  }
  try{folders=await api('collections')}
  catch(e){
    if(e.network && automatic){
      ext.storage?.onChanged?.addListener(changes=>{
        if(changes.offlineCopy?.newValue?.key===key)location.reload()
      })
      globalThis.addEventListener?.('online',()=>wake(true))
      wake(true)
      throw Error('Waiting for Linkwarden to finish the first download. Shelf will retry automatically.')
    }
    throw e
  }
  if(automatic)watchConnection()
  if(board)setupMenu()
  if(!offline)void toolbar(ext,state.base,key,call)
  renderFolders(folders[0]?.id)
  renderTabs()
  $('workspace').hidden = false
  status(offline?'Changes are saved locally.':'Connected to '+state.base)
  if (board) {
    $('search').hidden = false
    void loadTags(true)
    if (ext.tabs.onUpdated) {
      const stop=watchTabs(ext,next=>{
        if (JSON.stringify(snapshot)===JSON.stringify(next)) return
        const root=$('tabs')
        const chosen=next.window!==snapshot.window?new Set():new Set([...root.querySelectorAll(':checked')].map(b=>snapshot.items[b.value]?.url))
        const focus=root.contains(document.activeElement) ? snapshot.items[document.activeElement.value]?.url : null
        const pane=layout.scroller('tabs')
        const scroll=pane.scrollTop
        snapshot=next
        renderTabs(chosen,focus)
        pane.scrollTop=scroll
      },()=>!!dragged || busy,message=>status(message,true),110,windowSnapshot)
      globalThis.addEventListener?.('pagehide',stop,{once:true})
    }
    let warning
    prefs=await preferences(ext.storage?.local,key,folders,message=>{
      warning=message
      status(message,true)
    },savedIds)
    splitters($,prefs)
    for(const [id,flag,name] of [['toggleLibrary','hideLibrary','tags'],['toggleTabs','hideTabs','open tabs']]){
      let collapsed
      const apply=hidden=>{
        collapsed=hidden
        $('workspace').classList.toggle(flag,hidden)
        $(id).setAttribute('aria-expanded',String(!hidden))
        $(id).title=(hidden?'Show ':'Hide ')+name
        $(id).setAttribute('aria-label',$(id).title)
      }
      const narrow=globalThis.matchMedia?.('(min-width:900px) and (max-width:1099px)')
      const adapt=()=>apply(prefs.flags[flag] ?? (flag==='hideLibrary' && !!narrow?.matches))
      adapt()
      narrow?.addEventListener('change',adapt)
      $(id).onclick=()=>{
        const hidden=!collapsed
        apply(hidden)
        prefs.save({[flag]:hidden})
      }
    }
    showGroups()
    let restoreView
    try{
      restoreView=JSON.parse(sessionStorage.getItem('shelf.refresh'))
      sessionStorage.removeItem('shelf.refresh')
    }catch{}
    if(restoreView?.key===key){
      if(folders.some(f=>f.id===restoreView.id))await browse({id:restoreView.id})
      else if(restoreView.query){
        $('query').value=restoreView.query
        await browse({query:restoreView.query})
      }else focusNext=$('refresh')
    }
    if(warning)status(warning,true)
  }
})

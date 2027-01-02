import type {API,Data,ViewResults,Folder,Link,Stream,Query,Windows,ActiveDrag,Card} from './view.js'
import {accountPanel} from './account.js'
import {canvas,recentLinks} from './canvas.js'
import {arrange,repeats} from './workspace.js'
import {splitters} from './splitters.js'
import {navigation} from './navigation.js'
import {tabPanel} from './tabs.js'
import {cardView} from './cards.js'
import {insidePages,previewRead} from './library.js'
import {selectionTools} from './selection.js'
import {enhanceSelect} from './picker.js'
import {folderEditor} from './folder-editor.js'
import {localLibrary} from './offline.js'
import {writes,resolveIds} from './journal.js'
import {setupLayout} from './layout.js'
import {toolbar} from './brand.js'
import {editor,folderMark} from './board-tools.js'
import {placement,verifyPrefix} from './order.js'
import {libraryPages} from './links.js'
import {capture, errorMessage, check, parseTags, saveBatch, webURL} from './core.js'
import {ask, ext, $, status, call, node} from './shared.js'
import {collectionView} from './overview.js'
import {preferences} from './preferences.js'

type Snapshot=import('./journal.js').Snapshot
type Item=import('./models.js').SavedTab

export function start(){
  let overview:ReturnType<typeof collectionView>|null=null,prefs:Awaited<ReturnType<typeof preferences>>,searchTimer:number|undefined,revision=0
  function cancelSearch(){
    clearTimeout(searchTimer)
    revision++
  }
  const board = !!$('groups')
  const layout=board ? setupLayout($) : null
  for(const id of ['sortGroups','dest','editDest','iconWeight','windowChoice','bulkDest','bookmarkDest'] as const)enhanceSelect($(id))
  let key:string,folders:Folder[],stream:Stream|null=null,current:Query,dragged:ActiveDrag|null=null,busy=false
  let preview:Snapshot|null=null, offline:ReturnType<typeof localLibrary>|null=null, cache:Snapshot|null=null, automatic=false
  let focusNext:HTMLElement|null=null, hoverTimer:number|undefined, hoverGroup:HTMLElement|null=null
  async function request(op:keyof Data,data:object={}):Promise<unknown>{
    if(writes.has(op))preview=null
    if(op==='favicon')return remote(op,{...data,cachedOnly:!!offline})
    if(!offline){
      try{return await remote(op,data)}
      catch(e){
        if(!automatic || !(e instanceof Error && 'network' in e && e.network))throw e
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
    const params=resolveIds(cache!,{...data} as Query)
    if(params.tagName)delete params.tagId
    return offline!(op,{...params,cursor:Number(params.cursor??0)})
  }
  // The bridge validates the payload again at the worker boundary. Only reads
  // and staged writes can use the local implementation.
  const api=request as API
  function remote<K extends keyof Data>(op:K,data:object={}):Promise<ViewResults[K]>{
    return call(op,{...data,key} as import('./messaging.js').Inputs[K]) as Promise<ViewResults[K]>
  }
  const label = (f:Folder) => f.name + ' · #' + f.id + (f.isPublic ? ' · public' : '')
  const sessionName = () => 'Session · ' + new Date().toLocaleString()
  async function* read(filter:Query,ticket?:number):Stream{
    const active=()=>ticket===undefined || ticket===revision
    const pages=libraryPages(async(op,m)=>{
      if(!active())return {rows:[],next:null}
      const result=await api(op,m)
      if(!active())throw Error('Search superseded.')
      return result
    },filter,folders,message=>{if(active())status(message)})
    for await(const rows of pages){
      const links:Link[]=[]
      for(const row of rows){
        if(row.url && webURL(row.url))links.push({...row,url:row.url,collectionId:row.collectionId??filter.id??0})
      }
      yield links
    }
  }
  let knownWindows:Windows=[],savedIds:Record<number,number>={},starred=false,searchOrigin:Query|null=null
  const bulk=board && selectionTools({api,run,folders:()=>folders,label,refresh:id=>browse({id})})
  const actions=board && editor({api,run,pick:bulk.pick,browse:filter=>{void loadTags(true);return browse(filter)},folders:()=>folders,label})
  const {loadTags,filterTags,showMatches}=board ? navigation({
    api,run,browse,state:()=>({current,starred,knownWindows,folders})
  }) : {loadTags:async(_reset?:boolean)=>{},filterTags:()=>{},showMatches:(_query:string)=>{}}
  const cards=board && cardView({api,folders:()=>folders,actions,bulk,cardOrder,draggable})
  const renderCards=cards ? cards.renderCards : ()=>{}
  const tabs=tabPanel({
    board,run,layout:layout!,draggable,drag:()=>dragged,endDrag,blocked:()=>!!dragged||busy,
    windowsChanged(groups){
      knownWindows=groups
      if(current?.query&&!current.scoped)showMatches(current.query)
    }
  })

  const rail=board && typeof document.body?.append==='function' ? canvas({
    folders:()=>folders,currentId:()=>current?.id,label,icon:folderMark,drop:dropTarget,
    open:id=>run(()=>browse({id})),
    async save(item,id,name,tags){
      let saved:boolean|undefined=false,error:unknown
      await run(async()=>{
        try{saved=await save([item],id,name,tags)}
        catch(e){error=e}
      })
      if(error)throw error
      return !!saved
    }
  }):null

  const visibleIds=(grid=$('links'))=>[...grid.children].map(card=>Number((card as HTMLElement).dataset.link))
  async function moveCard(id:number,anchor:number,after:boolean,grid:HTMLElement,collectionId:number) {
    if(!collectionId)return
    const scroll=layout!.scroller('center').scrollTop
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
          const cards=new Map([...grid.children].map(card=>[Number((card as HTMLElement).dataset.link),card]))
          grid.replaceChildren(...plan.order.map(id=>cards.get(id)!))
        }else{
          await browse({id:collectionId})
          while(grid.childElementCount<ids.length && !$('more').hidden)await more()
        }
      }catch(e){throw Error('Order submitted. Refresh to verify. '+errorMessage(e))}
      const confirmed=visibleIds(grid)
      check(plan.order.every((id,i)=>id===confirmed[i]),
        'Linkwarden returned a different order. Check Custom Order and refresh.')
      status(offline?'Order saved locally.':'Order saved in Linkwarden.')
      layout!.scroller('center').scrollTop=scroll
      const focus=grid.children[plan.order.indexOf(id)]?.children[0] as HTMLElement|undefined
      setTimeout(()=>{
        focus?.focus({preventScroll:true})
        focus?.scrollIntoView?.({block:'nearest',inline:'nearest'})
      },0)
    })
  }

  function clearTarget(card:Element){
    card.classList.remove('insertBefore','insertAfter')
  }
  function cardOrder(card:Card,link:Link,a:HTMLAnchorElement,grid:HTMLElement,collectionId?:number){
    card.dataset.link=String(link.id)
    if(!collectionId)return
    const after=(e:DragEvent)=>{
      const rect=card.getBoundingClientRect()
      return prefs.flags.view==='listView'||prefs.flags.view==='columns'?e.clientY>=rect.top+rect.height/2:e.clientX>=rect.left+rect.width/2
    }
    card.ondragover=e=>{
      if(dragged?.link?.collectionId!==collectionId || dragged.link.id===link.id)return
      e.preventDefault()
      e.dataTransfer!.dropEffect='move'
      clearTarget(card)
      card.classList.add(after(e)?'insertAfter':'insertBefore')
    }
    card.ondragleave=e=>{if(!card.contains(e.relatedTarget as Node))clearTarget(card)}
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
    let frame:number|null=null,velocity=0,lastEvent=0
    function edgeScroll(now:number){
      frame=null
      if(!dragged || !velocity || now-lastEvent>500)return
      layout!.scroller('center').scrollTop+=velocity
      frame=requestAnimationFrame(edgeScroll)
    }
    $('centerPane').addEventListener?.('dragleave',e=>{
      if(!$('centerPane').contains(e.relatedTarget as Node))velocity=0
    })
    $('centerPane').addEventListener?.('dragover',e=>{
      if(!dragged)return
      const pane=layout!.scroller('center')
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
    for(const el of document.querySelectorAll?.('#groups .insertBefore,#groups .insertAfter,#groups .target,#railFolders .target')||[]){
      clearTarget(el)
      el.classList.remove('target')
    }
    for(const row of document.querySelectorAll?.<HTMLElement>('.tab[data-insert]')||[])delete row.dataset.insert
    dragged?.source.classList.remove('dragging')
    dragged=null

  }
  function draggable(source:HTMLElement,record:{item?:Item,link?:Link}) {
    source.draggable=true
    source.ondragstart=e=>{
      if(busy||(record.link&&$('centerPane').classList.contains?.('selecting'))) {e.preventDefault();return}
      dragged={...record,source}
      if(record.item)dragged.items=source.querySelector?.('input')?.checked?tabs.selected():[record.item]
      e.dataTransfer!.effectAllowed=record.link?'move':'copyMove'
      e.dataTransfer!.setData('application/x-shelf',record.link?'bookmark':'tab')
      $('workspace').dataset.drag=record.link?'move':'copy'
      source.classList.add('dragging')
    }
    source.ondragend=endDrag
  }

  function notice(text:string){
    if(rail){
      $('connection').classList.toggle('attention',!!text)
      $('syncLabel').textContent=text?(offline?(cache?.pending?.length?'Pending':'Offline'):'Sync issue'):'Synced'
      $('connection').title=text||'Last library synchronization completed'
    }
    $('offline').hidden=!text
    $('offline').textContent=text
  }
  function useCopy(copy:Snapshot){
    preview=null
    cache=copy
    offline=localLibrary(copy)
    const count=copy.pending?.length||0
    notice(count ? count+' local change'+(count===1?'':'s')+' · Syncs automatically when connected' :
      'Offline · Saved '+new Date(copy.time).toLocaleString()+' · Reconnecting automatically')
  }
  function wake(force=false){
    void remote('wake',{force}).catch(e=>notice(errorMessage(e)))
  }
  let pendingPreview:Snapshot|null=null
  function refreshPreview(copy:Snapshot){
    const prior=preview
    if(!prior || copy.time<prior.time || copy.time<(pendingPreview?.time??0))return
    pendingPreview=null
    if(JSON.stringify(prior.folders)===JSON.stringify(copy.folders) &&
       JSON.stringify(prior.rows)===JSON.stringify(copy.rows)){
      preview=copy
      return
    }
    pendingPreview=copy
    const apply=()=>{
      if(pendingPreview!==copy)return
      if(preview!==prior){pendingPreview=null;return}
      // Avoid rebuilding the active control while a user is editing or selecting.
      if(busy || dragged){setTimeout(apply,300);return}
      const dialog=document.querySelector?.('dialog[open]')
      const menu=document.querySelector?.(':popover-open')
      const focused=$('groups').contains?.(document.activeElement)
      const defer=(node:Element,event:string)=>node.addEventListener(event,()=>setTimeout(apply,0),{once:true})
      if(dialog)return defer(dialog,'close')
      if(menu)return defer(menu,'toggle')
      if(focused && document.activeElement)return defer(document.activeElement,'blur')
      if(!$('bulk').hidden)return defer($('finish'),'click')
      if($('query').value)return defer($('query'),'input')
      pendingPreview=null
      preview=copy
      folders=copy.folders
      const dest=Number($('dest').value)
      renderFolders(folders.some(f=>f.id===dest)?dest:'')
      const pane=layout!.scroller('center'),top=pane.scrollTop
      showGroups()
      requestAnimationFrame(()=>{if(preview===copy)pane.scrollTop=top})
      void loadTags(true)
    }
    apply()
  }
  function watchConnection(){
    globalThis.addEventListener?.('online',()=>wake(true))
    globalThis.addEventListener?.('offline',async()=>{
      try{
        const copy=await remote('snapshot')
        if(copy)useCopy(copy)
      }catch(e){notice(errorMessage(e))}
    })
    ext.storage?.onChanged?.addListener(changes=>{
      const state=changes.syncState?.newValue
      if(state?.key===key && state.error){notice(state.error);return}
      if(state?.key===key && state.offline && preview)useCopy(preview)
      else if(state?.key===key && state.offline && !offline)notice('Linkwarden is unreachable. Retrying automatically.')
      const copy=changes.offlineCopy?.newValue
      if(!copy || copy.key!==key)return
      if(copy.pending?.length){useCopy(copy);return}
      if(preview && !state){refreshPreview(copy);return}
      if(!state?.time || state.key!==key)return
      if(!offline){notice('');if(preview)refreshPreview(copy);return}
      // Switch to the new server IDs without discarding a form in progress.
      const resume=()=>{
        if(busy || dragged || (board && ($('editor').open || $('naming').open || $('folderEditor').open||$('moving').open||$('bookmarkDialog').open))){setTimeout(resume,300);return}
        if((cache?.time??0)>copy.time || cache?.pending?.length && cache!==old)return
        const id=Number($('dest').value)
        offline=cache=null
        folders=copy.folders
        prefs?.remap(copy.ids)
        renderFolders(copy.ids?.[id] || id)
        notice('')
        if(!board)return
        void loadTags(true)
        if(searchOrigin?.id)searchOrigin.id=copy.ids?.[searchOrigin.id]||searchOrigin.id
        if(current?.id || current?.query || current?.tagId || current?.duplicates || current?.recent){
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

  async function run(action:()=>unknown) {
    if (busy) return
    const prior=document.activeElement
    busy = true
    $('workspace').inert = true
    if (board) {$('search').inert = true;$('addBookmark').disabled=true}
    $('workspace').setAttribute('aria-busy','true')
    try { await action() }
    catch (e) { status(errorMessage(e),true) }
    finally {
      busy = false
      $('workspace').setAttribute('aria-busy','false')
      $('workspace').inert = false
      if (board) {$('search').inert = false;$('addBookmark').disabled=false}
      const next=focusNext
      focusNext=null
      if(next)next.focus()
      else if(document.activeElement===document.body && prior?.isConnected && prior instanceof HTMLElement)prior.focus({preventScroll:true})
    }
  }

  function destination() {
    $('dest').sync?.()
    $('newLabel').hidden = !!$('dest').value
  }
  function dropTarget(button:HTMLElement,f:Folder) {
      button.ondragover = e => {
        if (dragged && dragged.link?.collectionId!==f.id) {
          e.preventDefault()
          e.dataTransfer!.dropEffect=dragged.link?'move':'copy'
          button.classList.add('target')
          if(hoverGroup!==button){
            cancelHover()
            hoverGroup=button
            hoverTimer=setTimeout(()=>button.querySelector?.<HTMLElement>('.disclosure[aria-expanded="false"]')?.click(),650)
          }
        }
      }
      button.ondragleave = e => { if(!button.contains(e.relatedTarget as Node)){button.classList.remove('target');if(hoverGroup===button)cancelHover()} }
      button.ondrop = e => {
        e.preventDefault()
        // Ignore external URLs and untrusted dataTransfer contents.
        const active=dragged
        endDrag()
        if (active && active.link?.collectionId!==f.id) return run(() => active.link ? actions.move(active.link,f.id) : save(active.items??[],f.id))
      }
  }
  function renderFolders(id?:number|string) {
    rail?.render()
    $('dest').replaceChildren(new Option('+ New collection', ''))
    for(const f of folders)$('dest').add(new Option(label(f),String(f.id)))
    $('dest').value = String(id || '')
    destination()
  }

  function clearView(){
    if(cards)cards.disconnect()
    if(bulk)bulk.finish()
    $('scope').hidden=true
    $('matches').hidden=true
    $('matches').replaceChildren()
  }

  async function more() {
    const iterator=stream
    if(!iterator)return
    const {value,done} = await iterator.next()
    if(iterator!==stream)return
    $('more').hidden = !!done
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
    rail?.highlight()
    layout!.show('center')
    layout!.scroller('center').scrollTop=0
    $('query').value=''
    $('links').replaceChildren()
    $('links').hidden=$('open').hidden=$('orderHint').hidden=$('more').hidden=true
    $('empty').hidden=!!folders.length
    $('empty').textContent='Add a collection to start saving tabs.'
    $('groups').hidden=$('tools').hidden=false
    $('home').hidden=true
    $('editCurrent').hidden=true
    $('heading').title=$('heading').textContent='Overview'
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
    overview=collectionView({prefs,folders,starred,onStar:showGroups,read:preview?previewRead(preview):read,renderCards,dropTarget,open:id=>run(()=>browse({id}))})
    if(origin)focusNext=$('focus-'+origin) || $('heading')
    status('')
  }

  async function browse(filter:Query,live=false) {
    preview=null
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
    rail?.highlight()
    layout!.show('center')
    layout!.scroller('center').scrollTop=0
    filterTags()
    $('orderHint').hidden=!filter.id
    if(filter.tagId)$('query').value=''
    $('links').replaceChildren()
    $('more').hidden = true
    const f = folders.find(x => x.id === filter.id)
    $('open').hidden = $('editCurrent').hidden = !f
    if (f) {
      $('query').value = ''
      $('dest').value = String(f.id)
      destination()
    }

    $('heading').textContent = f ? f.name : filter.tagId ? '# '+filter.tagName : 'Results for “' + filter.query + '”'
    $('heading').title=$('heading').textContent
    if(!live)focusNext=$('heading')
    $('empty').hidden=true
    if(filter.duplicates || filter.recent){
      stream=null
      $('heading').textContent=$('heading').title=filter.recent?'Recent':'Duplicates'
      $('query').value=''
      status(filter.recent?'Reading recent bookmarks…':'Checking for repeated URLs…')
      const rows=[]
      const copy=offline?cache:automatic?await remote('snapshot'):null
      if(copy)for(const link of copy.rows)rows.push(link)
      else for(const [i,folder] of folders.entries()){
        status('Checking collection '+(i+1)+' of '+folders.length)
        for(const link of await all(folder.id))rows.push(link)
      }
      if(filter.recent){
        const latest=recentLinks(rows)
        renderCards(latest,$('links'))
        $('empty').hidden=!!latest.length
        $('empty').textContent='No saved bookmarks yet.'
        status(latest.length+' recent bookmarks'+(copy?' · Cached '+new Date(copy.time).toLocaleString():''))
        return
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
    stream = filter.scoped&&filter.query&&searchOrigin?insidePages(read(searchOrigin),filter.query,()=>ticket===revision):read(filter,live?ticket:undefined)
    status('Loading links…')
    await more()
  }

  async function all(id:number) {
    const links = []
    for await (const part of read({id})) links.push(...part)
    return links
  }

  async function restore() {
    status('Reading the complete collection…')
    const urls = [...new Set((await all(current.id!)).map(x => webURL(x.url)).filter((url):url is string=>!!url))]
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

  async function save(items:Item[],id:number,name?:string,manualTags?:string) {
    check(items.length, 'Select at least one eligible tab.')
    const tags = parseTags(manualTags ?? (board && $('saveFields').hidden ? '' : $('tags').value))
    let summary = '0 confirmed'
    let folder = folders.find(x => x.id === id)
    if(manualTags===undefined&&board&&tabs.window!==undefined){
      const fresh=await ext.tabs.query({windowId:tabs.window})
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
          folder = await api('create',{name:name!})
          folders.unshift(folder)
          renderFolders(folder.id)
          $('newName').value = ''
        }
        const destination=folder
        const existing = await all(destination.id)
        await saveBatch(items, existing,
          item => api('add',{item,id:destination.id,tags,publicApproved:!!destination.isPublic}),
          (saved,skipped) => {
            summary = saved + ' saved · ' + skipped + ' already present'
            status(summary + ' of ' + items.length + ' · Keep this view open.')
          })
      } catch (e) {
        throw new Error(summary + ' of ' + items.length + '. ' + errorMessage(e) +
          ' Check ' + (folder ? label(folder) : 'Linkwarden') + ' before retrying.')
      }
    })
    check(folder,'Missing destination.')
    const result = summary + ' in ' + label(folder) + '.'
    if (board) {
      if(tags.length) void loadTags(true)
      try { await browse({id:folder.id}) }
      catch (e) { throw new Error(result + ' Refresh failed. ' + errorMessage(e)) }
    }
    status(result)
    return true
  }

  $('connect').onclick = $('settings').onclick = () => run(() => ext.runtime.openOptionsPage())
  $('dest').onchange = destination
  $('save').onclick = () => run(() => {
    const items = tabs.selected()
    return save(items,Number($('dest').value),$('newName').value)
  })
  if (board) {
    const nameDialog=$('naming')
    const launchEditor=folderEditor({api,run,updated:result=>{
      const folder=folders.find(f=>f.id===result.id)
      check(folder,'Collection no longer available.')
      Object.assign(folder,result)
      const scroll=layout!.scroller('center').scrollTop
      renderFolders($('dest').value)
      if(overview){
        overview.refreshHeading(folder)
        layout!.scroller('center').scrollTop=scroll
        focusNext=$('edit-folder-'+result.id)
      }else{
        $('heading').title=$('heading').textContent=result.name
        focusNext=$('editCurrent')
      }
      status(offline?'Collection saved locally.':'Collection updated.')
    }})
    const editFolder=(folder?:Folder)=>{cancelSearch();launchEditor(folder)}
    $('groups').addEventListener?.('click',e=>{
      const button=(e.target as Element).closest<HTMLElement>('[data-edit-folder]')
      if(button)editFolder(folders.find(f=>f.id===Number(button.dataset.editFolder)))
    })
    $('editCurrent').onclick=()=>editFolder(folders.find(f=>f.id===current.id))
    function nameCollection(session:boolean,items=tabs.items,dropped=false){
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
      e.dataTransfer!.dropEffect='copy'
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
    $('stars').onclick=()=>run(()=>{starred=true;showGroups()})
    $('recent').onclick=()=>run(()=>browse({recent:true}))
    $('duplicates').onclick=()=>run(()=>browse({duplicates:true}))
    function clearSearch(){
      const prior=searchOrigin
      if(prior?.tagId||prior?.id||prior?.duplicates||prior?.recent)return run(()=>browse(prior))
      showGroups()
    }
    document.addEventListener?.('keydown',e=>{
      if(document.querySelector?.('dialog[open]')||busy || e.ctrlKey || e.metaKey || e.altKey || $('editor').open || nameDialog.open || $('folderEditor').open || $('search').hidden)return
      if(e.key==='/' && !(e.target as Element).matches('input,textarea,select,[contenteditable]')){
        e.preventDefault()
        layout!.show('center')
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
    async function createCollection(name:string){
      check(name.trim() && name.length<=2048,'Enter a collection name up to 2048 characters.')
      const folder=await api('create',{name:name.trim()})
      folders.unshift(folder)
      renderFolders(folder.id)
      await browse({id:folder.id})
    }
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
      const next=$('links').children[previous]?.children[0] as HTMLElement|undefined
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
        catch(e){if(ticket===revision)status(errorMessage(e),true)}
      }
      if(now)return start()
      searchTimer=setTimeout(start,220)
    }
    $('globalSearch').onclick=()=>search(true,false)
    $('inside').onclick=()=>search(true,true)
    input.addEventListener?.('compositionstart',cancelSearch)
    input.addEventListener?.('compositionend',()=>search())
    input.oninput=e=>{if(!('isComposing' in e && e.isComposing))search()}
    $('search').onsubmit=e=>{e.preventDefault();return search(true)}
  } else {
    const sidebar=$('sidebar')
    sidebar.hidden=!(ext.sidePanel?.open||ext.sidebarAction?.open)
    sidebar.onclick=async()=>{
      try{
        if(ext.sidebarAction)await ext.sidebarAction.open()
        else if(ext.sidePanel && tabs.owner!==undefined)await ext.sidePanel.open({windowId:tabs.owner})
      }catch(e){status(errorMessage(e),true)}
    }
    $('board').onclick = () => run(() => ext.tabs.create({url:ext.runtime.getURL('board.html')}))
  }

  run(async () => {
    const state = await call('status')
    key = state.key??''
    if (!key) {
      status('')
      $('welcome').hidden = false
      return
    }
    check(state.base,'Reconnect to Linkwarden.')
    await tabs.load()
    let restoreView
    try{
      restoreView=JSON.parse(sessionStorage.getItem('shelf.refresh')??'null')
      sessionStorage.removeItem('shelf.refresh')
    }catch{}
    automatic=state.supportsOffline
    if(automatic){
      const initial=await remote('snapshot',{initial:true})
      const copy=initial?.key===key ? initial : null
      savedIds=copy?.ids||{}
      if(copy && (navigator.onLine===false || copy.pending?.length || copy.unreachable))useCopy(copy)
      else if(board && copy && restoreView?.key!==key && Array.isArray(copy.rows) && Array.isArray(copy.folders))preview=copy
    }
    try{folders=preview?.folders ?? await api('collections')}
    catch(e){
      if(e instanceof Error && 'network' in e && e.network && automatic){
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
    if(rail){
      $('instance').textContent=new URL(state.base).host
      $('serverInfo').title=state.base
      accountPanel({...state,key})
      $('connection').hidden=$('addBookmark').hidden=false
      if(preview){
        $('syncLabel').textContent='Cached'
        $('connection').title='Saved '+new Date(preview.time).toLocaleString()
      }
    }
    if(!offline)void toolbar(ext,state.base,key,call)
    renderFolders(folders[0]?.id)
    tabs.render()
    $('workspace').hidden = false
    status(offline?'Changes are saved locally.':'Connected to '+state.base)
    if (board) {
      $('search').hidden = false
      void loadTags(true)
      tabs.watch()
      let warning:string|undefined
      prefs=await preferences(ext.storage?.local,key,folders,message=>{
        warning=message
        status(message,true)
      },savedIds)
      splitters($,prefs)
      for(const [id,flag,name] of [['toggleLibrary','hideLibrary','library'],['toggleTabs','hideTabs','open tabs']] as const){
        let collapsed=false
        const apply=(hidden:boolean)=>{
          collapsed=hidden
          $('workspace').classList.toggle(flag,hidden)
          $(id).setAttribute('aria-expanded',String(!hidden))
          $(id).title=(hidden?'Show ':'Hide ')+name
          $(id).setAttribute('aria-label',$(id).title)
        }
        const narrow=globalThis.matchMedia?.('(min-width:900px) and (max-width:1099px)')
        const adapt=()=>apply(Boolean(prefs.flags[flag] ?? (flag==='hideLibrary' && !!narrow?.matches)))
        adapt()
        narrow?.addEventListener('change',adapt)
        $(id).onclick=()=>{
          const hidden=!collapsed
          apply(hidden)
          prefs.save({[flag]:hidden})
        }
      }
      showGroups()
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

}

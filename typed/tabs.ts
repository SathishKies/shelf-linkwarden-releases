import type {Tab,Windows,Draggable,Run,ActiveDrag} from './view.js'
import {tabMove} from './tabOrder.js'
import {$,node,ext,status} from './shared.js'
import {groupTabs} from './workspace.js'
import {capture,webURL} from './core.js'
import {watchTabs,paintTabIcon} from './live.js'

function selection() {
  const count = $('tabs').querySelectorAll<HTMLInputElement>(':checked').length
  const reveal=$('saveFields').hidden && count
  $('saveFields').hidden=$('saveBar').hidden=!count
  if(reveal)document.activeElement?.closest?.('.tab')?.scrollIntoView({block:'nearest'})
  $('save').disabled = count === 0
  $('save').textContent = count ? 'Save ' + count + (count === 1 ? ' tab' : ' tabs') : 'Select tabs to save'
}

type Item=import('./models.js').SavedTab
type Snapshot=ReturnType<typeof capture> & {window?:number,byURL:Map<string,Tab>}
type Bind=(row:HTMLElement,box:HTMLInputElement,item:Item,i:number)=>void
type Panel={board:boolean,run:Run,layout:ReturnType<typeof import('./layout.js').setupLayout>,draggable:Draggable,
  drag:()=>ActiveDrag|null,endDrag:()=>void,blocked:()=>boolean,windowsChanged:(groups:Windows)=>void}
function drawTabs({snapshot,board,draggable,bindMove}:{snapshot:Snapshot,board:boolean,draggable:Draggable,bindMove:Bind},selected=new Set<string>(),focused?:string) {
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
    box.value = String(i)
    box.onchange = selection
    const text = node('span',item.name)
    text.append(node('small',new URL(item.url).hostname))
    const host=new URL(item.url).hostname
    const icon=node('i',host.replace(/^www\./,'')[0]?.toUpperCase()||'•','tabIcon')
    icon.setAttribute('aria-hidden','true')
    const img=node('img','')
    img.alt=''
    img.draggable=false
    img.loading='lazy'
    icon.append(img)
    paintTabIcon(ext,item,img)
    row.append(box,icon,text)
    bindMove(row,box,item,i)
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

export function tabPanel({board,run,layout,draggable,drag,endDrag,blocked,windowsChanged}:Panel){
  let snapshot:Snapshot,windowId:number|undefined,ownerId:number|undefined
  function renderTabs(selected?:Set<string>,focused?:string){
    drawTabs({snapshot,board,draggable,bindMove},selected,focused)
  }
  async function move(item:Item,anchor:Item,after:boolean,keyboard=false){
    const owner=snapshot.window
    const source=snapshot.byURL.get(item.url),target=snapshot.byURL.get(anchor.url)
    let moved=false
    await run(async()=>{
      const live=await ext.tabs.query({windowId:owner})
      const plan=tabMove(live,owner!,source!,target!,after)
      if(!plan)return
      const selected=new Set(selectedTabs().map(t=>t.url))
      const pane=layout.scroller('tabs'),top=pane.scrollTop
      await ext.tabs.move(plan.id,{index:plan.index})
      snapshot=await windowSnapshot()
      renderTabs(selected,keyboard?item.url:undefined)
      pane.scrollTop=top
      moved=true
      status('Moved '+item.name+' in the browser.')
    })
    if(keyboard && moved){
      const index=snapshot.items.findIndex(t=>t.url===item.url)
      const box=$('tabs').querySelectorAll('input')[index]
      box?.focus({preventScroll:true})
      box?.scrollIntoView({block:'nearest'})
    }
  }
  const bindMove:Bind=(row,box,item,i)=>{
    if(!ext.tabs.move || !Number.isInteger(snapshot.byURL.get(item.url)?.id))return
    box.setAttribute('aria-keyshortcuts','Alt+ArrowUp Alt+ArrowDown')
    row.title=item.url+' · Drag to reorder or use Alt + ↑ / ↓'
    box.onkeydown=e=>{
      if(!e.altKey || !['ArrowUp','ArrowDown'].includes(e.key))return
      e.preventDefault()
      e.stopPropagation()
      const down=e.key==='ArrowDown'
      const anchor=snapshot.items[i+(down?1:-1)]
      if(anchor && !blocked())return move(item,anchor,down,true)
    }
    const after=(e:DragEvent)=>{
      const rect=row.getBoundingClientRect()
      return e.clientY>=rect.top+rect.height/2
    }
    row.ondragover=e=>{
      const source=drag()?.item
      if(!source || source===item || !!source.pinned!==!!item.pinned)return
      e.preventDefault()
      e.dataTransfer!.dropEffect='move'
      row.dataset.insert=after(e)?'after':'before'
    }
    row.ondragleave=e=>{if(!row.contains(e.relatedTarget as Node))delete row.dataset.insert}
    row.ondrop=e=>{
      const source=drag()?.item
      if(!source || source===item)return
      e.preventDefault()
      e.stopPropagation()
      endDrag()
      return move(source,item,after(e))
    }
  }
  let windowRevision=0
  async function windowSnapshot():Promise<Snapshot>{
    const ticket=++windowRevision
    const ownerTabs=await ext.tabs.query({currentWindow:true})
    const owner=ownerTabs.find(t=>!t.incognito)?.windowId
    const groups=Number.isInteger(owner)?groupTabs(await ext.tabs.query({windowType:'normal'}),owner!):[]
    if(ticket!==windowRevision)return snapshot
    ownerId=owner
    windowsChanged(groups)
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
    const tabs=groups.find(([id])=>id===(windowId??owner))?.[1]||ownerTabs
    const result:Snapshot={...capture(tabs.filter(t=>t.url!==ext.runtime.getURL('board.html'))),byURL:new Map()}
    const pinned=new Set(tabs.filter(t=>t.pinned&&!t.incognito).map(t=>webURL(t.url)))
    for(const item of result.items)if(pinned.has(item.url))item.pinned=true
    result.items.sort((a,b)=>Number(!!b.pinned)-Number(!!a.pinned))
    for(const tab of tabs){
      const url=webURL(tab.url)
      if(!url || tab.incognito)continue
      if(!result.byURL.has(url))result.byURL.set(url,tab)
    }
    result.window=windowId??owner
    return result
  }

  function selectedTabs(){
    return [...$('tabs').querySelectorAll<HTMLInputElement>(':checked')].map(b=>snapshot.items[Number(b.value)])
  }
  if(board)$('windowChoice').onchange=()=>run(async()=>{
    const id=Number($('windowChoice').value)
    windowId=id===ownerId?undefined:id
    snapshot=await windowSnapshot()
    renderTabs()
    layout.scroller('tabs').scrollTop=0
  })
  async function load(){
    if(board)snapshot=await windowSnapshot()
    else {
      const tabs=await ext.tabs.query({currentWindow:true,active:true})
      ownerId=tabs[0]?.windowId
      snapshot={...capture(tabs.filter(t=>t.url!==ext.runtime.getURL('board.html'))),byURL:new Map()}
    }
  }
  function watch(){
    if (ext.tabs.onUpdated) {
      const stop=watchTabs(ext,next=>{
        // The visible rows can be identical after a tab is replaced. Keep
        // the live IDs for the next drag without rebuilding the list.
        if (JSON.stringify(snapshot)===JSON.stringify(next)){snapshot=next;return}
        const root=$('tabs')
        const chosen=next.window!==snapshot.window?new Set<string>():new Set([...root.querySelectorAll<HTMLInputElement>(':checked')].map(b=>snapshot.items[Number(b.value)]?.url))
        const focus=root.contains(document.activeElement) ? snapshot.items[Number((document.activeElement as HTMLInputElement).value)]?.url : undefined
        const pane=layout.scroller('tabs')
        const scroll=pane.scrollTop
        snapshot=next
        renderTabs(chosen,focus)
        pane.scrollTop=scroll
      },blocked,message=>status(message,true),110,windowSnapshot)
      globalThis.addEventListener?.('pagehide',stop,{once:true})
    }
  }
  return {
    load,watch,render:renderTabs,
    selected:()=>board?selectedTabs():snapshot.items,
    get items(){return snapshot.items},
    get window(){return snapshot.window},
    get owner(){return ownerId}
  }
}

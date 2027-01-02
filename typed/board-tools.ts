import {errorMessage} from './core.js'
import type {Folder,Link,API,EditView,Browse,Card} from './view.js'
import {ask,node,$,status} from './shared.js'
import {check,parseTags,webURL} from './core.js'
import {collectionIcon,fallback} from './collection-icon.js'

export function folderMark(folder:Folder) {
  const icon=node('span','','folderIcon')
  icon.setAttribute('aria-hidden','true')
  const img=node('img','')
  img.alt=''
  img.draggable=false
  img.onerror=()=>{img.onerror=null;img.src=fallback}
  img.src=fallback
  icon.append(img)
  collectionIcon(folder).then(({raw,src})=>{
    icon.title=raw
    if(src)img.src=src
    else icon.textContent=raw
  }).catch(()=>{})
  return icon
}

// Bound icon fetches independently of library rendering. Inactive boards
// recheck expiry when they regain visibility, without waking the browser.
export function icons(api:API) {
  const waiting:[string,(src:string)=>void][]=[],byOrigin=new Map<string,Promise<string>>(),recent=new Map<string,{src:string,until:number}>()
  const lastPaint=new WeakMap<HTMLElement,number>()
  let running=0
  function pump() {
    while(running<4 && waiting.length) {
      const [origin,resolve]=waiting.shift()!
      running++
      api('favicon',{origin}).then(resolve,()=>resolve('')).finally(()=>{
        running--;byOrigin.delete(origin);pump()
      })
    }
  }
  async function paint(el:HTMLElement) {
    if(el.isConnected===false || Date.now()-(lastPaint.get(el)||0)<3600000)return
    lastPaint.set(el,Date.now())
    const origin=el.dataset.origin!
    const cached=recent.get(origin)
    if(cached && cached.until<=Date.now())recent.delete(origin)
    if(!recent.has(origin) && !byOrigin.has(origin)) {
      byOrigin.set(origin,new Promise(resolve=>waiting.push([origin,resolve])))
      pump()
    }
    const src=recent.get(origin)?.src ?? await byOrigin.get(origin)
    if(src?.startsWith('data:image/') && !recent.has(origin)){
      if(recent.size>=64)recent.delete(recent.keys().next().value!)
      recent.set(origin,{src,until:Date.now()+60000})
    }
    if(!el.isConnected)return
    const url=src?.startsWith('data:image/')?src:fallback
    if(el.firstElementChild?.getAttribute('src')===url)return
    const image=node('img','')
    image.alt=''
    image.draggable=false
    image.onload=()=>el.replaceChildren(image)
    image.onerror=()=>{image.onerror=null;image.src=fallback}
    image.src=url
  }
  function refresh() {
    if(!document.hidden) document.querySelectorAll<HTMLElement>('.mark[data-origin]').forEach(paint)
  }
  if(document.addEventListener) {
    document.addEventListener('visibilitychange',refresh)
    setInterval(refresh,3600000)
  }
  return (mark:HTMLElement,url:string)=>{
    mark.dataset.origin=new URL(url).origin
    queueMicrotask(()=>paint(mark))
  }
}

export function editor({api,run,browse,folders,label,pick}:EditView & {browse:Browse,pick:(link:Link)=>void}) {
  const dialog=$('editor'),menu=$('actions')
  let selected:Link,expected:import('./view.js').ViewResults['detail'],opener:HTMLElement
  dialog.onclose=()=>{if(opener?.isConnected)opener.focus({preventScroll:true})}
  async function update(link:Link,target:number,patch?:import('./contracts.js').Patch,previous?:Link) {
    const folder=folders().find(f=>f.id===target)
    check(folder,'Choose an available collection.')
    if(!patch && target===link.collectionId) {status('Already in this collection.');return}
    if(folder.isPublic && !await ask('Save publicly?',label(folder)+' is public. The bookmark will be visible in this collection.','Save publicly')) return
    await navigator.locks.request('shelf-save',{ifAvailable:true},async lock=>{
      check(lock,'A save is running. Please retry when it finishes.')
      await api('update',{id:link.id,target,patch,expected:previous,publicApproved:!!folder.isPublic})
    })
    if(dialog.open) dialog.close()
    const result=(patch?'Saved changes in ':'Moved to ')+label(folder)+'.'
    try {await browse({id:target});status(result)}
    catch(e) {status(result+' Refresh failed. '+errorMessage(e),true)}
  }
  async function edit(link:Link,move:boolean) {
    status('Loading bookmark…')
    expected=await api('detail',{id:link.id})
    $('editName').value=expected.name
    $('editURL').value=expected.url
    $('editDescription').value=expected.description
    $('editTags').value=expected.tags.join(', ')
    $('editDest').replaceChildren(...folders().map(f=>new Option(label(f),String(f.id))))
    $('editDest').value=String(expected.collectionId)
    $('editDest').sync?.()
    $('editError').textContent=''
    $('editHeading').textContent=move ? 'Move bookmark' : 'Edit bookmark'
    $('fields').hidden=move
    $('fields').disabled=move
    $('apply').textContent=move ? 'Move bookmark' : 'Save changes'
    status('')
    dialog.showModal()
    ;(move?($('editDestButton')||$('editDest')):$('editName')).focus()
  }
  $('editForm').onsubmit=e=>{
    e.preventDefault()
    run(async()=>{
      $('apply').disabled=true
      $('cancel').disabled=true
      $('editError').textContent='Saving…'
      try {
        const tags=$('editTags').value
        const patch=$('fields').disabled ? undefined : {name:$('editName').value,url:$('editURL').value,
          description:$('editDescription').value,tags:tags===expected.tags.join(', ') ?
            expected.tags : parseTags(tags).map(t=>t.name)}
        if(patch) check(webURL(patch.url),'Enter a valid HTTP or HTTPS address.')
        await update(expected,Number($('editDest').value),patch,expected)
        $('editError').textContent=''
      } catch(err){$('editError').textContent=errorMessage(err)}
      finally {$('apply').disabled=false;$('cancel').disabled=false}
    })
  }
  dialog.oncancel=e=>{if($('apply').disabled)e.preventDefault()}
  $('cancel').onclick=()=>dialog.close()
  type Action='edit'|'move'|'pick'|'cardTags'
  function execute(id:Action){
    if(menu.matches?.(':popover-open') ?? ('open' in menu && menu.open))menu.hidePopover()
    if(id==='pick')return pick(selected)
    if(id==='cardTags'){
      $('tagDetails').replaceChildren(...(selected.tags??[]).map(t=>node('span',t)))
      return $('tagsDialog').showModal()
    }
    return run(()=>edit(selected,id==='move'))
  }
  for(const id of ['edit','move','pick','cardTags'] as const)$(id).onclick=()=>execute(id)
  function show(link:Link,button:HTMLElement,event:MouseEvent) {
    event?.preventDefault()
    opener=button
    selected=link
    const rect=button.getBoundingClientRect()
    $('cardTags').hidden=!link.tags?.length
    menu.showPopover()
    const x=event?.clientX || rect.right-menu.offsetWidth
    const y=event?.clientY || rect.bottom
    menu.style.left=Math.max(8,Math.min(x,innerWidth-menu.offsetWidth-8))+'px'
    menu.style.top=Math.max(8,Math.min(y,innerHeight-menu.offsetHeight-8))+'px'
    $('edit').focus()
  }
  return {move:(link:Link,target:number)=>update(link,target),attach(card:Card,link:Link){
    const tools=node('div','','cardActions')
    tools.setAttribute('role','group')
    tools.setAttribute('aria-label','Actions for '+link.name)
    const tool=(id:Action,title:string)=>{
      const button=node('button','','quiet quickAction')
      button.dataset.action=id
      button.title=title
      button.setAttribute('aria-label',title+' · '+link.name)
      button.onclick=()=>{
        selected=link
        opener=button
        return execute(id)
      }
      tools.append(button)
      return button
    }
    const first=tool('edit','Edit bookmark')
    tool('move','Move to collection')
    if(link.tags?.length)tool('cardTags','View tags')
    tool('pick','Select bookmark')
    card.oncontextmenu=e=>show(link,first,e)
    card.append(tools)
  }}
}

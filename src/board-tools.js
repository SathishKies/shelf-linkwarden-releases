import {ask,node,$,status} from './shared.js'
import {check,parseTags,webURL} from './core.js'
import {collectionIcon,fallback} from './collection-icon.js'

export function folderMark(folder) {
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
export function icons(api) {
  const waiting=[],byOrigin=new Map()
  const lastPaint=new WeakMap()
  let running=0
  function pump() {
    while(running<4 && waiting.length) {
      const [origin,resolve]=waiting.shift()
      running++
      api('favicon',{origin}).then(resolve,()=>resolve('')).finally(()=>{
        running--;byOrigin.delete(origin);pump()
      })
    }
  }
  async function paint(el) {
    if(el.isConnected===false || Date.now()-(lastPaint.get(el)||0)<3600000)return
    lastPaint.set(el,Date.now())
    const origin=el.dataset.origin
    if(!byOrigin.has(origin)) {
      byOrigin.set(origin,new Promise(resolve=>waiting.push([origin,resolve])))
      pump()
    }
    const src=await byOrigin.get(origin)
    if(el.isConnected===false)return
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
    if(!document.hidden) document.querySelectorAll('.mark[data-origin]').forEach(paint)
  }
  if(document.addEventListener) {
    document.addEventListener('visibilitychange',refresh)
    setInterval(refresh,3600000)
  }
  return (mark,url)=>{
    mark.dataset.origin=new URL(url).origin
    queueMicrotask(()=>paint(mark))
  }
}

export function editor({api,run,browse,folders,label,pick}) {
  const dialog=$('editor'),menu=$('actions')
  let selected,expected,opener
  dialog.onclose=()=>{if(opener?.isConnected)opener.focus({preventScroll:true})}
  async function update(link,target,patch,previous) {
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
    catch(e) {status(result+' Refresh failed. '+e.message,true)}
  }
  async function edit(link,move) {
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
      } catch(err){$('editError').textContent=err.message}
      finally {$('apply').disabled=false;$('cancel').disabled=false}
    })
  }
  dialog.oncancel=e=>{if($('apply').disabled)e.preventDefault()}
  $('cancel').onclick=()=>dialog.close()
  $('cardTags').onclick=()=>{
    menu.hidePopover()
    $('tagDetails').replaceChildren(...selected.tags.map(t=>node('span',t)))
    $('tagsDialog').showModal()
  }
  $('pick').onclick=()=>{menu.hidePopover();pick(selected)}
  for(const id of ['edit','move']) $(id).onclick=()=>{
    menu.hidePopover()
    return run(()=>edit(selected,id==='move'))
  }
  function show(link,button,event) {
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
  return {move:(link,target)=>update(link,target),attach(card,link){
    const button=node('button','•••','options')
    button.title='Bookmark options'
    button.setAttribute('aria-label','Options for '+link.name)
    button.setAttribute('aria-controls','actions')
    button.onclick=()=>show(link,button)
    card.oncontextmenu=e=>show(link,button,e)
    card.append(button)
  }}
}

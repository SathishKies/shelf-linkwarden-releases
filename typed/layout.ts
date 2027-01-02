// Keep a single copy of each pane. Switching at the compact breakpoint
// preserves its controls and selected items without a second set of listeners.
export function setupLayout(get:Lookup) {
  const root=get('workspace')
  const panels:Record<string,string>={library:'libraryPane',center:'centerPane',tabs:'openPane'}
  const compact=globalThis.matchMedia?.('(max-width:899px)')
  const overlay=globalThis.matchMedia?.('(min-width:700px) and (max-width:899px)')
  const short=globalThis.matchMedia?.('(max-height:330px)')
  const buttons:Record<string,HTMLElement>={library:get('showLibrary'),center:get('showCenter'),tabs:get('showTabs')}
  const regions:Record<string,string>={library:'libraryScroll',center:'bookmarkScroll',tabs:'openScroll'}
  const scroller=(name:string)=>get((short?.matches ? panels : regions)[name])
  const tip=get('titleTip')
  function hideTip(){
    if(tip.matches?.(':popover-open'))tip.hidePopover()
  }
  root.addEventListener?.('focusout',hideTip)
  root.addEventListener?.('focusin',e=>{
    const link=(e.target as Element).closest('.cardLink')
    if(!link)return
    requestAnimationFrame(()=>{
      if(!link.matches(':focus-visible') || !link.isConnected)return
      const text=link.querySelector('.domainName')
      if(!text)return
      if(text.scrollWidth<=text.clientWidth && text.scrollHeight<=text.clientHeight+1)return
      const rect=link.getBoundingClientRect()
      tip.textContent=text.textContent
      tip.showPopover()
      tip.style.left=Math.max(6,Math.min(rect.left,innerWidth-tip.offsetWidth-6))+'px'
      const top=rect.bottom+6
      tip.style.top=Math.max(6,top+tip.offsetHeight<innerHeight?top:rect.top-tip.offsetHeight-6)+'px'
    })
  })
  document.addEventListener?.('keydown',e=>{if(e.key==='Escape')hideTip()})
  function dismiss(){
    hideTip()
    for(const menu of [get('actions'),get('extraActions')]){
      if(menu.matches?.(':popover-open'))menu.hidePopover()
    }
  }
  function show(name:string){
    dismiss()
    root.dataset.panel=name
    get('centerPane').inert=!!overlay?.matches && name!=='center'
    for(const [key,button] of Object.entries(buttons))button.setAttribute('aria-pressed',String(name===key))
  }
  function resize(){
    show(root.dataset.panel || 'center')
    for(const name in panels){
      const panel=get(panels[name])
      if(panel.contains?.(document.activeElement)) show(name)
      panel.tabIndex=short?.matches ? 0 : -1
      get(regions[name]).tabIndex=short?.matches ? -1 : 0
    }
  }
  for(const [name,button] of Object.entries(buttons))button.onclick=()=>show(name)
  function closePanel(){
    const previous=root.dataset.panel
    show('center')
    buttons[previous??'center']?.focus()
  }
  get('shade').onclick=closePanel
  document.addEventListener?.('keydown',e=>{
    if(e.key==='Escape' && compact?.matches && root.dataset.panel!=='center' &&
      !document.querySelector('dialog[open],:popover-open') && !(e.target as Element).matches('input,select,textarea'))closePanel()
  })
  overlay?.addEventListener('change',resize)
  // A fixed popover must never stay floating over a different bookmark.
  root.addEventListener?.('scroll',dismiss,true)
  globalThis.addEventListener?.('resize',dismiss)
  compact?.addEventListener('change',resize)
  short?.addEventListener('change',resize)
  show('center')
  resize()
  return {show,scroller}
}

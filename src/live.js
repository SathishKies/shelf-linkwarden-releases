import {capture} from './core.js'

// Re-query the owning window on events. Do not append event payloads: tabs
// frequently appear before their URL, title and window assignment settle.
export function watchTabs(ext,update,blocked,failed,delay=110,source) {
  let timer,revision=0,stopped=false
  const events=['onCreated','onRemoved','onMoved','onAttached','onDetached','onReplaced','onActivated']
  async function read(version) {
    if(stopped || version!==revision) return
    if(blocked()){schedule();return}
    try {
      const tabs=source?await source():await ext.tabs.query({currentWindow:true})
      if(stopped || version!==revision) return
      if(blocked()){schedule();return}
      if(source)update(tabs)
      else update(capture(tabs.filter(t=>t.url!==ext.runtime.getURL('board.html'))))
    } catch {failed('Unable to refresh open tabs. Check browser permissions.')}
  }
  function schedule() {
    clearTimeout(timer)
    timer=setTimeout(read,delay,++revision)
  }
  function changed(id,change) {
    if(['url','title','status','pinned','favIconUrl'].some(k=>k in change)) schedule()
  }
  for(const event of events) ext.tabs[event]?.addListener(schedule)
  ext.tabs.onUpdated?.addListener(changed)
  globalThis.addEventListener?.('focus',schedule)
  globalThis.document?.addEventListener?.('visibilitychange',schedule)
  schedule()
  return ()=>{
    stopped=true
    clearTimeout(timer)
    for(const event of events) ext.tabs[event]?.removeListener(schedule)
    ext.tabs.onUpdated?.removeListener(changed)
    globalThis.removeEventListener?.('focus',schedule)
    globalThis.document?.removeEventListener?.('visibilitychange',schedule)
  }
}

// Unsaved tabs never go to Linkwarden for icon lookup. Chromium uses its
// own favicon store. Firefox uses the icon supplied on the live tab.
export function tabIcon(ext,item) {
  const base=ext.runtime.getURL('_favicon/')
  if(base.startsWith('chrome-extension://'))
    return base+'?'+new URLSearchParams({pageUrl:item.url,size:'32'})
  const src=item.favIconUrl
  if(!src) return null
  if(/^data:image\/(png|jpeg|gif|webp|x-icon|vnd\.microsoft\.icon|svg\+xml)[;,]/i.test(src)) return src
  try {
    const u=new URL(src)
    if(u.protocol==='https:' && !u.username && !u.password) return u.href
  } catch { /* Keep the letter fallback. */ }
  return null
}

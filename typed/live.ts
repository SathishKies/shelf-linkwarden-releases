import type {Browser,Tab} from './view.js'
import {capture} from './core.js'

// Re-query the owning window on events. Do not append event payloads: tabs
// frequently appear before their URL, title and window assignment settle.
export function watchTabs<T extends ReturnType<typeof capture>>(ext:Browser,update:(value:T)=>void,blocked:()=>boolean,failed:(message:string)=>void,delay=110,source?:()=>Promise<T>) {
  let timer:number|undefined,revision=0,stopped=false
  const events=['onCreated','onRemoved','onMoved','onAttached','onDetached','onReplaced','onActivated'] as const
  async function read(version:number) {
    if(stopped || version!==revision) return
    if(blocked()){schedule();return}
    try {
      const tabs=source?await source():capture((await ext.tabs.query({currentWindow:true})).filter(t=>t.url!==ext.runtime.getURL('board.html'))) as T
      if(stopped || version!==revision) return
      if(blocked()){schedule();return}
      update(tabs)
    } catch {failed('Unable to refresh open tabs. Check browser permissions.')}
  }
  function schedule() {
    clearTimeout(timer)
    timer=setTimeout(read,delay,++revision)
  }
  function changed(_id:number,change:Partial<Tab> & {status?:string}) {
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

// Keep unsaved tab URLs out of the bookmark API. Prefer inline images and
// Chromium's private favicon store. Reject credentials and non-web URLs.
type Item=import('./models.js').SavedTab
function cached(ext:Browser,url:string){
  const base=ext.runtime.getURL('_favicon/')
  return base.startsWith('chrome-extension://')?
    base+'?'+new URLSearchParams({pageUrl:url,size:'32'}):null
}
export function tabSources(ext:Browser,item:Item,online=true){
  const sources=new Set<string>()
  const src=item.favIconUrl||''
  if(/^data:image\/(png|jpeg|gif|webp|x-icon|vnd\.microsoft\.icon|svg\+xml|ico|avif)[;,]/i.test(src))sources.add(src)
  const local=cached(ext,item.url)
  if(local){
    sources.add(local)
    const page=new URL(item.url)
    page.hash=''
    sources.add(cached(ext,page.href)!)
    sources.add(cached(ext,page.origin+'/')!)
  }
  if(online && src.startsWith('https:')){
    try{
      const u=new URL(src)
      if(u.protocol==='https:' && !u.username && !u.password)sources.add(u.href)
    }catch{ /* Ignore invalid tab metadata. */ }
  }
  return [...sources]
}
export function tabIcon(ext:Browser,item:Item){
  return tabSources(ext,item)[0]??null
}

function pixels(image:HTMLImageElement){
  const canvas=document.createElement('canvas')
  canvas.width=canvas.height=32
  const ctx=canvas.getContext('2d',{willReadFrequently:true})
  if(!ctx)return
  ctx.drawImage(image,0,0,32,32)
  return ctx.getImageData(0,0,32,32).data
}
// A cache miss can decode successfully as Chromium's generic globe. Sample
// the browser's own placeholder once per document, including in dark mode.
let placeholder:Promise<Uint8ClampedArray|undefined>|undefined
async function globe(ext:Browser,image:HTMLImageElement){
  try{
    if(!placeholder){
      const blank=new Image()
      blank.src=cached(ext,'https://shelf-placeholder.invalid/')!
      placeholder=blank.decode().then(()=>pixels(blank)).catch(()=>undefined)
    }
    const sample=await placeholder
    if(!sample)return false
    const actual=pixels(image)
    return !!actual && actual.every((value,i)=>value===sample[i])
  }catch{return false}
}
export function paintTabIcon(ext:Browser,item:Item,image:HTMLImageElement){
  const sources=tabSources(ext,item,navigator.onLine!==false)
  sources.push('icons/linkwarden.svg')
  function next(){
    const src=sources.shift()
    if(!src){image.remove();return}
    image.onerror=next
    image.onload=async()=>{
      if(src.startsWith('chrome-extension:') && await globe(ext,image) && image.isConnected)next()
    }
    image.referrerPolicy='no-referrer'
    // Chromium normally serves the local icon. On a miss, do not send cookies
    // when trying the HTTPS icon supplied by the tab.
    if(src.startsWith('https:') && ext.runtime.getURL('').startsWith('chrome-extension:'))image.crossOrigin='anonymous'
    else image.removeAttribute?.('crossorigin')
    image.src=src
  }
  next()
}

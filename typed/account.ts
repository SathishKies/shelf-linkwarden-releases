import {$,call,node} from './shared.js'

export function accountPanel(state:import('./messaging.js').Status & {key:string}){
  const dialog=$('accountPanel'),frame=$('accountFrame')
  function paint({name,avatar}:{name:string,avatar:string}){
    $('profileName').textContent=$('accountTitle').textContent=name
    const parts=name.trim().split(/\s+/)
    const initials=(parts[0][0]+(parts.length>1?parts.at(-1)![0]:'')).toUpperCase()
    for(const badge of document.querySelectorAll('.avatar')){
      badge.textContent=initials
      if(!avatar)continue
      const image=node('img','')
      image.alt=''
      image.onload=()=>badge.replaceChildren(image)
      image.src=avatar
    }
  }
  async function refresh(){
    const profile=await call('profile',{key:state.key,cachedOnly:navigator.onLine===false})
    if(profile)paint(profile)
  }
  const load=()=>void refresh().catch(()=>{})
  load()
  window.addEventListener('online',load)
  $('settings').onclick=$('serverInfo').onclick=()=>{
    frame.src='options.html'
    dialog.showModal()
  }
  $('closeAccount').onclick=()=>dialog.close()
  dialog.onclose=async()=>{
    frame.removeAttribute('src')
    const latest=await call('status').catch(()=>null)
    if(latest && latest.key!==state.key)location.reload()
  }
  frame.onload=()=>{
    if(!dialog.open)return
    const doc=frame.contentDocument
    if(!doc?.querySelector('.settings'))return
    const observer=new ResizeObserver(()=>{
      frame.style.height=Math.ceil(doc.body.getBoundingClientRect().height)+'px'
    })
    observer.observe(doc.body)
    dialog.addEventListener('close',()=>observer.disconnect(),{once:true})
    doc.addEventListener('keydown',e=>{
      if(e.key==='Escape' && !doc.querySelector('dialog[open]'))dialog.close()
    })
  }
}

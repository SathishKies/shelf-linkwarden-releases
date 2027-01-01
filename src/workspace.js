import {webURL} from './core.js'

export function arrange(folders,flags,starred){
  const order=new Map((flags.order||[]).map((id,i)=>[id,i]))
  const result=folders.filter(f=>!starred||flags['star'+f.id])
  switch(flags.sort){
    case 'reverse':return result.reverse()
    case 'alpha':case 'desc':return result.sort((a,b)=>(flags.sort==='alpha'?1:-1)*a.name.localeCompare(b.name,undefined,{numeric:true}))
    case 'date':case 'old':{
      const direction=flags.sort==='date'?-1:1
      const key=f=>direction*Date.parse(f.createdAt)||Infinity
      return result.sort((a,b)=>key(a)-key(b))
    }
    case 'custom':return result.sort((a,b)=>(order.get(a.id)??Infinity)-(order.get(b.id)??Infinity))
    case 'star':return result.sort((a,b)=>Number(!!flags['star'+b.id])-Number(!!flags['star'+a.id]))
    default:return result
  }
}

export function repeats(rows){
  const urls=new Map(),seen=new Set()
  for(const link of rows){
    if(!webURL(link.url)||seen.has(link.id))continue
    seen.add(link.id)
    if(!urls.has(link.url))urls.set(link.url,[])
    urls.get(link.url).push(link)
  }
  return [...urls.values()].filter(group=>group.length>1)
}

export function groupTabs(tabs,current){
  const windows=new Map()
  for(const t of tabs){
    if(t.incognito||!Number.isInteger(t.windowId))continue
    if(!windows.has(t.windowId))windows.set(t.windowId,[])
    windows.get(t.windowId).push(t)
  }
  return [...windows].sort(([a],[b])=>Number(b===current)-Number(a===current)||a-b)
}

export function splitters(get,prefs){
  const root=get('workspace')
  if(!root.style.setProperty)return
  const sides=['left','right']
  function size(){
    if(root.clientWidth<900)return
    let budget=root.clientWidth-435
    const base=[172,235]
    budget-=base.reduce((n,w,i)=>n+(root.classList.contains(i?'hideTabs':'hideLibrary')?0:w),0)
    for(const [i,side] of sides.entries()){
      const handle=get(side+'Sizer')
      const min=base[i],max=Math.min(i?480:390,min+Math.max(0,budget))
      const value=Math.round(Math.max(min,Math.min(max,prefs.flags[side]||root.clientWidth*(i?.195:.156))))
      if(!root.classList.contains(i?'hideTabs':'hideLibrary'))budget-=value-min
      root.style.setProperty('--user-'+side,value+'px')
      handle.setAttribute('aria-valuenow',value)
      handle.setAttribute('aria-valuemin',min)
      handle.setAttribute('aria-valuemax',max)
    }
  }
  for(const [i,side] of sides.entries()){
    const h=get(side+'Sizer'),direction=i?-1:1
    const value=()=>Number(h.getAttribute('aria-valuenow'))
    const set=x=>{prefs.flags[side]=Math.min(Number(h.getAttribute('aria-valuemax')),Math.max(Number(h.getAttribute('aria-valuemin')),x));size()}
    const commit=()=>prefs.save({[side]:value()})
    h.onkeydown=e=>{
      if(!['ArrowRight','ArrowLeft'].includes(e.key))return
      e.preventDefault()
      set(value()+direction*(e.key==='ArrowRight'?10:-10))
      commit()
    }
    h.onpointerdown=e=>{
      if(e.button!==0)return
      const initial=value(),start=e.clientX
      h.setPointerCapture(e.pointerId)
      h.onpointermove=move=>set(initial+direction*(move.clientX-start))
      h.onlostpointercapture=()=>{h.onpointermove=null;commit()}
    }
    h.ondblclick=()=>{prefs.save({[side]:0});size()}
  }
  new ResizeObserver(size).observe(root)
  new MutationObserver(size).observe(root,{attributes:true,attributeFilter:['class']})
  size()
}

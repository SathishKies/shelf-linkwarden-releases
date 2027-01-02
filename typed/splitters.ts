export function splitters(get:Lookup,prefs:Awaited<ReturnType<typeof import('./preferences.js').preferences>>){
  const root=get('workspace')
  if(!root.style.setProperty)return
  const sides=['left','right'] as const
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
      if(!i)document.body.style.setProperty('--rail-width',value+'px')
      handle.setAttribute('aria-valuenow',String(value))
      handle.setAttribute('aria-valuemin',String(min))
      handle.setAttribute('aria-valuemax',String(max))
    }
  }
  for(const [i,side] of sides.entries()){
    const h=get(side+'Sizer'),direction=i?-1:1
    const value=()=>Number(h.getAttribute('aria-valuenow'))
    const set=(x:number)=>{prefs.flags[side]=Math.min(Number(h.getAttribute('aria-valuemax')),Math.max(Number(h.getAttribute('aria-valuemin')),x));size()}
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

import {node} from './shared.js'

// Keep form values on the select and use the same accessible picker in each view.
export function enhanceSelect(select:HTMLSelectElement){
  if(!select?.after)return
  const sort=select.id==='sortGroups'
  const label=select.getAttribute('aria-label') || select.parentElement?.firstChild?.textContent?.trim() || 'Choose'
  const trigger=node('button','','picker')
  trigger.type='button'
  trigger.id=select.id+'Button'
  trigger.setAttribute('role','combobox')
  trigger.setAttribute('aria-haspopup','listbox')
  trigger.setAttribute('aria-expanded','false')
  const menu=node('div','','choices')
  menu.popover='auto'
  menu.id=select.id+'Choices'
  menu.setAttribute('role','listbox')
  menu.setAttribute('aria-label',label)
  trigger.setAttribute('aria-controls',menu.id)
  const caption=node('span','')
  if(sort)trigger.append(select.previousElementSibling!)
  trigger.append(caption)
  select.hidden=true
  select.after(trigger)
  const host=select.closest('dialog')||document.body
  host.append(menu)
  function sync(){
    const name=select.selectedOptions[0]?.textContent||'Choose a collection'
    caption.textContent=name
    trigger.title=label+' · '+name
    trigger.setAttribute('aria-label',trigger.title)
    trigger.disabled=select.disabled
  }
  select.addEventListener('change',sync)
  select.sync=sync
  sync()
  let index=0,term='',timeout:number|undefined,wasOpen=false
  function focus(i:number){
    index=Math.max(0,Math.min(i,select.options.length-1))
    const rows=menu.querySelectorAll('[role=option]')
    rows.forEach((row,j)=>row.classList.toggle('active',index===j))
    const active=rows[index]
    if(active){
      trigger.setAttribute('aria-activedescendant',active.id)
      active.scrollIntoView({block:'nearest'})
    }
  }
  function commit(i:number){
    select.selectedIndex=i
    sync()
    menu.hidePopover()
    trigger.focus({preventScroll:true})
    select.dispatchEvent(new Event('change',{bubbles:true}))
  }
  function open(){
    menu.replaceChildren()
    if(sort)menu.append(node('small','Sort collections'))
    Array.from(select.options).forEach((option,i)=>{
      const row=node('div',option.textContent,'choice')
      row.id=select.id+'Item'+i
      row.setAttribute('role','option')
      row.setAttribute('aria-selected',String(option.selected))
      row.onpointermove=()=>{if(i!==index)focus(i)}
      row.onclick=()=>commit(i)
      menu.append(row)
    })
    const r=trigger.getBoundingClientRect()
    const above=r.top>innerHeight-r.bottom && innerHeight-r.bottom<220
    const w=Math.min(innerWidth-16,Math.max(sort?218:260,r.width))
    Object.assign(menu.style,{width:w+'px',left:Math.max(8,Math.min(r.left,innerWidth-w-8))+'px',
      maxHeight:Math.min(340,Math.max(75,(above?r.top:innerHeight-r.bottom)-14))+'px',
      top:above?'auto':r.bottom+5+'px',bottom:above?innerHeight-r.top+5+'px':'auto'})
    menu.showPopover()
    trigger.setAttribute('aria-expanded','true')
    focus(select.selectedIndex)
  }
  const opened=()=>menu.matches(':popover-open')
  function dismiss(){if(opened())menu.hidePopover()}
  menu.onbeforetoggle=e=>{
    if(e.newState==='closed'){
      trigger.setAttribute('aria-expanded','false')
      trigger.removeAttribute('aria-activedescendant')
      term=''
    }
  }
  trigger.onkeydown=e=>{
    if(e.key==='Tab'){dismiss();return}
    if(e.key==='Escape' && opened()){e.preventDefault();e.stopPropagation();dismiss();return}
    if(e.key==='Enter'||e.key===' '){e.preventDefault();opened()?commit(index):open();return}
    if(e.altKey || e.ctrlKey || e.metaKey)return
    if(!['Home','End','ArrowDown','ArrowUp'].includes(e.key) && e.key.length!==1)return
    e.preventDefault()
    e.stopPropagation()
    if(!opened()){open();if(e.key==='ArrowDown'||e.key==='ArrowUp')return}
    if(e.key==='Home')focus(0)
    else if(e.key==='End')focus(select.options.length-1)
    else if(e.key==='ArrowDown')focus(index+1)
    else if(e.key==='ArrowUp')focus(index-1)
    else{
      clearTimeout(timeout)
      term+=e.key.toLowerCase()
      timeout=setTimeout(()=>term='',650)
      const i=Array.from(select.options).findIndex(o=>o.textContent?.toLowerCase().startsWith(term))
      if(i>=0)focus(i)
    }
  }
  // Clicking the trigger again must toggle it only once after light dismiss.
  trigger.addEventListener('pointerdown',()=>{wasOpen=opened()})
  trigger.onclick=e=>{if((e.detail && wasOpen)||opened())dismiss();else open()}
  document.addEventListener('scroll',e=>{if(!menu.contains(e.target as Node))dismiss()},true)
  window.addEventListener('resize',dismiss)
}

import {errorMessage} from './core.js'
import type {EditView,Link,Card} from './view.js'
import {ask,$,node,status} from './shared.js'
import {check} from './core.js'

export function selectionTools({api,run,folders,label,refresh}:EditView & {refresh:(id:number)=>Promise<void>}){
  const picked=new Map<number,Link>(),bar=$('bulk'),dialog=$('moving')
  const cards=()=>[...document.querySelectorAll<Card>('#bookmarkScroll .card')].filter(c=>!c.closest('[hidden]'))
  let last:Card|null=null
  function update(){
    $('selectedCount').textContent=picked.size+' selected'
    $('bulkMove').disabled=!picked.size
    const visible=cards()
    $('pickAll').textContent=visible.length&&visible.every(c=>picked.has(c.record.id))?'Clear loaded':'Select loaded'
  }
  function mark(card:Card,on:boolean){
    const link=card.record
    if(on)picked.set(link.id,link)
    else picked.delete(link.id)
    card.classList.toggle('picked',on)
    const box=card.querySelector<HTMLInputElement>('.choose')
    if(box)box.checked=on
  }
  function start(){
    bar.hidden=false
    $('centerPane').classList.add('selecting')
    update()
  }
  function toggle(card:Card,range=false){
    if(bar.hidden)start()
    const on=!picked.has(card.record.id),list=cards()
    let first=last?list.indexOf(last):-1,end=list.indexOf(card)
    if(range&&first>=0&&end>=0){
      for(const c of list.slice(Math.min(first,end),Math.max(first,end)+1))mark(c,on)
    }else mark(card,on)
    last=card
    update()
  }
  function finish(){
    picked.clear()
    last=null
    bar.hidden=true
    $('centerPane').classList.remove('selecting')
    for(const card of document.querySelectorAll?.<Card>('.card.picked')||[])mark(card,false)
  }
  $('selectMode').onclick=start
  $('finish').onclick=finish
  $('pickAll').onclick=()=>{
    const list=cards(),on=list.some(c=>!picked.has(c.record.id))
    for(const card of list)mark(card,on)
    update()
  }
  $('bulkMove').onclick=()=>{
    $('bulkDest').replaceChildren(...folders().map(f=>new Option(label(f),String(f.id))))
    $('bulkDest').sync?.()
    $('moveTitle').textContent='Move '+picked.size+(picked.size===1?' bookmark':' bookmarks')
    dialog.showModal()
  }
  $('moveCancel').onclick=()=>dialog.close()
  $('moveForm').onsubmit=e=>{
    e.preventDefault()
    const target=Number($('bulkDest').value),folder=folders().find(f=>f.id===target)
    dialog.close()
    run(async()=>{
      check(folder,'Choose an available collection.')
      const links=[...picked.values()].filter(l=>l.collectionId!==target)
      check(links.length,'These bookmarks are already in this collection.')
      if(folder.isPublic&&!await ask('Move publicly?',links.length+' bookmarks will be visible in '+label(folder)+'.','Move publicly'))return
      const failures:string[]=[]
      await navigator.locks.request('shelf-save',{ifAvailable:true},async lock=>{
        check(lock,'A save is running. Try again shortly.')
        for(const [index,link] of links.entries()){
          status('Moving '+(index+1)+' of '+links.length+'…')
          try{
            const expected=await api('detail',{id:link.id})
            check(expected.collectionId===link.collectionId&&expected.url===link.url,'Bookmark changed. Refresh first.')
            await api('update',{id:link.id,target,expected,publicApproved:!!folder.isPublic})
          }catch(error){failures.push(link.name+' — '+errorMessage(error))}
        }
      })
      finish()
      const result=(links.length-failures.length)+' moved · '+failures.length+' failed'
      try{await refresh(target)}finally{status(result,!!failures.length)}
      if(failures.length)await ask(result,failures.join('\n'),'OK')
    })
  }
  const pane=$('bookmarkScroll')
  pane.addEventListener?.('selectgroup',e=>{
    const list=cards().filter(card=>(e.target as Element).contains(card))
    const on=list.some(card=>!picked.has(card.record.id))
    for(const card of list)mark(card,on)
    update()
  })
  pane.addEventListener?.('pointerdown',e=>{
    if(bar.hidden||e.button!==0||e.pointerType!=='mouse'||(e.target as Element).closest('button,a,input,.card'))return
    const before=new Set(picked.keys()),box=node('div','','marquee')
    const list=cards()
    document.body.append(box)
    pane.setPointerCapture(e.pointerId)
    pane.onpointermove=move=>{
      const x=Math.min(e.clientX,move.clientX),y=Math.min(e.clientY,move.clientY)
      const w=Math.abs(e.clientX-move.clientX),h=Math.abs(e.clientY-move.clientY)
      Object.assign(box.style,{left:x+'px',top:y+'px',width:w+'px',height:h+'px'})
      const rects=list.map(card=>card.getBoundingClientRect())
      list.forEach((card,i)=>{
        const r=rects[i]
        mark(card,before.has(card.record.id)||(r.bottom>y&&r.top<y+h&&r.right>x&&r.left<x+w))
      })
      update()
    }
    pane.onlostpointercapture=()=>{box.remove();pane.onpointermove=null}
  })
  $('bookmarkScroll').addEventListener?.('click',e=>{
    const card=(e.target as Element).closest<Card>('.card')
    if(!card||(e.target as Element).closest('.cardActions'))return
    if(bar.hidden&&!(e.target as Element).closest('.choose'))return
    if(!(e.target as Element).closest('.choose'))e.preventDefault()
    e.stopPropagation()
    toggle(card,e.shiftKey)
  },true)
  return {finish,pick:(link:Link)=>{
    const card=cards().find(c=>c.record.id===link.id)
    if(card)toggle(card,false)
  },append(card:Card){
    const box=node('input','','choose')
    box.type='checkbox'
    box.setAttribute('aria-label','Select '+card.record.name)
    box.checked=picked.has(card.record.id)
    card.append(box)
  }}
}

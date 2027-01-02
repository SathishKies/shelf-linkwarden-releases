import {errorMessage} from './core.js'
import type {Folder,Stream,Drop,Render} from './view.js'
import {arrange} from './workspace.js'
import {$,node,status} from './shared.js'
import {folderMark} from './board-tools.js'

// Each overview owns its observer and queue. Discard late responses after
// navigation. Start near the viewport, then stream every page.
interface Group {
  folder:Folder,button:HTMLButtonElement,view:HTMLButtonElement,edit:HTMLButtonElement,select?:Element|null,
  updateStar:()=>void,section:HTMLElement,grid:HTMLElement,content:HTMLElement,note:HTMLElement,retry:HTMLButtonElement,
  near:boolean,expanded?:boolean,failed?:boolean,pending?:boolean,loaded?:boolean,iterator?:Stream|null
}
export function collectionView({prefs,folders,read,renderCards,dropTarget,open,starred=false,onStar}:{
  prefs:Awaited<ReturnType<typeof import('./preferences.js').preferences>>,folders:Folder[],
  read:(query:{id:number})=>Stream,renderCards:Render,dropTarget:Drop,open:(id:number)=>void,starred?:boolean,onStar:()=>void
}){
  const root=$('groups'), groups:Group[]=[], queue=new Set<Group>(), lookup=new Map<Element,Group>()
  let active=true, running=0
  const observer=globalThis.IntersectionObserver && new IntersectionObserver(entries=>{
    for(const entry of entries){
      const group=lookup.get(entry.target)
      if(!group)continue
      group.near=entry.isIntersecting
      schedule(group)
    }
  },{rootMargin:'160px'})
  function schedule(g:Group){
    queue.delete(g)
    if(active && g.expanded && (g.near || g.iterator) && !g.failed && !g.loaded && !g.pending)queue.add(g)
    pump()
  }
  function pump(){
    while(active && running<2 && queue.size){
      const next=queue.values().next().value!
      queue.delete(next)
      void load(next)
    }
  }
  async function load(g:Group){
    running++
    g.pending=true
    g.note.textContent='Loading bookmarks…'
    g.retry.hidden=true
    g.grid.dataset.loading='true'
    try{
      g.iterator ??= read({id:g.folder.id})
      // One page per queue turn lets two large collections share bandwidth.
      const {value,done}=await g.iterator.next()
      if(!active)return
      if(value)renderCards(value,g.grid,g.folder.id)
      if(done){
        g.grid.dataset.loading='false'
        g.note.textContent=g.grid.childElementCount?'':'No web bookmarks yet.'
        g.loaded=true
        observer?.unobserve(g.section)
      }
    }catch(error){
      g.failed=true
      g.note.textContent=errorMessage(error)
      g.retry.hidden=false
    }finally{
      running--
      g.pending=false
      schedule(g)
    }
  }
  function expand(g:Group,state:boolean){
    g.expanded=state
    g.button.setAttribute('aria-expanded',String(state))
    g.content.hidden=!state
    schedule(g)
  }
  for(const folder of folders){
    if(starred&&!prefs.flags['star'+folder.id])continue
    const section=node('section','','group'), header=node('div','','groupHead')
    const button=node('button','','disclosure')
    button.append(node('i',''),folderMark(folder),node('span',folder.name,'collectionName'))
    button.title=folder.name+' · #'+folder.id
    if(folder.isPublic)button.append(node('small','Public'))
    const view=node('button','↗','quiet focusGroup')
    view.id='focus-'+folder.id
    view.title='Focus collection'
    view.setAttribute('aria-label','Focus collection '+folder.name)
    view.onclick=()=>open(folder.id)
    const content=node('div','','groupContent'),grid=node('div','','previewGrid')
    content.id='preview-'+folder.id
    button.setAttribute('aria-controls',content.id)
    const retry=node('button','Retry','quiet'),note=node('p','','groupNote')
    note.setAttribute('role','status')
    retry.hidden=true
    content.append(grid,note,retry)
    const edit=node('button','','quiet editFolder')
    edit.id='edit-folder-'+folder.id
    edit.dataset.editFolder=String(folder.id)
    edit.title='Edit collection'
    edit.setAttribute('aria-label','Edit collection '+folder.name)
    const star=node('button','','quiet star')
    function updateStar(){
      const on=!!prefs.flags['star'+folder.id]
      star.textContent=on?'★':'☆'
      star.setAttribute('aria-pressed',String(on))
      star.title=(on?'Unstar ':'Star ')+folder.name
      star.setAttribute('aria-label',star.title)
    }
    updateStar()
    star.onclick=()=>{
      const key='star'+folder.id
      prefs.save({[key]:!prefs.flags[key]})
      updateStar()
      if(starred)onStar()
      else if(prefs.flags.sort==='star'){sort();star.focus()}
    }
    header.append(button,view,edit,star)
    if(typeof document.body?.append==='function'){
      const select=node('button','Select loaded','quiet selectGroup')
      select.setAttribute('aria-label','Select loaded bookmarks in '+folder.name)
      select.onclick=()=>section.dispatchEvent(new CustomEvent('selectgroup',{bubbles:true}))
      header.append(select)
    }
    section.append(header,content)
    dropTarget(section,folder)
    const g:Group={folder,button,view,edit,select:header.querySelector?.('.selectGroup'),updateStar,section,grid,content,note,retry,near:!observer}
    retry.onclick=()=>{
      g.grid.replaceChildren()
      g.failed=false
      g.iterator=null
      schedule(g)
    }
    button.onclick=()=>{
      expand(g,!g.expanded)
      prefs.save({['group'+folder.id]:g.expanded})
    }
    groups.push(g)
    lookup.set(section,g)
    observer?.observe(section)
  }
  let origin:number|null=null,twoColumns=false,visible:Group[]=[]
  function place(){
    const focus=root.contains?.(document.activeElement)?document.activeElement:null
    if(twoColumns){
      const columns=[node('div','','stack'),node('div','','stack')]
      visible.forEach((g,i)=>columns[i%2].append(g.section))
      root.replaceChildren(...columns)
    }else root.replaceChildren(...visible.map(g=>g.section))
    if(focus?.isConnected && focus instanceof HTMLElement)focus.focus({preventScroll:true})
  }
  function adapt(){
    const next=prefs.flags.view==='columns'&&$('centerPane').clientWidth>=650
    if(next!==twoColumns){twoColumns=next;place()}
  }
  const resize=globalThis.ResizeObserver&&new ResizeObserver(adapt)
  resize?.observe($('centerPane'))
  function sort(){
    const byId=new Map(groups.map(g=>[g.folder.id,g]))
    const ordered=arrange(folders,prefs.flags,starred).map(f=>byId.get(f.id)!)
    visible=ordered
    place()
    $('sortGroups').value=prefs.flags.sort??'server'
    $('sortGroups').dataset.active=String(prefs.flags.sort!=='server')
    $('sortGroups').sync?.()
    for(const g of groups)g.button.draggable=!starred&&prefs.flags.sort==='custom'
    return ordered
  }
  function reorder(id:number,to:number){
    const ids=arrange(folders,prefs.flags).map(f=>f.id)
    const i=ids.indexOf(id)
    if(i<0||to<0||to>=ids.length||i===to)return
    ids.splice(i,1);ids.splice(to,0,id)
    prefs.save({order:ids})
    sort().find(g=>g.folder.id===id)!.button.focus()
    status('Collection order saved on this device.')
  }
  for(const g of groups){
    const {button,folder}=g
    button.ondragstart=e=>{
      origin=folder.id
      e.dataTransfer!.effectAllowed='move'
      e.dataTransfer!.setData('application/x-shelf-group',String(origin))
    }
    button.ondragend=()=>{origin=null;delete root.dataset.sorting}
    button.ondragover=e=>{if(origin){e.preventDefault();root.dataset.sorting='true'}}
    button.ondrop=e=>{
      if(!origin)return
      e.preventDefault();e.stopPropagation()
      reorder(origin,arrange(folders,prefs.flags).indexOf(folder))
      origin=null;delete root.dataset.sorting
    }
    button.onkeydown=e=>{
      if(!e.altKey||!['ArrowUp','ArrowDown'].includes(e.key))return
      e.preventDefault()
      if(!button.draggable)return status('Choose Custom order in All collections first.')
      reorder(folder.id,arrange(folders,prefs.flags).indexOf(folder)+(e.key==='ArrowUp'?-1:1))
    }
  }
  const [first]=sort()
  const saved=groups.some(g=>typeof prefs.flags['group'+g.folder.id]==='boolean')
  if(!saved && first)prefs.save({['group'+first.folder.id]:true})
  for(const g of groups)expand(g,!!(prefs.flags['group'+g.folder.id] ?? (!saved && g===first)))
  function expandAll(state:boolean){
    const changes:Record<string,boolean>={}
    for(const g of groups){
      expand(g,state)
      changes['group'+g.folder.id]=state
    }
    prefs.save(changes)
  }
  $('sortGroups').onchange=()=>{
    const mode=$('sortGroups').value as NonNullable<typeof prefs.flags.sort>
    prefs.save({sort:mode,alpha:mode==='alpha'});sort()
    status(mode==='custom'?'Drag headings to reorder on this device.':(['old','date'].includes(mode)&&folders.some(f=>!f.createdAt)?'Undated collections appear last.':''))
  }
  $('expand').onclick=()=>expandAll(true)
  $('collapse').onclick=()=>expandAll(false)
  const modes=['density','spacious','columns','listView']
  function view(mode:string){
    prefs.flags.view=mode
    adapt()
    $('centerPane').dataset.view=mode
    $('centerPane').classList.toggle('compact',mode==='density')
    for(const id of modes)$(id).setAttribute('aria-pressed',String(id===mode))
  }
  view(prefs.flags.view??'spacious')
  for(const id of modes)$(id).onclick=()=>{view(id);prefs.save({view:id,compact:id==='density'})}
  function refreshHeading(folder:Folder){
    const g=groups.find(item=>item.folder.id===folder.id)
    if(!g)return
    g.button.querySelector('.collectionName')!.textContent=folder.name
    g.button.title=folder.name+' · #'+folder.id
    g.button.querySelector('.folderIcon')!.replaceWith(folderMark(folder))
    g.view.setAttribute('aria-label','Focus collection '+folder.name)
    g.edit.setAttribute('aria-label','Edit collection '+folder.name)
    g.select?.setAttribute('aria-label','Select loaded bookmarks in '+folder.name)
    g.updateStar()
    if(['alpha','desc'].includes(prefs.flags.sort??'server')){
      const ordered=arrange(folders,prefs.flags,starred)
      if(ordered.some((f,i)=>f!==visible[i]?.folder))sort()
    }
  }
  return {refreshHeading,disconnect(){active=false;resize?.disconnect();observer?.disconnect();queue.clear();lookup.clear()}}
}

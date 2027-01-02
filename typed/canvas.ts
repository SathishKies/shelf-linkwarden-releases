import type {Bookmark,SavedTab} from './models.js'
import {check,webURL} from './core.js'

import type {Folder} from './view.js'
interface CanvasActions {
  folders:()=>Folder[]
  currentId:()=>number|undefined
  label:(folder:Folder)=>string
  icon:(folder:Folder)=>HTMLElement
  open:(id:number)=>void
  drop:(item:HTMLButtonElement,folder:Folder)=>void
  save:(link:SavedTab,id:number,name:string,tags:string)=>Promise<boolean>
}

export function recentLinks<T extends Bookmark & {createdAt?:string}>(rows:readonly T[]){
  // Older local snapshots have IDs but no creation timestamps.
  const ordered=rows.map(row=>({row,time:Date.parse(row.createdAt??'')}))
  const dated=ordered.every(item=>Number.isFinite(item.time))
  ordered.sort((a,b)=>dated ? b.time-a.time || b.row.id-a.row.id : b.row.id-a.row.id)
  return ordered.slice(0,30).map(item=>item.row)
}

function el<T extends HTMLElement=HTMLElement>(id:string){
  const node=document.getElementById(id)
  check(node,'Missing Canvas control '+id)
  return node as T
}

export function canvas(actions:CanvasActions){
  const list=el('railFolders')
  const entries=new Map<number,HTMLButtonElement>()
  function highlight(){
    const id=actions.currentId()
    for(const [key,item] of entries)item.setAttribute('aria-current',String(id===key))
  }
  function render(){
    entries.clear()
    const fragment=document.createDocumentFragment()
    for(const folder of actions.folders()){
      const item=document.createElement('button')
      item.type='button'
      item.className='railFolder'
      item.title=actions.label(folder)
      item.dataset.folder=String(folder.id)
      const name=document.createElement('span')
      name.textContent=folder.name
      item.append(actions.icon(folder),name)
      item.onclick=()=>actions.open(folder.id)
      actions.drop(item,folder)
      entries.set(folder.id,item)
      fragment.append(item)
    }
    list.replaceChildren(fragment)
    highlight()
  }
  const tags=el('showTags'),panel=el('tagPanel')
  tags.onclick=()=>{
    panel.hidden=!panel.hidden
    tags.setAttribute('aria-expanded',String(!panel.hidden))
    if(!panel.hidden){
      const input=el('tagFilter')
      if(!input.hidden)input.focus()
      else panel.scrollIntoView({block:'nearest'})
    }
  }
  el('railAdd').onclick=()=>el('addFolder').click()

  const dialog=el<HTMLDialogElement>('bookmarkDialog')
  const form=el<HTMLFormElement>('bookmarkForm')
  const dest=el<HTMLSelectElement>('bookmarkDest')
  const name=el<HTMLInputElement>('bookmarkName')
  const error=el('bookmarkError')
  function destination(){
    el('bookmarkNew').hidden=!!dest.value
    name.required=!dest.value
  }
  dest.onchange=destination
  dialog.oncancel=e=>{if(form.inert)e.preventDefault()}
  el('bookmarkCancel').onclick=()=>dialog.close()
  el('addBookmark').onclick=()=>{
    form.reset()
    error.textContent=''
    const folders=actions.folders()
    dest.replaceChildren(new Option('+ New collection',''))
    for(const folder of folders)dest.add(new Option(actions.label(folder),String(folder.id)))
    dest.value=String(actions.currentId()??folders[0]?.id??'')
    dest.dispatchEvent(new Event('change'))
    dialog.showModal()
  }
  form.onsubmit=async e=>{
    e.preventDefault()
    if(form.inert)return
    form.inert=true
    error.textContent=''
    try{
      const url=webURL(el<HTMLInputElement>('bookmarkURL').value.trim())
      check(url && url.length<=2048,'Enter an HTTP or HTTPS address without embedded credentials.')
      const title=el<HTMLInputElement>('bookmarkTitle').value.trim()||new URL(url).hostname
      if(!dest.value)check(name.value.trim(),'Enter a collection name.')
      if(await actions.save({url,name:title},Number(dest.value),name.value.trim(),el<HTMLInputElement>('bookmarkTags').value))dialog.close()
    }catch(e){
      error.textContent=e instanceof Error?e.message:'Could not save the bookmark.'
    }finally{form.inert=false}
  }
  return {render,highlight}
}

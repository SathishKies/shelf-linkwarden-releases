import {$,node} from './shared.js'
import {folderMark} from './board-tools.js'
import {drawGlyph} from './collection-icon.js'
import names from './icons/names.js'
import {check} from './core.js'

const palette=['#e5484d','#e87c18','#d5a115','#219653','#0d9488','#0987c7','#2463db','#7656d4','#bd429b','#697386']
const friendly=name=>name.replace(/([a-z0-9])([A-Z])/g,'$1 $2')
const slug=s=>s.toLowerCase().replace(/[^a-z0-9]/g,'')

export function folderEditor({api,run,updated}){
  const dialog=$('folderEditor'), grid=$('iconGrid'),filter=$('iconFilter')
  let original,draft,limit,lastGrid
  const hex=node('input','')
  hex.setAttribute('aria-label','Custom hexadecimal color')
  hex.placeholder='#2463db'
  hex.maxLength=7
  hex.pattern='#[0-9a-fA-F]{6}'
  hex.title='Enter six hexadecimal digits after #'
  for(const color of palette){
    const b=node('button','','swatch')
    b.type='button'
    b.style.backgroundColor=color
    b.title=color
    b.dataset.color=color
    b.setAttribute('aria-label','Choose '+color)
    b.onclick=()=>{hex.value=color;hex.oninput()}
    $('colors').append(b)
  }
  $('colors').append(hex)
  function preview(){
    $('folderPreview').replaceChildren(folderMark(draft))
    for(const b of $('colors').querySelectorAll('button'))b.setAttribute('aria-pressed',String(b.dataset.color===draft.color?.toLowerCase()))
    for(const b of grid.children)b.setAttribute('aria-pressed',String(b.dataset.name===draft.icon))
  }
  function paint(append=false){
    const q=slug(filter.value)
    const signature=JSON.stringify([q,draft.iconWeight,draft.color,limit])
    if(!append&&signature===lastGrid){grid.scrollTop=0;preview();return}
    lastGrid=signature
    const found=q?names.filter(n=>slug(n).includes(q)):names
    if(!append){grid.replaceChildren();grid.scrollTop=0}
    const start=grid.childElementCount
    for(const name of found.slice(start,limit)){
      const button=node('button','','symbol')
      button.type='button'
      button.title=friendly(name)
      button.dataset.name=name
      button.setAttribute('aria-label',button.title)
      // Use packaged geometry directly. Avoid decoding dozens of separate
      // SVG image documents on the first modal paint.
      const glyph=node('span','','folderIcon')
      glyph.setAttribute('aria-hidden','true')
      button.append(glyph)
      drawGlyph(glyph,name,draft.iconWeight,draft.color)
      button.onclick=()=>{draft.icon=name;preview()}
      grid.append(button)
    }
    $('iconCount').textContent=found.length?Math.min(limit,found.length)+' of '+found.length:'No matching icons'
    $('moreIcons').hidden=found.length<=limit
    preview()
    if(append)grid.children[start]?.focus()
  }
  hex.oninput=()=>{if(/^#[a-f0-9]{6}$/i.test(hex.value)){draft.color=hex.value;paint()}}
  filter.oninput=()=>{limit=48;paint()}
  filter.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();grid.firstElementChild?.focus()}}
  $('moreIcons').onclick=()=>{limit+=48;paint(true)}
  $('iconWeight').onchange=()=>{draft.iconWeight=$('iconWeight').value;paint()}
  $('resetIcon').onclick=()=>{draft.icon='';preview()}
  $('folderCancel').onclick=()=>dialog.close()
  dialog.oncancel=e=>{if($('folderSave').disabled)e.preventDefault()}
  $('folderForm').onsubmit=e=>{
    e.preventDefault()
    draft.name=$('collectionName').value.trim()
    draft.description=$('collectionDescription').value.trim()
    const patch={}
    for(const k of ['name','description','color','icon','iconWeight']){
      if((draft[k]??'')!==(original[k]??''))patch[k]=draft[k]
    }
    if(!Object.keys(patch).length){dialog.close();return}
    return run(async()=>{
      $('folderSave').disabled=$('folderCancel').disabled=true
      $('folderError').textContent=''
      $('folderForm').inert=true
      try{
        const result=await navigator.locks.request('shelf-save',{ifAvailable:true},lock=>{
          check(lock,'Another save is in progress. Try again shortly.')
          return api('editCollection',{id:original.id,expected:original,patch})
        })
        dialog.close()
        updated(result)
      }catch(error){$('folderError').textContent=error.message}
      finally{
        $('folderForm').inert=false
        $('folderSave').disabled=$('folderCancel').disabled=false
        if(dialog.open)$('folderSave').focus()
      }
    })
  }
  return folder=>{
    if(!folder)return
    original={...folder}
    draft={...folder}
    $('collectionName').value=folder.name
    $('collectionDescription').value=folder.description??''
    hex.value=/^#[a-f0-9]{6}$/i.test(folder.color)?folder.color:'#2463db'
    $('iconWeight').value=folder.iconWeight || 'regular'
    if(!$('iconWeight').value)$('iconWeight').value='regular'
    $('iconWeight').sync?.()
    $('folderError').textContent=''
    filter.value=''
    limit=48
    paint()
    dialog.showModal()
    dialog.scrollTop=0
  }
}

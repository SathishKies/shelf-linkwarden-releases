import {errorMessage} from './core.js'
import type {ReadView,Browse,Query,Windows,Folder} from './view.js'
import {$,node,ext} from './shared.js'
import {check,webURL} from './core.js'

export function navigation({api,run,browse,state}:ReadView & {browse:Browse,state:()=>{current:Query,starred:boolean,knownWindows:Windows,folders:Folder[]}}){
  let tagNext:import("./models.js").Cursor|null|undefined,tagBusy=false
  const knownTags=new Map<number,{btn:HTMLButtonElement,name:string}>()
  async function loadTags(reset=false) {
    if(tagBusy)return
    tagBusy=true
    $('tagMore').disabled=true
    $('tagState').textContent='Loading tags…'
    try {
      const page=await api('tags',{cursor:reset ? undefined : tagNext??undefined})
      if(reset){knownTags.clear();$('tagList').replaceChildren();tagNext=null}
      const prior=knownTags.size
      for(const tag of page.rows){
        if(knownTags.has(tag.id))continue
        const btn=node('button','','tagRow')
        btn.append(node('span','#'),node('span',tag.name))
        btn.title=tag.name
        btn.dataset.id=String(tag.id)
        btn.onclick=()=>run(()=>browse({tagId:tag.id,tagName:tag.name}))
        knownTags.set(tag.id,{btn,name:tag.name})
        $('tagList').append(btn)
      }
      tagNext=knownTags.size===prior || page.next===tagNext ? null : page.next
      $('tagFilter').hidden=knownTags.size<8
      $('tagMore').textContent='More tags'
      $('tagMore').hidden=!tagNext
      filterTags()
    } catch(e) {
      $('tagState').textContent=errorMessage(e)
      $('tagMore').textContent='Retry tags'
      $('tagMore').hidden=false
    } finally {tagBusy=false;$('tagMore').disabled=false}
  }
  function filterTags(){
    const {current,starred}=state()
    $('allCollections').setAttribute('aria-current',String(!!current && !current.id && !current.tagId && !current.query&&!current.duplicates&&!current.recent&&!starred))
    $('stars').setAttribute('aria-current',String(starred&&!!current&&!current.id&&!current.query&&!current.tagId&&!current.duplicates&&!current.recent))
    $('recent').setAttribute('aria-current',String(!!current?.recent))
    $('duplicates').setAttribute('aria-current',String(!!current?.duplicates))
    const q=($('tagFilter').value||'').trim().toLowerCase()
    let count=0
    for(const [id,{btn,name}] of knownTags){
      btn.hidden=!name.toLowerCase().includes(q)
      if(!btn.hidden) count++
      btn.setAttribute('aria-current',current?.tagId===id?'true':'false')
    }
    $('tagState').textContent=count ? '' : knownTags.size?'No matches in loaded tags.':'No tags yet.'
  }

  function showMatches(query:string){
    const {knownWindows,folders}=state()
    const q=query.toLowerCase(),root=$('matches')
    root.replaceChildren()
    function group<T>(name:string,rows:T[],label:(row:T)=>string,go:(row:T)=>Promise<void>){
      if(!rows.length)return
      root.append(node('h2',name+' · '+rows.length))
      const list=node('div','','matchList')
      for(const row of rows){
        const btn=node('button',label(row),'quiet')
        btn.title=btn.textContent??''
        btn.onclick=()=>run(()=>go(row))
        list.append(btn)
      }
      root.append(list)
    }
    const matches=(v?:string)=>v?.toLowerCase().includes(q)
    group('Open tabs',knownWindows.flatMap(([,tabs])=>tabs).filter(t=>webURL(t.url)&&(matches(t.title)||matches(t.url))),
      t=>'↗  '+(t.title||t.url),async t=>{
        const live=await ext.tabs.get(t.id)
        check(!live.incognito&&live.url===t.url,'Tab changed. Search again.')
        await ext.tabs.update(t.id,{active:true})
        await ext.windows.update(live.windowId,{focused:true})
      })
    group('Collections',folders.filter(f=>matches(f.name)),f=>'▱  '+f.name,f=>browse({id:f.id}))
    group('Tags',[...knownTags].filter(([,t])=>matches(t.name)),([,t])=>'# '+t.name,([id,t])=>browse({tagId:id,tagName:t.name}))
    root.hidden=!root.childElementCount
    if(!root.hidden)root.append(node('h2','Bookmarks'))
  }
  $('tagMore').onclick=()=>loadTags()
  $('tagFilter').oninput=filterTags
  return {loadTags,filterTags,showMatches}
}

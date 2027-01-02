import type {API,Card,Link,Folders,Draggable,Render} from './view.js'
import {node} from './shared.js'
import {webURL} from './core.js'
import {icons} from './board-tools.js'

export function cardView({api,folders,actions,bulk,cardOrder,draggable}:{
  api:API,folders:Folders,draggable:Draggable,
  actions:{attach:(card:Card,link:Link)=>void},bulk:{append:(card:Card)=>void},
  cardOrder:(card:Card,link:Link,a:HTMLAnchorElement,grid:HTMLElement,id?:number)=>void
}){
  const paint=icons(api)
  // Retain one accessible link per item for tab navigation, selection and
  // server ordering. Only mount expensive contents near the viewport.
  const virtual=globalThis.IntersectionObserver?new IntersectionObserver(entries=>{
    for(const {target,isIntersecting} of entries){
      const card=target as Card
      if(!card.isConnected){virtual?.unobserve(card);continue}
      if(isIntersecting)mount(card)
      else if(!card.matches(':focus-within,.dragging')&&card.dataset.ready){
        const a=card.firstElementChild!
        a.replaceChildren()
        card.replaceChildren(a)
        card.oncontextmenu=null
        delete card.dataset.ready
      }
    }
  },{rootMargin:'200px'}):null

  function mount(card:Card){
    if(card.dataset.ready)return
    card.dataset.ready='true'
    const {record:link}=card
    const a=(card.firstChild||card.children[0]) as HTMLAnchorElement
    const url=webURL(link.url)!,host=new URL(url).hostname
    const domain=node('small','','domain')
    domain.append(node('span',link.name,'domainName'))
    const mark=node('span',host.replace(/^www\./,'')[0]?.toUpperCase()||'•','mark')
    mark.setAttribute('aria-hidden','true')
    domain.prepend(mark)
    a.append(domain,node('strong',link.description||host))
    if(card.origin)a.append(node('small',card.origin,'originFolder'))
    if(typeof document.body?.append==='function'){
      a.dataset.host=host
      const tags=(link.tags||[]).filter(Boolean)
      if(tags.length){
        const chips=node('span','','chips')
        for(const name of tags.slice(0,2))chips.append(node('span',name))
        if(tags.length>2)chips.append(node('span','+'+(tags.length-2)))
        chips.title=tags.join(', ')
        a.title=link.name+' · '+url+' · '+chips.title
        a.append(chips)
      }
    }
    actions.attach(card,link)
    if(typeof document.body?.append==='function')bulk.append(card)
    paint(mark,url)
  }
  const renderCards:Render=(rows,grid,collectionId)=>{
    const batch:DocumentFragment|HTMLElement=typeof document.createDocumentFragment==='function'?document.createDocumentFragment():grid
    for(const link of rows){
      const url=webURL(link.url)
      if(!url)continue
      const card=node('article','','card') as Card
      card.record=link
      if(!collectionId)card.origin=folders().find(f=>f.id===link.collectionId)?.name
      const a=node('a','','cardLink')
      a.draggable=false
      a.href=url
      a.target='_blank'
      a.rel='noopener noreferrer'
      a.title=link.name+' · '+url
      a.setAttribute('aria-label',a.title+(link.tags?.length?' · '+link.tags.join(', '):''))
      cardOrder(card,link,a,grid,collectionId)
      card.append(a)
      draggable(card,{link})
      batch.append(card)
      if(virtual){
        card.dataset.virtual='true'
        a.onfocus=()=>mount(card)
        card.onpointerenter=()=>mount(card)
        virtual.observe(card)
      }else mount(card)
    }
    if(batch!==grid)grid.append(batch)
  }
  return {renderCards,disconnect:()=>virtual?.disconnect()}
}

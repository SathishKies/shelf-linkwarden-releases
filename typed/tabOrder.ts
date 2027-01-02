import {check,webURL} from './core.js'

interface Tab {
  id?:number
  windowId:number
  index:number
  url?:string
  pinned?:boolean
  incognito?:boolean
}

// Use live browser indexes. The visible list hides internal and duplicate URLs.
export function tabMove(tabs:Tab[],windowId:number,source:Tab,target:Tab,after:boolean){
  const live=(expected:Tab)=>{
    const tab=tabs.find(t=>t.id===expected.id)
    check(tab && Number.isInteger(tab.id) && tab.windowId===windowId && !tab.incognito &&
      webURL(tab.url) && webURL(tab.url)===webURL(expected.url) && !!tab.pinned===!!expected.pinned,
      'Tabs changed. Try moving the tab again.')
    return tab
  }
  const from=live(source),to=live(target)
  check(!!from.pinned===!!to.pinned,'Pinned tabs must stay together.')
  const index=to.index+Number(after)-Number(from.index<to.index)
  if(from.id===to.id || from.index===index)return null
  check(from.id!==undefined)
  return {id:from.id,index}
}

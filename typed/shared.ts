import {messenger} from './messaging.js'
export const ext = globalThis.browser ?? chrome
export const $:Lookup=((id:string)=>document.getElementById(id)) as Lookup
export function status(text:string, bad=false) {
  $('status').textContent = text
  $('status').className = bad ? 'error' : ''
}
export const call=messenger(ext.runtime)
export function node<K extends keyof HTMLElementTagNameMap>(tag:K, text:string|null, className?:string) {
  const el = document.createElement(tag)
  el.textContent = text
  if (className) el.className = className
  return el
}

// Shared confirmation for opening groups, public destinations and disconnecting.
export function ask(title:string,message:string,action:string){
  if(!document.body?.append)return Promise.resolve(confirm(message))
  return new Promise<boolean>(resolve=>{
    const dialog=node('dialog','','confirmDialog')
    const heading=node('h2',title)
    heading.id='decisionTitle'
    dialog.setAttribute('aria-labelledby',heading.id)
    const info=node('p',message)
    info.id='decisionText'
    dialog.setAttribute('aria-describedby',info.id)
    const row=node('div','','row')
    const cancel=node('button','Cancel','quiet'),accept=node('button',action)
    cancel.autofocus=true
    cancel.onclick=()=>dialog.close()
    accept.onclick=()=>dialog.close('accept')
    row.append(cancel,accept)
    dialog.append(heading,info,row)
    document.body.append(dialog)
    dialog.onclose=()=>{dialog.remove();resolve(dialog.returnValue==='accept')}
    dialog.showModal()
  })
}

import {check} from './core.js'
export const ext = globalThis.browser ?? chrome
export const $ = id => document.getElementById(id)
export function status(text, bad=false) {
  $('status').textContent = text
  $('status').className = bad ? 'error' : ''
}
export async function call(op, data={}) {
  const result = await ext.runtime.sendMessage({...data,op})
  if(result?.network)throw Object.assign(new Error(result.error),{network:true})
  check(result && !result.error, result?.error || 'Background unavailable. Reload the extension.')
  return result.value
}
export function node(tag, text, className) {
  const el = document.createElement(tag)
  el.textContent = text
  if (className) el.className = className
  return el
}

// Shared confirmation for opening groups, public destinations and disconnecting.
export function ask(title,message,action){
  if(!document.body?.append)return Promise.resolve(confirm(message))
  return new Promise(resolve=>{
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

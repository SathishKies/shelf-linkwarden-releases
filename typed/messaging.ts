import {check,isRecord,validId,webURL} from './core.js'
import {named} from './contracts.js'
import type {Filter,Changes} from './contracts.js'
import type {Credentials,Cursor} from './models.js'
import type {client} from './api.js'

type Previous={previous?:string|null}
type Login={base:string,remember?:boolean} & Previous & (
  ({method:'password'} & Credentials) | {method?:undefined,token:string}
)
type Staged={ [K in keyof Changes]:{action:K,data:Changes[K]} }[keyof Changes]
export type Actions=Changes & {
  list:Filter
  tags:{cursor?:Cursor}
  detail:{id:number}
  collections:object
  profile:{cachedOnly?:boolean}
  favicon:{origin:string,cachedOnly?:boolean}
  snapshot:{initial?:boolean}
  wake:{force?:boolean}
  stage:Staged
}
export type Inputs={status:object,connect:Login,clear:Previous} & {
  [K in keyof Actions]:Actions[K] & {key:string}
}
type Operation=keyof Inputs
export type Message={ [K in Operation]:{op:K} & Inputs[K] }[Operation]
export type Settings=Extract<Message,{op:'connect'|'clear'}>
export type Write=Extract<Message,{op:keyof Changes}>
export type Status={supportsOffline:boolean,device:boolean,remember:boolean,key?:string,base?:string}
import type {Snapshot} from './journal.js'
type API=ReturnType<typeof client>
type Result={ [K in keyof API]:Awaited<ReturnType<API[K]>> }
type Connected=true|{revocationFailed:true}
export type Outputs=Result & {
  status:Status,connect:Connected,clear:Connected,wake:true,favicon:string,
  profile:{name:string,avatar:string}|null,snapshot:Snapshot|null,stage:{copy:Snapshot,result:Result[keyof Changes]}
}

const cursor=(v:unknown)=>v===undefined || typeof v==='string' || validId(v)
const optionalFlag=(v:unknown)=>v===undefined || typeof v==='boolean'
const text=(v:unknown):v is string=>typeof v==='string' && v.length<=2048
function validChange(op:unknown,m:unknown){
  if(!isRecord(m) || !optionalFlag(m.publicApproved))return false
  if(op==='create')return text(m.name) && !!m.name.trim()
  if(!validId(m.id))return false
  const p=m.patch
  switch(op){
    case 'add':return isRecord(m.item) && text(m.item.name) && text(m.item.url) &&
      !!webURL(m.item.url) && Array.isArray(m.tags) &&
      m.tags.every(t=>isRecord(t) && typeof t.name==='string' && t.name.length<=50)
    case 'editCollection':return named(m.expected) && m.expected.id===m.id && isRecord(p) &&
      Object.entries(p).every(([key,value])=>['name','description','color','icon','iconWeight'].includes(key) && text(value))
    case 'reorder':return validId(m.collectionId) && (m.beforeId===null || validId(m.beforeId))
    case 'update':return validId(m.target) &&
      (m.expected===undefined || isRecord(m.expected) && m.expected.id===m.id &&
        validId(m.expected.collectionId) && typeof m.expected.name==='string' && typeof m.expected.url==='string' &&
        (m.expected.description===undefined || typeof m.expected.description==='string') &&
        Array.isArray(m.expected.tags) && m.expected.tags.every(t=>typeof t==='string')) &&
      (p===undefined || isRecord(p) && text(p.name) && text(p.url) && !!webURL(p.url) &&
        text(p.description) && Array.isArray(p.tags) &&
        p.tags.every(t=>typeof t==='string' && t.trim() && t.length<=50))
    default:return false
  }
}

// Extension messages are structured clones, including requests from older open tabs.
export function validMessage(m:unknown):m is Message{
  if(!isRecord(m))return false
  if(m.op==='status')return true
  if(m.op==='connect' || m.op==='clear'){
    if(m.previous!=null && typeof m.previous!=='string')return false
    if(m.op==='clear')return true
    if(typeof m.base!=='string' || !optionalFlag(m.remember))return false
    return m.method==='password' ? typeof m.username==='string' && typeof m.password==='string' &&
      (m.code===undefined || typeof m.code==='string') : m.method===undefined && typeof m.token==='string'
  }
  if(typeof m.key!=='string' || !m.key)return false
  switch(m.op){
    case 'collections':return true
    case 'snapshot':return optionalFlag(m.initial)
    case 'wake':return optionalFlag(m.force)
    case 'profile':return optionalFlag(m.cachedOnly)
    case 'favicon':return typeof m.origin==='string' && optionalFlag(m.cachedOnly)
    case 'detail':return validId(m.id)
    case 'list':return cursor(m.cursor) && optionalFlag(m.strictOrder) &&
      (m.id===undefined || validId(m.id)) && (m.tagId===undefined || validId(m.tagId)) &&
      (m.query===undefined || typeof m.query==='string')
    case 'tags':return cursor(m.cursor)
    case 'stage':return validChange(m.action,m.data)
    default:return validChange(m.op,m)
  }
}

export function messenger(runtime:{sendMessage:(message:Message)=>Promise<unknown>}){
  function call(op:'status'):Promise<Status>
  function call<K extends Exclude<Operation,'status'>>(op:K,data:Inputs[K]):Promise<Outputs[K]>
  async function call<K extends Operation>(op:K,data?:Inputs[K]):Promise<Outputs[K]>{
    const message={...data,op}
    check(validMessage(message),'Invalid Shelf request.')
    const result=await runtime.sendMessage(message)
    check(isRecord(result),'Background unavailable. Reload the extension.')
    if(result.verification || result.network)
      throw Object.assign(new Error(String(result.error)),result.verification?{verification:true}:{network:true})
    check(!result.error && 'value' in result,String(result.error || 'Background unavailable. Reload the extension.'))
    return result.value as Outputs[K]
  }
  return call
}

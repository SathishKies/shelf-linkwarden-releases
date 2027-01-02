import {loadProfile} from './profile.js'
import {signIn,revokeSession} from './session.js'
import {client} from './api.js'
import {baseURL,originPattern,check,Problem} from './core.js'
import {vault,seal,unlock} from './vault.js'
import type {Account} from './vault.js'
import {validMessage} from './messaging.js'
import type {Settings,Status} from './messaging.js'
import {synchronizer} from './sync.js'
import type {Snapshot} from './journal.js'
import type {Changes} from './contracts.js'

interface StorageData {
  account:Account
  shelfProfile:{key:string,time:number,value:Awaited<ReturnType<typeof loadProfile>>}
  base:string
  offlineCopy:Snapshot
  pendingTabs:Changes['add'][]
  syncState:{key:string,offline?:boolean,error?:string,time?:number}
}
export interface Area {
  get(key:keyof StorageData):Promise<Partial<StorageData>>
  set(data:Partial<StorageData>):Promise<void>
  remove(key:string):Promise<void>
}
interface Sender {url?:string,id?:string,tab?:{incognito?:boolean}}
type Listener=(message:unknown,sender:Sender,reply:(response:object)=>void)=>boolean
type Access={origins:string[]}
type Startup={addListener:(fn:()=>void)=>void}
export interface Extension {
  alarms?:{
    get(name:string):Promise<unknown>
    create(name:string,info:{periodInMinutes:number}):Promise<void>
    onAlarm:{addListener:(fn:(event:{name:string})=>void)=>void}
  }
  storage:{local:Area,session:Area}
  permissions:{contains:(p:Access)=>Promise<boolean>,remove:(p:Access)=>Promise<boolean>}
  runtime:{onStartup?:Startup,onInstalled?:Startup,id:string,getURL:(page:string)=>string,onMessage:{addListener:(fn:Listener)=>void}}
  action?:{setIcon:(options:{path:Record<number,string>})=>Promise<void>}
}
interface Services {
  clearIcons():Promise<void>
  favicon(account:Account,origin:string,cachedOnly?:boolean):Promise<string>
}

export function startWorker(ext:Extension,{clearIcons,favicon}:Services){
  const {local,session} = ext.storage
  const access = (base:string) => ({origins:[originPattern(base)]})
  async function permit(base:string) {
    check(await ext.permissions.contains(access(base)), 'Site access missing. Reconnect in Settings.')
  }

  // Serialize connection changes and credential snapshots across open views.
  // Normal API calls run outside this queue so they cannot hold up disconnect.
  let queue = Promise.resolve()
  function ordered<T>(fn:()=>Promise<T>) {
    const task = queue.then(fn)
    queue = task.then(()=>{},()=>{})
    return task
  }

  async function summary():Promise<Status> {
    const saved = await vault('read')
    const account = saved || (await session.get('account')).account
    return {supportsOffline:true,device:!!account?.device,base:account?.base ?? (await local.get('base')).base,key:account?.key,remember:!!saved}
  }

  async function resetAppearance() {
    await clearIcons().catch(()=>{})
    await session.remove('brandKey')
    if (ext.action?.setIcon)
      await ext.action.setIcon({path:{16:'icons/16.png',32:'icons/32.png',48:'icons/48.png'}}).catch(()=>{})
  }
  async function clearLibrary(){
    for(const store of [session,local]){
      await store.remove('shelfProfile')
      await store.remove('syncState')
      await store.remove('offlineCopy')
      await store.remove('pendingTabs')
    }
  }
  async function forget() {
    await clearLibrary()
    await session.remove('account')
    await vault('clear')
    await resetAppearance()
  }

  async function configure(m:Settings) {
    const current=await summary()
    const old=current.base
    if('previous' in m)check(m.previous===(current.key??null),'Connection changed. Reload Settings before continuing.')
    const saved=current.device && current.remember ? await vault('read') : undefined
    const previous=current.device && !current.remember ? (await session.get('account')).account : undefined
    async function retire(replacement?:Account){
      if(!current.device)return true
      try{
        if(!old)return false
        await permit(old)
        const account=saved ? await unlock(saved) : previous
        if(!account?.device || account.key!==current.key)return false
        if(old===replacement?.base && account.token===replacement.token)return true
        return await revokeSession(account)
      }catch{return false}
    }
    if (m.op === 'clear') {
      const revoked=await retire()
      await forget()
      await local.remove('base')
      if (old) await Promise.resolve(ext.permissions.remove(access(old))).catch(()=>{})
      return revoked ? true : {revocationFailed:true}
    }
    check(m.op === 'connect', 'Invalid settings operation.')
    const base = baseURL(m.base)
    await permit(base)
    if(current.key){
      const store=current.remember?local:session
      const {offlineCopy}=await store.get('offlineCopy')
      check(!offlineCopy?.pending?.length && !(await store.get('pendingTabs')).pendingTabs?.length,
        'Sync pending bookmarks before changing the connection. Disconnect only if you want to discard them.')
    }
    const device=m.method==='password'
    const token=m.method==='password' ? await signIn(base,m) : m.token
    const next:Account={base,key:crypto.randomUUID(),token,...(device?{device:true}:{})}
    try{
      // Validate the new connection before touching the current one.
      await client(next).collections()
      const record=m.remember===true ? await seal(next) : null
      // Never attach the previous account's offline data to a new credential.
      await clearLibrary()
      if(record){
        await vault('replace',record)
        await session.remove('account')
      }else{
        await session.set({account:next})
        await vault('clear')
      }
    }catch(error){
      if(device && !await revokeSession(next))
        throw new Problem('Connection failed. Check Linkwarden for an unused Shelf session and revoke it.')
      throw error
    }
    const revoked=await retire(next)
    await resetAppearance()
    await local.set({base})
    library.dirty()
    if (old && originPattern(old) !== originPattern(base)) await Promise.resolve(ext.permissions.remove(access(old))).catch(()=>{})
    return revoked ? true : {revocationFailed:true}
  }

  async function connection(key:string):Promise<Account>{
    return ordered(async()=>{
      const saved=await vault('read')
      const current=saved || (await session.get('account')).account
      check(current && current.key===key,'Session changed or expired. Reconnect or reload.')
      await permit(current.base)
      if(saved)return unlock(saved)
      check('token' in current)
      return current
    })
  }
  const library=synchronizer({ext,ordered,summary,accountAPI:async key=>client(await connection(key))})

  async function profile(account:Account,cachedOnly=false){
    const store=(await ordered(summary)).remember?local:session
    const {shelfProfile}=await store.get('shelfProfile')
    const cached=shelfProfile?.key===account.key?shelfProfile:null
    if(cachedOnly || cached && Date.now()-cached.time<900000)return cached?.value??null
    const value=await loadProfile(account).catch(()=>null)
    if(!value)return cached?.value??null
    await ordered(async()=>{
      check((await summary()).key===account.key,'Session changed.')
      await store.set({shelfProfile:{key:account.key,time:Date.now(),value}}).catch(()=>{})
    })
    return value
  }

  async function handle(message:unknown,sender:Sender) {
    const page = ['popup','board','options'].find(p => sender.url === ext.runtime.getURL(p+'.html'))
    check(sender.id === ext.runtime.id && page && !sender.tab?.incognito, 'Untrusted request.')
    check(validMessage(message),'Unknown request or invalid parameters.')
    const m=message
    if (m.op === 'status') return ordered(summary)
    if(m.op==='clear' || m.op==='connect'){
      check(page==='options','Untrusted request.')
      return ordered(()=>configure(m))
    }
    check(page!=='options','Invalid settings operation.')
    const account=await connection(m.key)
    if(m.op==='profile')return profile(account,m.cachedOnly)
    if(m.op==='snapshot'){
      const copy=await library.snapshot(m.key)
      if(copy && m.initial){
        const {remember,key}=await ordered(summary)
        check(key===m.key,'Session changed. Reload Shelf.')
        const {syncState}=await (remember?local:session).get('syncState')
        if(syncState && syncState.key===key && syncState.offline)copy.unreachable=true
      }
      return copy
    }
    if(m.op==='wake'){library.schedule(!!m.force);return true}
    if(m.op==='stage'){
      return library.change(m.key,m.action,m.data)
    }
    const api=client(account)
    try {
      switch (m.op) {
        case 'tags': return await api.tags(m.cursor)
        case 'collections': return await api.collections()
        case 'list': return await api.list(m)
        case 'favicon': return await favicon(account,m.origin,m.cachedOnly)
        case 'detail': return await api.detail(m.id)
        default:{
          let result
          switch(m.op){
            case 'create':result=await api.create(m.name);break
            case 'add':result=await api.add(m);break
            case 'editCollection':result=await api.editCollection(m);break
            case 'update':result=await api.update(m);break
            case 'reorder':result=await api.reorder(m);break
          }
          await library.confirmed(m.key,m,result)
          return result
        }
      }
    } catch(e) {
      // An old in-flight 401 must not erase a newer token.
      if (e instanceof Problem && e.status === 401) await ordered(async()=>{
        if ((await summary()).key === account.key) await forget()
      })
      throw e
    }
  }

  ext.runtime.onMessage.addListener((message,sender,reply)=>{
    handle(message,sender).then(value=>reply({value}),(error:unknown)=>{
      const e=error instanceof Problem?error:new Problem('Extension error. Reload and check site permissions.')
      reply({verification:!!e.verification,network:!!e.network || (e.status??0)>=500,error:e.message})
    })
    return true
  })
}

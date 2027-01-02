import type {Area,Extension} from './worker.js'
import type {Status,Write} from './messaging.js'
import type {Snapshot} from './journal.js'
import type {Changes} from './contracts.js'
import type {client} from './api.js'

interface Context {
  ext:Extension
  ordered:<T>(fn:()=>Promise<T>)=>Promise<T>
  summary:()=>Promise<Status>
  accountAPI:(key:string)=>Promise<ReturnType<typeof client>>
}
import {download} from './offline.js'
import {stage,acknowledge,replay,dependencies} from './journal.js'
import {check,Problem,fields} from './core.js'

// All storage commits run through the worker's connection queue. Network
// requests stay outside it, so a disconnected account cannot commit late.
export function synchronizer({ext,ordered,summary,accountAPI}:Context){
  let running:{again?:boolean}|null=null,revision=0,timer:number|undefined
  const alarm='shelf-library'
  function access<T>(key:string,fn:(store:Area)=>Promise<T>){
    return ordered(async()=>{
      const state=await summary()
      check(state.key && key===state.key,'Session changed. Reload Shelf.')
      const store=state.remember?ext.storage.local:ext.storage.session
      return fn(store)
    })
  }
  async function put(store:Area,copy:Snapshot,extra:Parameters<Area["set"]>[0]={}){
    try{await store.set({offlineCopy:copy,...extra})}
    catch{throw new Problem('Storage full. Offline changes could not be saved.')}
  }
  async function read(store:Area){
    const copy=(await store.get('offlineCopy')).offlineCopy
    if(!copy)return null
    // Migrate pending saves from 1.7. A public target needs fresh approval.
    const old=(await store.get('pendingTabs')).pendingTabs
    if(old?.length){
      for(const item of old){
        const dest=copy.folders.find(f=>f.id===item.id)
        if(!dest || dest.isPublic) (copy.pending??=[]).push({...item,op:'add'})
        else stage(copy,'add',item)
      }
      await put(store,copy)
      await store.remove('pendingTabs')
    }
    return copy
  }
  const snapshot=(key:string)=>access(key,read)
  function notify(key:string,info:{offline:boolean,error:string}){
    return access(key,store=>store.set({syncState:{...info,key}}))
  }
  function change<K extends keyof Changes>(key:string,op:K,data:Changes[K]){
    return access(key,async store=>{
      const copy=await read(store)
      check(copy,'The first library download has not completed. Connect to Linkwarden once.')
      const result=stage(copy,op,data)
      copy.key=key
      await put(store,copy)
      revision++
      schedule(true)
      return {result,copy}
    })
  }
  // Mirror confirmed writes immediately so closing a tab or going offline
  // during the following refresh doesn't revert the visible local library.
  async function confirmed(key:string,message:Write,result:number|{id:number}){
    revision++
    try{
      await access(key,async store=>{
        const copy=await read(store)
        if(!copy || copy.pending?.length)return
        const {op,key:ignored,...data}=message
        stage(copy,op,data)
        if(!copy.pending?.length)return
        const first=copy.pending[0]
        const temp='temp' in first?first.temp:undefined
        acknowledge(copy,typeof result==='number'?result:result.id)
        if(temp && copy.ids)delete copy.ids[temp]
        copy.key=key
        await put(store,copy)
      })
    }catch{ /* The server accepted the change. Reconcile on full refresh. */ }
    finally{schedule(true)}
  }
  async function sync(key:string,force:boolean){
    const api=await accountAPI(key)
    const start=revision
    let copy=await snapshot(key)
    const pending=copy?.pending?.length
    if(!force && !pending && copy && Date.now()-copy.time<600000){
      const info=await access(key,async store=>(await store.get('syncState')).syncState)
      if(!info?.offline && !info?.error && !copy.pending)return
    }
    if(pending){
      // Serialize with the popup and all open boards during replay.
      const ok=await navigator.locks.request('shelf-save',{ifAvailable:true},async lock=>{
        if(!lock)return false
        copy=await snapshot(key)
        const blocked=new Set<string>()
        let conflict
        for(let i=0;copy?.pending && i<copy.pending.length;){
          const change=copy.pending[i]
          const refs=dependencies(change)
          if(refs.some(r=>blocked.has(r))){
            refs.forEach(r=>blocked.add(r))
            i++
            continue
          }
          let id
          try{id=await replay(api,change)}
          catch(e){
            if(!(e instanceof Problem) || e.network || (e.status??0)>=500 || [401,429].includes(e.status??0))throw e
            conflict??=e
            refs.forEach(r=>blocked.add(r))
            i++
            continue
          }
          await access(key,async store=>{
            copy=await read(store)
            check(copy)
            acknowledge(copy,typeof id==='number'?id:id.id,i)
            await put(store,copy)
          })
        }
        if(conflict)throw conflict
        return true
      })
      if(!ok){schedule(true);return}
    }
    function readPage(op:'collections'):ReturnType<typeof api.collections>
    function readPage(op:'list',m:Parameters<typeof api.list>[0]):ReturnType<typeof api.list>
    function readPage(op:'collections'|'list',m={}){
      return op==='collections'?api.collections():api.list(m)
    }
    const fresh=await download(readPage,()=>{})
    await access(key,async store=>{
      if(start!==revision){schedule(true);return}
      fresh.key=key
      if(copy?.ids){fresh.ids=copy.ids;fresh.sequence=copy.sequence}
      await put(store,fresh,{syncState:{key,time:fresh.time}})
    })
  }
  async function start(force=false){
    const {key}=await ordered(summary)
    if(!key)return
    if(running){if(force)running.again=true;return}
    const task:{again?:boolean}=running={}
    try{await sync(key,force)}
    catch(e){
      const offline=fields(e).network===true || Number(fields(e).status)>=500
      await notify(key,{offline,error:offline?'':e instanceof Problem?e.message:'Unable to refresh local library.'}).catch(()=>{})
    }finally{
      running=null
      if(task.again)schedule(true)
    }
  }
  function schedule(force=false){
    if(!ext.alarms)return
    if(timer && !force)return
    clearTimeout(timer)
    timer=setTimeout(()=>{timer=undefined;void start(force).catch(()=>{})},force?700:50)
  }
  function dirty(){revision++;schedule(true)}
  const alarms=ext.alarms
  if(alarms){
    alarms.onAlarm.addListener(a=>{
      if(a.name===alarm)void start().catch(()=>{})
    })
    const init=async()=>{
      if(!await alarms.get(alarm))await alarms.create(alarm,{periodInMinutes:1})
      schedule()
    }
    ext.runtime.onStartup?.addListener(()=>schedule(true))
    ext.runtime.onInstalled?.addListener(()=>schedule(true))
    globalThis.addEventListener?.('online',()=>schedule(true))
    void init().catch(()=>{})
  }
  return {snapshot,change,confirmed,schedule,dirty,start}
}

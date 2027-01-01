import {download} from './offline.js'
import {stage,acknowledge,replay,dependencies} from './journal.js'
import {check,Problem} from './core.js'

// All storage commits run through the worker's connection queue. Network
// requests stay outside it, so a disconnected account cannot commit late.
export function synchronizer({ext,ordered,summary,accountAPI}){
  let running,revision=0,timer
  const alarm='shelf-library'
  function access(key,fn){
    return ordered(async()=>{
      const state=await summary()
      check(state.key && key===state.key,'Session changed. Reload Shelf.')
      const store=state.remember?ext.storage.local:ext.storage.session
      return fn(store)
    })
  }
  async function put(store,copy,extra={}){
    try{await store.set({offlineCopy:copy,...extra})}
    catch{throw new Problem('Storage full. Offline changes could not be saved.')}
  }
  async function read(store){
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
  const snapshot=key=>access(key,read)
  function notify(key,info){
    return access(key,store=>store.set({syncState:{...info,key}}))
  }
  function change(key,op,data){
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
  async function confirmed(key,message,result){
    revision++
    try{
      await access(key,async store=>{
        const copy=await read(store)
        if(!copy || copy.pending?.length)return
        const {op,key:ignored,...data}=message
        stage(copy,op,data)
        if(!copy.pending.length)return
        const temp=copy.pending[0].temp
        acknowledge(copy,op==='create'?result.id:result)
        if(temp)delete copy.ids[temp]
        copy.key=key
        await put(store,copy)
      })
    }catch{ /* The server accepted the change. Reconcile on full refresh. */ }
    finally{schedule(true)}
  }
  async function sync(key,force){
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
        const blocked=new Set()
        let conflict
        for(let i=0;i<copy.pending.length;){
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
            if(!(e instanceof Problem) || e.network || e.status>=500 || [401,429].includes(e.status))throw e
            conflict??=e
            refs.forEach(r=>blocked.add(r))
            i++
            continue
          }
          await access(key,async store=>{
            copy=await read(store)
            acknowledge(copy,id,i)
            await put(store,copy)
          })
        }
        if(conflict)throw conflict
        return true
      })
      if(!ok){schedule(true);return}
    }
    const fresh=await download((op,m)=>api[op](m),()=>{})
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
    const task=running={}
    try{await sync(key,force)}
    catch(e){
      const offline=e.network || e.status>=500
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
    timer=setTimeout(()=>{timer=null;void start(force).catch(()=>{})},force?700:50)
  }
  function dirty(){revision++;schedule(true)}
  if(ext.alarms){
    ext.alarms.onAlarm.addListener(a=>{
      if(a.name===alarm)void start().catch(()=>{})
    })
    const init=async()=>{
      if(!await ext.alarms.get(alarm))await ext.alarms.create(alarm,{periodInMinutes:1})
      schedule()
    }
    ext.runtime.onStartup?.addListener(()=>schedule(true))
    ext.runtime.onInstalled?.addListener(()=>schedule(true))
    globalThis.addEventListener?.('online',()=>schedule(true))
    void init().catch(()=>{})
  }
  return {snapshot,change,confirmed,schedule,dirty,start}
}

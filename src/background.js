import {synchronizer} from './sync.js'
import {writes} from './journal.js'
import {favicon,clearIcons} from './favicons.js'
import {client} from './api.js'
import {baseURL, originPattern, check, Problem} from './core.js'
import {vault,seal,unlock} from './vault.js'

const ext = globalThis.browser ?? chrome
const {local,session} = ext.storage
const access = base => ({origins:[originPattern(base)]})
async function permit(base) {
  check(await ext.permissions.contains(access(base)), 'Site access missing. Reconnect in Settings.')
}

// Serialize connection changes and credential snapshots across open views.
// Normal API calls run outside this queue so they cannot hold up disconnect.
let queue = Promise.resolve()
function ordered(fn) {
  const task = queue.then(fn)
  queue = task.catch(()=>{})
  return task
}

async function summary() {
  const saved = await vault('read')
  const account = saved || (await session.get('account')).account
  return {supportsOffline:true,base:account?.base ?? (await local.get('base')).base,key:account?.key,remember:!!saved}
}

async function resetAppearance() {
  await clearIcons().catch(()=>{})
  await session.remove('brandKey')
  if (ext.action?.setIcon)
    await ext.action.setIcon({path:{16:'icons/16.png',32:'icons/32.png',48:'icons/48.png'}}).catch(()=>{})
}
async function clearLibrary(){
  for(const store of [session,local]){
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

async function configure(m) {
  const old = (await summary()).base
  if (m.op === 'clear') {
    await forget()
    await local.remove('base')
    if (old) await ext.permissions.remove(access(old))
    return true
  }
  check(m.op === 'connect', 'Invalid settings operation.')
  const base = baseURL(m.base)
  await permit(base)
  const next = {base, token:m.token, key:crypto.randomUUID()}
  // Validate before replacing a working connection.
  await client(next).collections()
  const record=m.remember===true ? await seal(next) : null
  await clearLibrary()
  if (m.remember === true) {
    await session.remove('account')
    await vault('replace',record)
  } else {
    await vault('clear')
    await session.set({account:next})
  }
  await resetAppearance()
  await local.set({base})
  library.dirty()
  if (old && originPattern(old) !== originPattern(base)) await ext.permissions.remove(access(old))
  return true
}

async function connection(key){
  return ordered(async()=>{
    const saved=await vault('read')
    const current=saved || (await session.get('account')).account
    check(current && current.key===key,'Session changed or expired. Reconnect or reload.')
    await permit(current.base)
    return saved ? unlock(saved) : current
  })
}
const library=synchronizer({ext,ordered,summary,accountAPI:async key=>client(await connection(key))})

async function handle(m,sender) {
  const page = ['popup','board','options'].find(p => sender.url === ext.runtime.getURL(p+'.html'))
  check(sender.id === ext.runtime.id && page && !sender.tab?.incognito, 'Untrusted request.')
  if (m.op === 'status') return ordered(summary)
  if (page === 'options') return ordered(()=>configure(m))
  const account=await connection(m.key)
  if(m.op==='snapshot'){
    const copy=await library.snapshot(m.key)
    if(copy && m.initial){
      const {remember,key}=await ordered(summary)
      check(key===m.key,'Session changed. Reload Shelf.')
      const {syncState}=await (remember?local:session).get('syncState')
      if(syncState?.key===key && syncState.offline)copy.unreachable=true
    }
    return copy
  }
  if(m.op==='wake'){library.schedule(!!m.force);return true}
  if(m.op==='stage'){
    check(writes.has(m.action),'Unknown change.')
    return library.change(m.key,m.action,m.data)
  }
  const api=client(account)
  try {
    if(writes.has(m.op)){
      const result=await api[m.op](m.op==='create'?m.name:m)
      await library.confirmed(m.key,m,result)
      return result
    }
    switch (m.op) {
      case 'tags': return await api.tags(m.cursor)
      case 'collections': return await api.collections()
      case 'list': return await api.list(m)
      case 'favicon': return await favicon(account,m.origin,m.cachedOnly)
      case 'detail': return await api.detail(m.id)
      default: throw new Problem('Unknown request.')
    }
  } catch(e) {
    // An old in-flight 401 must not erase a newer token.
    if (e.status === 401) await ordered(async()=>{
      if ((await summary()).key === account.key) await forget()
    })
    throw e
  }
}

ext.runtime.onMessage.addListener((message,sender,reply)=>{
  handle(message,sender).then(value=>reply({value}),e=>
    reply({network:!!e.network || e.status>=500,error:e instanceof Problem ? e.message : 'Extension error. Reload and check site permissions.'}))
  return true
})

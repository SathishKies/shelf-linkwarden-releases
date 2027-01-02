import {Problem, check} from './core.js'

export interface Account {base:string,key:string,token:string,device?:boolean}
type Header=Omit<Account,'token'> & {iv:Uint8Array<ArrayBuffer>}
type Stored=Header & {secret:CryptoKey,ciphertext:ArrayBuffer}

const encode = (value:string) => new TextEncoder().encode(value)
function params({base, key, iv, device}:Header) {
  // Bind each encrypted token to its exact server, path and account generation.
  return {name:'AES-GCM',iv,additionalData:encode(JSON.stringify([device?'shelf-device-v1':'shelf-v1',base,key]))}
}

export async function seal({token,base,key,device}:Account):Promise<Stored> {
  const secret = await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt'])
  const record = {base,key,secret,...(device?{device:true}:{}),iv:crypto.getRandomValues(new Uint8Array(12))}
  const ciphertext = await crypto.subtle.encrypt(params(record),secret,encode(token))
  return {...record,ciphertext}
}

export async function unlock(record:Stored):Promise<Account> {
  try {
    const bytes = await crypto.subtle.decrypt(params(record),record.secret,record.ciphertext)
    return {base:record.base,key:record.key,...(record.device?{device:true}:{}),token:new TextDecoder().decode(bytes)}
  } catch {
    throw new Problem('Cannot unlock the saved connection. Reconnect or disconnect in Settings.')
  }
}

// IndexedDB can structured-clone a non-exportable CryptoKey. Commit the key
// and ciphertext atomically. Never serialize a raw key to extension storage.
export function vault(action:'read'):Promise<Stored|undefined>
export function vault(action:'replace',record:Stored):Promise<void>
export function vault(action:'clear'):Promise<void>
export async function vault(action:'read'|'replace'|'clear', record?:Stored):Promise<Stored|void> {
  check(['read','replace','clear'].includes(action))
  try {
    return await new Promise<Stored|void>((resolve,reject) => {
      const request = indexedDB.open('shelf-credentials',1)
      request.onupgradeneeded = () => request.result.createObjectStore('accounts')
      request.onerror = () => reject(request.error)
      request.onsuccess = () => {
        const db = request.result
        try {
          const tx = db.transaction('accounts',action === 'read' ? 'readonly' : 'readwrite')
          const store = tx.objectStore('accounts')
          const op = action === 'read' ? store.get('active') :
            action === 'clear' ? store.clear() : store.put(record,'active')
          tx.oncomplete = () => resolve(action==='read'?op.result:undefined)
          tx.onabort = () => reject(tx.error)
        } catch (e) { reject(e) }
        finally { db.close() }
      }
    })
  } catch {
    throw new Problem('Browser credential storage unavailable. Check profile storage and try again.')
  }
}

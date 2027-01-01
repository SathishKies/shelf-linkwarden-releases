import {Problem, check} from './core.js'

const encode = value => new TextEncoder().encode(value)
function params({base, key, iv}) {
  // Bind each encrypted token to its exact server, path and account generation.
  return {name:'AES-GCM',iv,additionalData:encode(JSON.stringify(['shelf-v1',base,key]))}
}

export async function seal({token,base,key}) {
  const secret = await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt'])
  const record = {base,key,secret,iv:crypto.getRandomValues(new Uint8Array(12))}
  record.ciphertext = await crypto.subtle.encrypt(params(record),secret,encode(token))
  return record
}

export async function unlock(record) {
  try {
    const bytes = await crypto.subtle.decrypt(params(record),record.secret,record.ciphertext)
    return {base:record.base,key:record.key,token:new TextDecoder().decode(bytes)}
  } catch {
    throw new Problem('Cannot unlock the saved connection. Reconnect or disconnect in Settings.')
  }
}

// IndexedDB can structured-clone a non-exportable CryptoKey. Commit the key
// and ciphertext atomically. Never serialize a raw key to extension storage.
export async function vault(action, record) {
  check(['read','replace','clear'].includes(action))
  try {
    return await new Promise((resolve,reject) => {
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
          tx.oncomplete = () => resolve(op.result)
          tx.onabort = () => reject(tx.error)
        } catch (e) { reject(e) }
        finally { db.close() }
      }
    })
  } catch {
    throw new Problem('Browser credential storage unavailable. Check profile storage and try again.')
  }
}

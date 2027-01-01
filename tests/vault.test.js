import test from 'node:test'
import assert from 'node:assert/strict'
import {seal,unlock,vault} from '../src/vault.js'
const account = {base:'https://example.org/a',key:'generation1',token:'example-secret'}
test('structured clone round trip with a non-exportable AES key',async()=>{
  const stored = structuredClone(await seal(account))
  assert.equal(stored.secret.extractable,false)
  assert.equal(stored.secret.algorithm.length,256)
  await assert.rejects(crypto.subtle.exportKey('raw',stored.secret))
  assert.equal(stored.token,undefined)
  assert.deepEqual(await unlock(stored),account)
})
test('repeated saves generate independent keys and IVs',async()=>{
  const a=await seal(account),b=await seal(account)
  assert.notDeepEqual(a.iv,b.iv)
  assert.notDeepEqual(a.ciphertext,b.ciphertext)
  await assert.rejects(unlock({...a,secret:b.secret}),/unlock/)
})
test('tampering with server, path, generation or ciphertext fails closed',async()=>{
  const record=await seal(account)
  for (const base of ['https://different.org/a','https://example.org/b'])
    await assert.rejects(unlock({...record,base}),/unlock/)
  await assert.rejects(unlock({...record,key:'other'}),/unlock/)
  new Uint8Array(record.ciphertext)[0]^=1
  await assert.rejects(unlock(record),/unlock/)
})
test('unavailable IndexedDB never triggers a plaintext fallback',async()=>{
  globalThis.indexedDB={open(){throw Error('denied')}}
  await assert.rejects(vault('replace',await seal(account)),/storage unavailable/)
})

import test from 'node:test'
import assert from 'node:assert/strict'
import {messenger,validMessage} from '../src/lib/messaging.js'
import {unlock} from '../src/lib/vault.js'

test('2.0 saved API keys and password sessions still unlock with their original identity',async()=>{
  for(const device of [false,true]){
    const base='https://example.test/path',key='existing-connection'
    const encode=s=>new TextEncoder().encode(s)
    const secret=await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt'])
    const iv=crypto.getRandomValues(new Uint8Array(12))
    const additionalData=encode(JSON.stringify([device?'shelf-device-v1':'shelf-v1',base,key]))
    const ciphertext=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData},secret,encode('fixture'))
    const identity={base,key,...(device?{device:true}:{})}
    assert.deepEqual(await unlock(structuredClone({...identity,secret,iv,ciphertext})),{...identity,token:'fixture'})
  }
})

test('every supported write can cross the bridge online and offline',()=>{
  const key='connection',id=Number.MAX_SAFE_INTEGER-1
  for(const [action,data] of Object.entries({
    create:{name:'Reading'},editCollection:{id,expected:{id,name:'Reading'},patch:{icon:'Book'}},
    add:{id,item:{url:'https://example.test/',name:'Example'},tags:[{name:'news'}]},
    update:{id:2,target:id},reorder:{id:2,collectionId:id,beforeId:null}
  })){
    assert.ok(validMessage({op:action,key,...data}))
    assert.ok(validMessage({op:'stage',key,action,data}))
  }
  assert.equal(validMessage({op:'stage',action:'update',key,data:{id:2,target:id,publicApproved:'false'}}),false)
})

test('messaging preserves verification and offline error handling and rejects missing replies',async()=>{
  for(const flag of ['verification','network']){
    const call=messenger({sendMessage:async()=>({error:'fixture',[flag]:true})})
    await assert.rejects(call('status'),{message:'fixture',[flag]:true})
  }
  await assert.rejects(messenger({sendMessage:async()=>undefined})('status'),/Background unavailable/)
})

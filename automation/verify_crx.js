// Independently verify this project's single RSA proof with Node's crypto library.
import {createHash,createPublicKey,verify} from 'node:crypto'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
const file=readFileSync(process.argv[2])
assert.equal(file.toString('ascii',0,4),'Cr24')
assert.equal(file.readUInt32LE(4),3)
const offset=12+file.readUInt32LE(8)
function fields(bytes){
  const result=new Map()
  let pos=0
  const read=()=>{
    let n=0
    for(let shift=0;shift<32;shift+=7){
      assert.ok(pos<bytes.length)
      const byte=bytes[pos++]
      n+=(byte&127)*2**shift
      if(byte<128)return n
    }
    throw Error('Invalid varint')
  }
  while(pos<bytes.length){
    const type=read()
    assert.equal(type%8,2)
    const size=read()
    assert.ok(pos+size<=bytes.length)
    result.set(type>>>3,bytes.subarray(pos,pos+size))
    pos+=size
  }
  return result
}
const header=fields(file.subarray(12,offset))
const proof=fields(header.get(2)),signed=header.get(10000)
const id=fields(signed).get(1)
assert.deepEqual(id,createHash('sha256').update(proof.get(1)).digest().subarray(0,16))
const key=createPublicKey({key:proof.get(1),format:'der',type:'spki'})
const length=Buffer.alloc(4)
length.writeUInt32LE(signed.length)
const message=Buffer.concat([Buffer.from('CRX3 SignedData\0'),length,signed,file.subarray(offset)])
assert.equal(file.readUInt32LE(offset),0x04034b50)
assert.ok(verify('RSA-SHA256',message,key,proof.get(2)))
console.log('Verified developer signature and extension ID',id.toString('hex').replace(/./g,c=>String.fromCharCode(97+parseInt(c,16))))

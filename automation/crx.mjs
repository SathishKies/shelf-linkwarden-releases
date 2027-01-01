import {createHash,createPrivateKey,createPublicKey,sign,verify} from 'node:crypto'
import assert from 'node:assert/strict'

export const shelfKeyHash='1daa06424a06f305e93f5e7a9bedd5c3ccdaf69b698d3b8fb76e0a697f598d58'

function le32(n){
  const b=Buffer.alloc(4)
  b.writeUInt32LE(n)
  return b
}
function varint(n){
  const bytes=[]
  while(n>=128){bytes.push((n&127)|128);n>>>=7}
  return Buffer.from([...bytes,n])
}
const field=(n,data)=>Buffer.concat([varint(n*8+2),varint(data.length),data])

// Chromium components/crx_file/crx3.proto. One developer proof over the exact published ZIP.
export function packCrx(zip,encodedKey,expectedHash=shelfKeyHash){
  assert(encodedKey,'Missing CRX_PRIVATE_KEY')
  const key=createPrivateKey({key:Buffer.from(encodedKey,'base64'),format:'der',type:'pkcs8'})
  assert(key.asymmetricKeyType==='rsa'&&key.asymmetricKeyDetails.modulusLength>=2048)
  const pub=createPublicKey(key)
  const der=pub.export({type:'spki',format:'der'})
  const hash=createHash('sha256').update(der).digest()
  assert.equal(hash.toString('hex'),expectedHash,'Unexpected CRX signing identity')
  const signed=field(1,hash.subarray(0,16))
  const message=Buffer.concat([Buffer.from('CRX3 SignedData\0'),le32(signed.length),signed,zip])
  const signature=sign('RSA-SHA256',message,key)
  assert(verify('RSA-SHA256',message,pub,signature))
  const proof=Buffer.concat([field(1,der),field(2,signature)])
  const header=Buffer.concat([field(2,proof),field(10000,signed)])
  return Buffer.concat([Buffer.from('Cr24'),le32(3),le32(header.length),header,zip])
}

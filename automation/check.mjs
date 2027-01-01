import {test} from 'node:test'
import {generateKeyPairSync,createHash} from 'node:crypto'
import {packCrx} from './crx.mjs'
import assert from 'node:assert/strict'
import {existsSync,readFileSync,mkdtempSync,writeFileSync,rmSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {unzipSync,zipSync} from 'fflate'
import {compareXpi,endpoints,newer,updateJson,id,digest,chromiumId,chromiumFeed} from './feed.mjs'

test('Helium feed keeps the signed ID and stable URL while advancing the CRX',()=>{
  const repo='SathishKies/shelf-linkwarden-releases'
  const a=chromiumFeed('1.11.2',repo),b=chromiumFeed('1.11.3',repo)
  assert.equal(chromiumId,'bnkkagecekagpdafojdpfohkjlonnfmd')
  assert.equal(a.url,'https://github.com/'+repo+'/releases/latest/download/updates.xml')
  assert.equal(b.url,a.url)
  assert.equal(a.codebase,'https://github.com/'+repo+'/releases/download/v1.11.2/Shelf-Linkwarden-1.11.2-Chrome.crx')
  assert(a.xml.includes('appid="'+chromiumId+'"'))
  assert(a.xml.includes('codebase="'+a.codebase+'" version="1.11.2"'))
  assert(!b.xml.includes(a.codebase))
  assert.throws(()=>chromiumFeed('1.11.2',repo+'"'))
})

test('CRX3 preserves ZIP bytes, pins the identity and rejects tampering',t=>{
  const {privateKey,publicKey}=generateKeyPairSync('rsa',{modulusLength:2048})
  const hash=createHash('sha256').update(publicKey.export({type:'spki',format:'der'})).digest('hex')
  const key=privateKey.export({type:'pkcs8',format:'der'}).toString('base64')
  const zip=zipSync({'manifest.json':Buffer.from('{}')})
  assert.throws(()=>packCrx(zip,key),/Unexpected CRX signing identity/)
  const crx=packCrx(zip,key,hash)
  assert.deepEqual(crx.subarray(12+crx.readUInt32LE(8)),Buffer.from(zip))
  const dir=mkdtempSync(join(tmpdir(),'shelf-crx-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const path=join(dir,'sample.crx')
  const verify=()=>execFileSync(process.execPath,[join(import.meta.dirname,'verify_crx.js'),path],{stdio:'pipe'})
  writeFileSync(path,crx)
  verify()
  crx[crx.length-1]^=1
  writeFileSync(path,crx)
  assert.throws(verify)
})

test('stable GitHub feed with immutable version paths',()=>{
  const a=endpoints('1.11.0','github:owner/shelf')
  const b=endpoints('1.12.0','github:owner/shelf')
  assert.equal(a.feed,b.feed)
  assert.equal(a.feed,'https://github.com/owner/shelf/releases/latest/download/updates.json')
  assert(a.link.includes('/download/v1.11.0/'))
  assert.notEqual(a.link,b.link)
  assert(newer('1.11.0','1.9.9'))
  assert(!newer('1.11.0','1.11.0'))
  assert(!newer('1.10.1','1.11.0'))
})
test('rejects old versions, credentials and non-HTTPS feeds',()=>{
  for(const bad of ['http://server','https://user:pw@host','https://test/?token=test','github:../other'])assert.throws(()=>endpoints('1.10.1',bad))
  for(const v of ['1.10.0','1.10.01','1.10.1-beta'])assert.throws(()=>endpoints(v,'https://host'))
})
test('static update feed uses SHA-256 over the final file and correct compatibility',()=>{
  const urls=endpoints('1.11.0','https://example.invalid/shelf')
  const gecko={id,strict_min_version:'140.0',update_url:urls.feed}
  const manifest={version:'1.11.0',browser_specific_settings:{gecko}}
  const data=Buffer.from('abc')
  const feed=JSON.parse(updateJson(manifest,urls,data))
  const [update]=feed.addons[id].updates
  assert.equal(update.update_link,'https://example.invalid/shelf/Shelf-Linkwarden-1.11.0-Firefox-signed.xpi')
  assert.equal(update.update_hash,'sha256:ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad')
  assert.equal(update.applications.gecko.strict_min_version,'140.0')
  gecko.update_url='https://wrong.invalid'
  assert.throws(()=>updateJson(manifest,urls,data))
})
test('production 1.11.0 passes signature verification, unsigned, extra and altered files fail',async t=>{
  const urls=endpoints('1.11.0','github:SathishKies/shelf-linkwarden-releases')
  const path=new URL('../release/'+urls.file,import.meta.url)
  const signed=existsSync(path)?readFileSync(path):Buffer.from(await (await fetch(urls.link,{signal:AbortSignal.timeout(60000)})).arrayBuffer())
  assert.equal(digest(signed),'sha256:35f64ea045d321f4aa810e2698a4d8ac6c6a297654a6d5e446151b968f8a5baa')
  const dir=mkdtempSync(join(tmpdir(),'shelf-check-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const sample=join(dir,urls.file)
  writeFileSync(sample,signed)
  execFileSync('pwsh',['-NoProfile','-File',join(import.meta.dirname,'verify.ps1'),sample])
  const files=unzipSync(signed)
  const expected=Object.fromEntries(Object.entries(files).filter(([k])=>!k.startsWith('META-INF/')).map(([k,v])=>[k,Buffer.from(v)]))
  const unsigned=zipSync(expected)
  compareXpi(signed,expected)
  assert.throws(()=>compareXpi(unsigned,expected))
  for(const key of ['app.js','unexpected.js','manifest.json'])assert.throws(()=>compareXpi(zipSync({...files,[key]:Buffer.from('{}')}),expected))
  assert.notEqual(digest(signed),digest(unsigned))
})

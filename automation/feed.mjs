import {createHash} from 'node:crypto'
import {unzipSync} from 'fflate'
import assert from 'node:assert/strict'
import {shelfKeyHash} from './crx.mjs'

export const chromiumId=shelfKeyHash.slice(0,32).replace(/./g,c=>String.fromCharCode(97+parseInt(c,16)))
export function chromiumFeed(version,repo){
  const {feed,link}=endpoints(version,'github:'+repo)
  const name='Shelf-Linkwarden-'+version+'-Chrome.crx'
  const url=new URL('updates.xml',feed).href
  const codebase=new URL(name,link).href
  const xml=`<?xml version="1.0" encoding="UTF-8"?>
<gupdate xmlns="http://www.google.com/update2/response" protocol="2.0">
  <app appid="${chromiumId}">
    <updatecheck codebase="${codebase}" version="${version}" />
  </app>
</gupdate>
`
  return {name,url,codebase,xml}
}

export const id='shelf-linkwarden@local.invalid'
export const digest=bytes=>'sha256:'+createHash('sha256').update(bytes).digest('hex')
export function versionParts(version){
  assert.match(version,/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/,'Use a numeric major.minor.patch version')
  const parts=version.split('.').map(Number)
  assert(parts.every(n=>n<=65535),'Version component exceeds 65535')
  return parts
}
export function newer(version,old){
  const prev=versionParts(old)
  return (versionParts(version).map((v,i)=>v-prev[i]).find(n=>n!==0)??0)>0
}
export function endpoints(version,host){
  assert(newer(version,'1.10.0'),'Choose a version above 1.10.0')
  const file='Shelf-Linkwarden-'+version+'-Firefox-signed.xpi'
  if(host.startsWith('github:')){
    const repo=host.slice(7)
    assert.match(repo,/^[\w-]+\/[\w-][\w.-]*$/)
    const base='https://github.com/'+repo+'/releases/'
    return {file,repo,feed:base+'latest/download/updates.json',link:base+'download/v'+version+'/'+file}
  }
  const url=new URL(host)
  assert(url.protocol==='https:' && !url.username && !url.password && !url.search && !url.hash && !/[?#]/.test(host),'Use a stable HTTPS directory without credentials, query or fragment')
  const base=url.href.replace(/\/?$/,'/')
  return {file,feed:base+'updates.json',link:base+file}
}
export function compareXpi(bytes,expected){
  const entries=new Set()
  const files=unzipSync(bytes,{filter:entry=>{
    assert(!entries.has(entry.name),'Duplicate XPI member')
    entries.add(entry.name)
    return true
  }})
  for(const name of ['mozilla.rsa','mozilla.sf','manifest.mf'])assert(files['META-INF/'+name]?.length,'Missing signing metadata')
  for(const [name,content] of Object.entries(expected)){
    assert(Object.hasOwn(files,name),'Missing '+name)
    if(name==='manifest.json')assert.deepEqual(JSON.parse(Buffer.from(files[name])),JSON.parse(content))
    else assert(Buffer.from(files[name]).equals(content),'Unexpected changes in '+name)
  }
  for(const name of Object.keys(files))assert(Object.hasOwn(expected,name)||/^META-INF\/(mozilla\.rsa|mozilla\.sf|manifest\.mf|cose\.manifest|cose\.sig)$/.test(name),'Unexpected XPI member '+name)
}
export function updateJson(manifest,urls,bytes){
  const gecko=manifest.browser_specific_settings.gecko
  assert.equal(gecko.id,id)
  assert.equal(gecko.update_url,urls.feed)
  const update={version:manifest.version,update_link:urls.link,update_hash:digest(bytes),applications:{gecko:{strict_min_version:gecko.strict_min_version}}}
  return JSON.stringify({addons:{[id]:{updates:[update]}}},null,2)+'\n'
}

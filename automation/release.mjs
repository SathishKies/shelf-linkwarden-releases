import {readFileSync,writeFileSync,cpSync,mkdirSync,readdirSync,mkdtempSync,renameSync,existsSync} from 'node:fs'
import {resolve,join,relative,sep} from 'node:path'
import {tmpdir} from 'node:os'
import {execFileSync} from 'node:child_process'
import assert from 'node:assert/strict'
import {zipSync} from 'fflate'
import {packCrx} from './crx.mjs'
import {compareXpi,updateJson,endpoints,newer,id,digest,chromiumFeed} from './feed.mjs'

const [action,version,host,extra]=process.argv.slice(2)
assert(['prepare','sign','publish','resume','verify'].includes(action)&&version&&host,
  'Usage: npm run firefox -- prepare|sign|publish|resume|verify VERSION github:OWNER/REPO|HTTPS_DIRECTORY [SIGNED_XPI]')
const urls=endpoints(version,host)
const helium=urls.repo ? chromiumFeed(version,urls.repo) : null
const root=resolve(import.meta.dirname,'..')
const work=mkdtempSync(join(tmpdir(),'shelf-firefox-'))
const output=join(root,'release',action==='prepare'?'preview':'firefox',version)
const tools=join(import.meta.dirname,'node_modules/web-ext/bin/web-ext.js')
const {WEB_EXT_API_KEY,WEB_EXT_API_SECRET,CRX_PRIVATE_KEY,GH_TOKEN,GITHUB_TOKEN,...env}=process.env
for(const key of Object.keys(env))if(key.startsWith('WEB_EXT_'))delete env[key]
function run(cmd,args,cwd=work,vars=env){
  execFileSync(cmd,args,{cwd,env:vars,stdio:'inherit'})
}
function files(dir){
  const result={}
  for(const item of readdirSync(dir,{recursive:true,withFileTypes:true})){
    const path=join(item.parentPath,item.name)
    if(item.isDirectory())continue
    assert(item.isFile() && !item.name.startsWith('.'),'Unexpected build input: '+path)
    result[relative(dir,path).split(sep).join('/')]=readFileSync(path)
  }
  return result
}
const publishing=['publish','resume'].includes(action)
const target=process.env.SHELF_STATIC_DIR
const ghEnv={...env,GH_TOKEN:GH_TOKEN||GITHUB_TOKEN}
const gh=(...args)=>run('gh',args,work,ghEnv)
if(publishing){
  if(urls.repo){
    const api=path=>JSON.parse(execFileSync('gh',['api','repos/'+urls.repo+path],{cwd:work,env:ghEnv,encoding:'utf8'}))
    const repo=api('')
    const sameRepo=env.GITHUB_ACTIONS==='true' && env.GITHUB_REPOSITORY===urls.repo
    // The Actions installation token uses the workflow's contents: write permission.
    // Repository user permissions can report push=false for this token.
    assert(repo.visibility==='public' && !repo.archived && repo.full_name===urls.repo,'Unexpected release repository')
    assert(sameRepo || repo.permissions?.push,'Use a downloads repository with write access')
    assert(!api('/releases?per_page=100').some(r=>r.tag_name==='v'+version),'Release or draft already exists. Inspect it before signing again.')
  }
  else assert(target && existsSync(target),'Set SHELF_STATIC_DIR to a mounted web directory')
  const response=await fetch(urls.feed,{cache:'no-store',signal:AbortSignal.timeout(30000)})
  if(response.status===404)assert(process.env.SHELF_FIRST_RELEASE==='1','Feed missing. Check the address. For the first publication only set SHELF_FIRST_RELEASE=1.')
  else{
    assert(response.ok,'Cannot read existing update feed')
    const updates=(await response.json()).addons[id].updates
    assert(updates.length && updates.every(item=>newer(version,item.version)),'Release must advance the existing feed')
  }
}
const downloaded=action==='resume'||action==='verify'
if(downloaded)assert(extra,'Supply the signed XPI downloaded after delayed approval')
else if(action!=='prepare')assert(WEB_EXT_API_KEY&&WEB_EXT_API_SECRET,'Set WEB_EXT_API_KEY and WEB_EXT_API_SECRET in the release environment')


for(const name of ['build.js','build-icons.js','package.json','package-lock.json','tsconfig.json','typed','src'])cpSync(join(root,name),join(work,name),{recursive:true,filter:path=>path!==join(root,'src','lib')})
writeFileSync(join(work,'firefox-release.json'),JSON.stringify({version,update_url:urls.feed,chromium_update_url:helium?.url},null,2))
writeFileSync(join(work,'BUILD.txt'),'Run node build.js with Node 26 in this directory. Compare dist/firefox with the submitted XPI. No dependencies required. The build uses node:module to strip erasable types from typed/*.ts, copies the browser source and generates manifest.json from firefox-release.json. To regenerate optional icon data run npm install --ignore-scripts --no-save @phosphor-icons/core@2.1.1 then node build-icons.js before building. See src/icons for credits.\n')
const source=zipSync(files(work))
run(process.execPath,['build.js'])
cpSync(join(root,'tests'),join(work,'tests'),{recursive:true})
run(process.execPath,['--test','tests/*.test.js'])
const dir=join(work,'dist/firefox')
const expected=files(dir)
const manifest=JSON.parse(expected['manifest.json'])
assert.equal(manifest.version,version)
assert.equal(manifest.browser_specific_settings.gecko.id,id)
assert.equal(manifest.browser_specific_settings.gecko.update_url,urls.feed)
run(process.execPath,[tools,'lint','--self-hosted','--source-dir',dir,'--warnings-as-errors'])
mkdirSync(output,{recursive:true})
const archive=join(output,'Shelf-'+version+'-source.zip')
writeFileSync(archive,source)
const chrome=files(join(work,'dist/chrome'))
const chromiumManifest=JSON.parse(chrome['manifest.json'])
assert.equal(chromiumManifest.version,version)
assert.equal(chromiumManifest.manifest_version,3)
assert.equal(chromiumManifest.update_url,helium?.url)
assert(!manifest.update_url)
const xmlPath=join(output,'updates.xml')
if(helium)writeFileSync(xmlPath,helium.xml)
assert(!chromiumManifest.browser_specific_settings && chrome[chromiumManifest.chrome_url_overrides.newtab])
const zipName='Shelf-Linkwarden-'+version+'-Chrome-Helium.zip'
const zipPath=join(output,zipName)
const chromium=zipSync(chrome)
writeFileSync(zipPath,chromium)
console.log('Chromium archive:',zipPath,digest(chromium))
const crxName=helium?.name ?? 'Shelf-Linkwarden-'+version+'-Chrome.crx'
const crxPath=join(output,crxName)
let crx
if(publishing && urls.repo){
  crx=packCrx(chromium,CRX_PRIVATE_KEY)
  writeFileSync(crxPath,crx)
  run(process.execPath,[join(import.meta.dirname,'verify_crx.js'),crxPath])
  // One temporary upgrade-test package. Never add it to GitHub Releases.
  if(version==='1.11.2' && env.SHELF_HELIUM_TEST==='1'){
    const testManifest={...chromiumManifest,version:'1.11.1.1'}
    const fixture=zipSync({...chrome,'manifest.json':Buffer.from(JSON.stringify(testManifest))})
    const sample=join(output,'Shelf-Helium-Upgrade-Test-1.11.1.1.crx')
    writeFileSync(sample,packCrx(fixture,CRX_PRIVATE_KEY))
    run(process.execPath,[join(import.meta.dirname,'verify_crx.js'),sample])
  }
}
console.log('Update feed:',urls.feed,'\nReview source:',archive)
if(action==='prepare'){
  writeFileSync(join(output,'Shelf-'+version+'-unsigned.xpi'),zipSync(expected))
  process.exit(0)
}
let signed
if(downloaded)signed=readFileSync(resolve(extra))
else{
  const artifacts=join(work,'signed')
  run(process.execPath,[tools,'sign','--source-dir',dir,'--artifacts-dir',artifacts,
    '--channel','unlisted','--upload-source-code',archive,'--approval-timeout','1800000'],
    work,{...env,WEB_EXT_API_KEY,WEB_EXT_API_SECRET})
  const downloads=readdirSync(artifacts).filter(name=>name.endsWith('.xpi'))
  assert.equal(downloads.length,1,'No single approved XPI. Check Developer Hub before retrying.')
  signed=readFileSync(join(artifacts,downloads[0]))
}
compareXpi(signed,expected)
const candidate=join(work,'approved.xpi')
writeFileSync(candidate,signed)
run('pwsh',['-NoProfile','-File',join(import.meta.dirname,'verify.ps1'),candidate])
const json=updateJson(manifest,urls,signed)
const xpi=join(output,urls.file), feed=join(output,'updates.json')
writeFileSync(xpi,signed)
writeFileSync(feed,json)
console.log('Verified release:',xpi,digest(signed))
if(!publishing)process.exit(0)
if(urls.repo){
  const tag='v'+version
  const notes='Firefox and Zen: install the Mozilla-signed XPI once and leave automatic updates enabled.\n\nChrome and Helium: extract the Chrome-Helium ZIP and select Load unpacked in Developer mode. For updates replace the extracted files and reload the extension.'
  const crxNotes='\n\nHelium: the developer-signed CRX now includes a GitHub update feed. Use the Extensions page to install the CRX in compatible browsers. Older CRX versions require a one-time manual upgrade. The ZIP remains a manual install. Let offline edits sync before switching installations.'
  gh('release','create',tag,xpi,feed,zipPath,crxPath,xmlPath,'--repo',urls.repo,'--title','Shelf '+version,'--notes',notes+crxNotes,'--draft')
  gh('release','edit',tag,'--repo',urls.repo,'--draft=false','--latest')
}else{
  writeFileSync(join(target,urls.file),signed,{flag:'wx'})
  const temp=join(target,'.updates-'+version+'.tmp')
  writeFileSync(temp,json,{flag:'wx'})
  renameSync(temp,join(target,'updates.json'))
}
const checks=[[urls.link,signed],[urls.feed,Buffer.from(json)]]
if(helium)checks.push([new URL(zipName,urls.link).href,chromium],[helium.codebase,crx],[helium.url,Buffer.from(helium.xml)])
for(const [url,expectedBytes] of checks){
  for(let i=0;i<6;i++){
    const result=await fetch(url,{cache:'no-store',signal:AbortSignal.timeout(30000)})
    if(result.ok&&Buffer.from(await result.arrayBuffer()).equals(expectedBytes))break
    assert(i<5,'Published but cannot confirm '+url+'. Check hosting before retrying.')
    await new Promise(done=>setTimeout(done,5000))
  }
}
console.log('Verified published assets:',checks.map(([url])=>url))

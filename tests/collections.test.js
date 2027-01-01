import test from 'node:test'
import assert from 'node:assert/strict'
import {client} from '../src/api.js'
import {stage,replay} from '../src/journal.js'
import {folderData} from '../src/collections.js'
const folder={id:2,name:'Work',description:'Projects',color:'#2463db',icon:'Star',iconWeight:'bold',ownerId:1,isPublic:true,parentId:5,members:[{userId:7,canCreate:true,canUpdate:true,canDelete:false,user:{name:'Member'}}]}
const edit={id:2,expected:folderData(folder),patch:{name:'Home',description:'Study',color:'#ff0000',icon:'RocketLaunch',iconWeight:'light'}}
function mock(value){
  const sent=[]
  const api=client({token:'test',base:'https://example.test'},async(url,opts)=>{
    assert.ok(url.endsWith('/collections/2'))
    if(value===401)return Response.json({response:'Collection is not accessible.'},{status:401})
    if(opts.body){sent.push(JSON.parse(opts.body));value={...value,...sent.at(-1)}}
    return Response.json({response:value})
  })
  return {api,sent}
}
test('collection edits preserve permissions and omit parent and visibility',async()=>{
  const {api,sent}=mock(folder)
  const result=await api.editCollection(edit)
  assert.deepEqual(result,{...edit.expected,...edit.patch})
  assert.deepEqual(sent,[{...edit.patch,id:2,propagateToSubcollections:false,members:[{userId:7,canCreate:true,canUpdate:true,canDelete:false}]}])
})
test('stale patches, incomplete memberships and unsupported fields never write',async()=>{
  for(const [original,data] of [[{...folder,name:'Changed'},edit],[{...folder,members:null},edit],[{...folder,members:[{userId:4}]},edit],[folder,{...edit,patch:{isPublic:false}}]]){
    const {api,sent}=mock(original)
    await assert.rejects(api.editCollection(data))
    assert.equal(sent.length,0)
  }
})
test('collection permission denial does not invalidate the session',async()=>{
  await assert.rejects(mock(401).api.editCollection(edit),e=>!e.status && /permission/.test(e.message))
})
test('offline edit, merge with unrelated changes, and retry after successful write',async()=>{
  const copy={folders:[folderData(folder)],rows:[]}
  stage(copy,'editCollection',{...edit,patch:{icon:'BookOpen'}})
  assert.equal(copy.folders[0].icon,'BookOpen')
  const {api,sent}=mock({...folder,name:'Remote rename'})
  const updated=await replay(api,copy.pending[0])
  assert.equal(updated.name,'Remote rename')
  assert.equal(updated.icon,'BookOpen')
  await replay(api,copy.pending[0])
  assert.equal(sent.length,1)
})

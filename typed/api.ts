import type {Filter,Changes,RequestAPI} from './contracts.js'
import type {Cursor} from './models.js'
import {named} from './contracts.js'
import {updateCollection,folderData} from './collections.js'
import {tagPage} from './order.js'
import {linkPage,fullLink,editable,updateLink} from './links.js'
import {Problem, fields, check, validId, baseURL, webURL} from './core.js'

function failure(res:Response) {
  const retry = res.headers.get('Retry-After')
  const delay = retry ? (/^\d+$/.test(retry) ? Number(retry) :
    Math.ceil((Date.parse(retry) - Date.now()) / 1000)) : NaN
  const messages:Record<number,string> = {
    400: 'Request rejected. Check fields, duplicate policy and collection access.',
    401: 'Token invalid or expired. Reconnect in Settings.',
    403: 'Access denied. Check collection permissions and proxy rules.',
    404: 'Route or resource missing. Check the base path and Linkwarden version.',
    409: 'Conflict or possible duplicate. Refresh the collection before retrying.',
    429: 'Server busy or rate limited. ' + (Number.isFinite(delay) ?
      'Retry after ' + Math.max(1, delay) + ' s.' : 'Wait before retrying.')
  }
  return Object.assign(new Problem('HTTP ' + res.status + ' · ' + (messages[res.status] || 'Check the server and proxy.')), {status:res.status})
}

export function client({base, token}:{base:string,token:string}, transport = fetch, timeout = 20000) {
  const root = baseURL(base) + '/api/v1/'
  check(typeof token === 'string' && /^[!-~]+$/.test(token), 'Enter the raw access token without Bearer.')
  const request:RequestAPI=async(route, body, method)=>{
    const signal = AbortSignal.timeout(timeout)
    let res, raw
    try {
      res = await transport(root + route, {
        method: method ?? (body ? 'POST' : 'GET'), signal, credentials: 'omit',
        referrerPolicy: 'no-referrer', cache: 'no-store', redirect: 'error',
        headers: {Accept: 'application/json', Authorization: 'Bearer ' + token,
          ...(body && {'Content-Type': 'application/json'})},
        body: body ? JSON.stringify(body) : undefined
      })
      if (!res.ok) {
        if(res.status===401 && (route.startsWith('collections/') || route.endsWith('/order') || route.startsWith('tags') || route.startsWith('search?'))) {
          const detail=fields(await res.clone().json().catch(()=>null))
          if(/not accessible|permission|not allowed/i.test(String(detail?.response)))
            throw new Problem('Access denied. Check your collection permissions.')
        }
        if (body && [400,409,422].includes(res.status)) {
          // Match known wording without reflecting untrusted error bodies.
          const detail = fields(await res.json().catch(() => null))
          if (typeof detail?.response === 'string' && /duplicate|already exists/i.test(detail.response))
            throw new Problem('Server reports a duplicate. Refresh and check the destination.')
        }
        throw failure(res)
      }
      raw = await res.text()
    } catch (e) {
      if (e instanceof Problem) throw e
      throw Object.assign(new Problem(signal.aborted ? 'Request timed out.' :
        'Cannot reach server. Check network, TLS, redirects and site access.'),{network:true})
    }
    try { return JSON.parse(raw) }
    catch { throw new Problem('Expected JSON. Check the base URL and proxy login page.') }
  }
  return {
    async collections() {
      const {response} = fields(await request('collections'))
      check(Array.isArray(response) && response.every(named))
      return response.map(folderData)
    },
    async editCollection(data:Changes["editCollection"]){return updateCollection(request,data)},
    async create(name:string) {
      check(typeof name === 'string' && name.trim() && name.length <= 2048, 'Enter a collection name.')
      const c = fields(await request('collections', {name:name.trim(), color:'#0f766e', isPublic:false}))?.response
      check(named(c) && !c.isPublic, 'Check the new collection and its visibility in Linkwarden.')
      return folderData(c)
    },
    async tags(cursor?:Cursor) {
      const params= new URLSearchParams({sort:'2'})
      if(cursor!=null) params.set('cursor',String(cursor))
      return tagPage(await request('tags?'+params))
    },
    async reorder({id,beforeId,collectionId}:Changes["reorder"]) {
      check(validId(id) && validId(collectionId) && (beforeId===null ||
        (validId(beforeId) && beforeId!==id)),'Invalid bookmark position.')
      try {
        const result=fields(await request('links/'+id+'/order',beforeId===null ? {} : {beforeId},'PUT'))
        const link=fields(result.response ?? result.data)
        const target=link?.collectionId ?? fields(link.collection).id
        check(link?.id===id && (target==null || target===collectionId),
          'Could not confirm the new position. Refresh before retrying.')
        return id
      } catch(e) {
        if(e instanceof Problem && [404,405,501].includes(e.status??0))
          throw new Problem('Custom order needs Linkwarden 2.17 or later. Check the server version and refresh.')
        throw e
      }
    },
    async list({id,query,tagId,cursor,strictOrder=false}:Filter) {
      const search=typeof query==='string' && query.trim()
      const tagged=validId(tagId)
      check(search || tagged || validId(id),'Choose a collection, tag or search.')
      const params=new URLSearchParams(search ? {searchQueryString:search} :
        tagged ? {tagId:String(tagId)} : {collectionId:String(id),sort:'4'})
      if(cursor!=null) params.set('cursor',String(cursor))
      const parse=(data:unknown)=>linkPage(data,search || tagged ? null : id)
      try {
        return parse(await request('search?'+params))
      } catch(e) {
        if(!(e instanceof Problem) || !(e.shape || [400,404,405,422].includes(e.status??0))) throw e
        if(search) return {rows:[],next:null,unsupported:true}
        if(strictOrder) throw new Problem('Cannot verify custom order. Check Linkwarden 2.17+ support.')
        // Older servers may reject custom sorting or use an older list route.
        params.delete('sort')
        return parse(await request('links?'+params))
      }
    },
    async detail(id:number) { return editable(await fullLink(request,id)) },
    async update(data:Changes["update"]) { return updateLink(request,data) },
    async add({id,item,tags}:Changes["add"]) {
      check(validId(id) && item?.url && webURL(item.url) === item.url && item.url.length <= 2048 &&
        typeof item.name === 'string' && item.name.length <= 2048 &&
        Array.isArray(tags) && tags.every(t => typeof t.name === 'string' && t.name.length <= 50),
        'Invalid bookmark, tags or collection.')
      const link = fields(fields(await request('links', {url:item.url, name:item.name, type:'url',
        collection:{id}, tags:tags.map(({name}) => ({name}))})).response)
      check(validId(link?.id))
      const target = link.collectionId ?? fields(link.collection).id
      check(target == null || target === id, 'Server returned a different collection. Verify in Linkwarden.')
      return link.id
    }
  }
}

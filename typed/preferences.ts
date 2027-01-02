import type {Store,Folder} from './view.js'
// Store only flags scoped to the connection's random generation. Each change
// writes just the affected keys, so another board can't undo unrelated edits.
export async function preferences(storage:Store,generation:string,folders:Folder[],warn:(text:string)=>void,ids:Record<number,number>={}){
  const prefix='shelf.ui.'+generation+'.'
  const names=['alpha','compact','hideLibrary','hideTabs','left','right','view','sort','order',...folders.flatMap(f=>['group'+f.id,'star'+f.id]),...Object.keys(ids).flatMap(id=>['group'+id,'star'+id])]
  type Flags=Record<string,boolean|string|number|number[]|undefined> & {order?:number[],[key: `star${number}`]:boolean|undefined,left?:number,right?:number,view?:string,sort?:import('./workspace.js').LayoutFlags['sort']}
  const flags:Flags={}
  try{
    const saved=await storage.get(names.map(name=>prefix+name))
    for(const name of names){
      const value=saved[prefix+name]
      if(typeof value==='boolean'||(['left','right'].includes(name)&&typeof value==='number'&&Number.isFinite(value))||
        (['sort','view'].includes(name)&&typeof value==='string')||
        (name==='order'&&Array.isArray(value)&&value.every(Number.isSafeInteger)))flags[name]=value
    }
  }catch{warn('Unable to restore layout preferences.')}
  function save(changes:Record<string,Flags[string]>){
    Object.assign(flags,changes)
    const patch=Object.fromEntries(Object.entries(changes).map(([name,value])=>[prefix+name,value]))
    if(storage)storage.set(patch).catch(()=>warn('Layout changed, but could not be saved locally.'))
  }
  function remap(mapping?:Record<number,number>){
    const changes:Flags={}
    for(const [from,to] of Object.entries(mapping||{}))for(const prefix of ['star','group']){
      if(flags[prefix+from]!==undefined&&flags[prefix+to]===undefined)changes[prefix+to]=flags[prefix+from]
    }
    if(flags.order?.some(id=>mapping?.[id]))changes.order=flags.order.map(id=>mapping?.[id]||id)
    if(Object.keys(changes).length)save(changes)
  }
  remap(ids)
  flags.sort??=flags.alpha?'alpha':'server'
  flags.view??=flags.compact?'density':'spacious'
  return {flags,save,remap}
}

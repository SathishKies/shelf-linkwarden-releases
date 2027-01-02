import type {Folder} from './view.js'
import common from '../icons/common.js'
const aliases={
  books:'library',bookopenText:'bookopentext',desktop:'monitor',desktoptower:'pcCase',
  barchart:'chartbar',chartbar:'chartcolumn',chartlineup:'trendingup',chartpie:'piechart',
  gamecontroller:'gamepad2',codeblock:'squarecode',codessimple:'code',codesimple:'code',
  graduationcap:'graduationcap',student:'graduationcap',house:'house',buildings:'building2',
  briefcasemetal:'briefcase',foldernotch:'folder',foldernotchopen:'folderopen',folders:'folders',
  shoppingcart:'shoppingcart',shoppingbagopen:'shoppingbag',storefront:'store',newspaperclipping:'newspaper',
  robot:'bot',braincircuit:'braincircuit',circuitry:'cpu',harddrives:'server',database:'database',
  lockkey:'lockkeyhole',airplane:'plane',airplanetilt:'plane',magnifyingglass:'search',
  monitorplay:'monitorplay',filmstrip:'film',musicnotes:'music',musicnote:'music2',videoCamera:'video',
  heartstraight:'heart',starfour:'sparkles',shootingstar:'star',bookmarkSimple:'bookmark',
  wrench:'wrench',gearsix:'settings',gear:'settings',lightning:'zap',lightbulbfilament:'lightbulb',
  pencilSimple:'pencil',paintbrushbroad:'paintbrush',filetext:'filetext',notepencil:'notebookpen',
  arrowSquareOut:'externallink',linkSimple:'link',linkSimpleHorizontal:'link2',globehemispherewest:'globe',
  maptrifold:'map',globeSimple:'globe',usersThree:'users',usercircle:'circleuser',userSquare:'squareuser',
  terminalwindow:'squareterminal',cellphone:'smartphone',devicemobile:'smartphone',tshirt:'shirt',
  beaker:'flaskconical',flask:'flaskconical',forkknife:'utensils',coffee:'coffee',barbell:'dumbbell',
  money:'banknote',currencydollar:'dollarsign',piggybank:'piggybank',rocketlaunch:'rocket',fire:'flame',
  cloudarrowup:'cloudupload',shieldcheck:'shieldcheck',headphones:'headphones',tagSimple:'tag',
  acorn:'nut',tree:'treedeciduous',treeevergreen:'treepine',package:'package',chats:'messagesSquare',
  chatcircle:'messagecircle',envelope:'mail',envelopesimple:'mail',imagesquare:'image',pushpin:'pin',
  plugscharging:'plugzap',browsers:'panelsTopLeft',browser:'paneltop',webcam:'camera',linkbreak:'unlink'
}
const mapping=new Map(Object.entries(aliases).map(([k,v])=>[k.toLowerCase(),v.toLowerCase()]))
export const fallback='icons/linkwarden.svg'
const packs:Record<string,()=>Promise<{default:Record<string,string>}>>={
  regular:()=>import('../icons/regular.js'),thin:()=>import('../icons/thin.js'),
  light:()=>import('../icons/light.js'),bold:()=>import('../icons/bold.js'),
  fill:()=>import('../icons/fill.js'),duotone:()=>import('../icons/duotone.js')
}
const resolved=new Map<string,ReturnType<typeof resolveIcon>>()
export function collectionIcon(f:Folder){
  const key=JSON.stringify([f.icon,f.color,f.iconWeight])
  if(!resolved.has(key)){
    if(resolved.size>=256)resolved.delete(resolved.keys().next().value!)
    resolved.set(key,resolveIcon(f).catch(error=>{resolved.delete(key);throw error}))
  }
  return resolved.get(key)!
}
async function resolveIcon(f:Folder) {
  const raw=String(f.icon || '').trim().slice(0,100)
  const color=/^#[a-f\d]{6}$/i.test(f.color??'') ? f.color! : '#4783cf'
  if(!raw)return {raw:'Linkwarden',src:fallback}
  if(/^\p{Extended_Pictographic}/u.test(raw))return {raw,color,src:null}
  const name=raw.split('.').pop()!.split(/\s+(?=ph-)/i).pop()!
    .replace(/^Ph(?=[A-Z])|^ph[-_ ]|^PH[-_ ]/,'').replace(/Icon$/i,'')
  const slug=name.toLowerCase().replace(/[^a-z0-9]/g,'')
  const style=String(f.iconWeight).toLowerCase()
  const load=Object.hasOwn(packs,style)?packs[style]:packs.regular
  const pack=load===packs.regular && Object.hasOwn(common,slug)?common:(await load()).default
  if(Object.hasOwn(pack,slug)){
    const svg='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" width="24" height="24" fill="'+color+'">'+pack[slug].replaceAll('currentColor',color)+'</svg>'
    return {raw,color,src:'data:image/svg+xml,'+encodeURIComponent(svg)}
  }
  const {default:shapes}=await import('../icons/shapes.js')
  const shape=Object.hasOwn(shapes,slug) ? shapes[slug] : shapes[mapping.get(slug)??'']
  if(!shape)return {raw,src:fallback}
  const weight=({thin:1,light:1.5,bold:2.75} as Record<string,number>)[style] || 2
  const opacity=f.iconWeight==='fill' ? .55 : f.iconWeight==='duotone' ? .2 : 0
  // Only trusted packaged geometry enters the SVG. No server markup or external SVGs.
  const svg='<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" stroke="'+color+'" fill="'+color+'" fill-opacity="'+opacity+'" stroke-width="'+weight+'" stroke-linecap="round" stroke-linejoin="round">'+(shape||shapes.folder)+'</svg>'
  return {raw,color,src:'data:image/svg+xml,'+encodeURIComponent(svg)}
}

// Only static Phosphor paths from local modules are eligible. No server
// markup is ever parsed. Copy a limited set of SVG drawing attributes.
export async function drawGlyph(host:HTMLElement,name:string,weight='regular',color=''){
  const pack=await (Object.hasOwn(packs,weight)?packs[weight]:packs.regular)()
  const raw=pack.default[name.toLowerCase()]
  if(typeof raw!=='string')return
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg')
  svg.setAttribute('viewBox','0 0 256 256')
  svg.setAttribute('width','21')
  svg.setAttribute('height','21')
  svg.setAttribute('fill','currentColor')
  host.style.color=/^#[a-f0-9]{6}$/i.test(color)?color:'#4783cf'
  const paths=new DOMParser().parseFromString('<svg>'+raw+'</svg>','image/svg+xml')
  for(const path of paths.querySelectorAll('path')){
    const item=document.createElementNS(svg.namespaceURI,'path')
    for(const attr of ['d','opacity','fill-rule','fill-opacity','transform']){
      if(path.hasAttribute(attr))item.setAttribute(attr,path.getAttribute(attr)!)
    }
    svg.append(item)
  }
  host.replaceChildren(svg)
}

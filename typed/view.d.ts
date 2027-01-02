import type {Actions,Outputs,Message} from './messaging.js'
import type {BrowserTab,SavedTab,Bookmark} from './models.js'
import type {Folder as ServerFolder,Filter} from './contracts.js'
import type {Snapshot} from './journal.js'

export type Folder=ServerFolder & {color?:string,icon?:string,iconWeight?:string,description?:string,isPublic?:boolean}
export type Link=Bookmark & {createdAt?:string,updatedAt?:string|null}
export type Card=HTMLElement & {record:Link,origin?:string}
export type Query=Filter & {tagName?:string,duplicates?:boolean,recent?:boolean,scoped?:boolean}
export type Stream=AsyncGenerator<Link[]>
export type Run=(action:()=>unknown)=>Promise<void>
export type Tab=BrowserTab & {windowId:number,id:number,index:number,pinned?:boolean}
export type Windows=[number,Tab[]][]
export type ActiveDrag={source:HTMLElement,item?:SavedTab,items?:SavedTab[],link?:Link}
export type Draggable=(el:HTMLElement,data:{item:SavedTab}|{link:Link})=>void
export type Drop=(button:HTMLElement,folder:Folder)=>void
export type Render=(rows:Link[],grid:HTMLElement,collectionId?:number)=>void
export type Browse=(filter:Query)=>Promise<void>
export type Label=(f:Folder)=>string
export type Folders=()=>Folder[]
export type ReadView={api:API,run:Run}
export type EditView=ReadView & {folders:Folders,label:Label}
export type Data={ [K in keyof Actions]:Actions[K] }
export type ViewResults=Omit<Outputs,'collections'|'create'|'editCollection'|'detail'> & {
  collections:Folder[],create:Folder,editCollection:Folder,detail:Link & {description:string,tags:string[]}
}
export type API=<K extends keyof Actions>(op:K,...args:K extends 'collections'?[]:[Data[K]])=>Promise<ViewResults[K]>
export interface Store{
 get(keys:string|string[]):Promise<Record<string,unknown>>
 set(values:Record<string,unknown>):Promise<void>
}
interface EventSource<F>{
 addListener:(fn:F)=>void
 removeListener:(fn:F)=>void
}
type TabEvent='onCreated'|'onRemoved'|'onMoved'|'onAttached'|'onDetached'|'onReplaced'|'onActivated'
export interface Browser{
  runtime:{getURL:(p:string)=>string,sendMessage:(m:Message)=>Promise<unknown>,openOptionsPage:()=>Promise<void>}
  storage:{session:Store,local:Store,onChanged:EventSource<(changes:{
    offlineCopy?:{newValue?:Snapshot},syncState?:{newValue?:{key:string,error?:string,offline?:boolean,time?:number}}
  })=>void>}
  tabs:Partial<Record<TabEvent,EventSource<()=>void>>> & {
    onUpdated:EventSource<(id:number,change:Partial<Tab>&{status?:string})=>void>
    query:(filter:{windowId?:number,currentWindow?:boolean,windowType?:string,active?:boolean})=>Promise<Tab[]>
    get:(id:number)=>Promise<Tab>
    create:(params:{url:string,active?:boolean})=>Promise<Tab>
    move:(id:number,options:{index:number})=>Promise<unknown>
    update:(id:number,options:{active:boolean})=>Promise<unknown>
  }
  windows:{update:(id:number,opts:{focused:boolean})=>Promise<unknown>}
  permissions:{request:(p:{origins:string[]})=>Promise<boolean>}
  action?:{setIcon:(p:{imageData:Record<number,ImageData>})=>Promise<void>}
  sidePanel?:{open:(p:{windowId:number})=>Promise<void>}
  sidebarAction?:{open:()=>Promise<void>}
}
declare global {var browser:Browser|undefined;var chrome:Browser}

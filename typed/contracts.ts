import type {Cursor,SavedTab,Bookmark,Collection} from './models.js'
import {isRecord,validId} from './core.js'

export type RequestAPI=(route:string,body?:object,method?:string)=>Promise<unknown>
export type Filter={id?:number,query?:string,tagId?:number,cursor?:Cursor,strictOrder?:boolean}
export type Folder=Collection & Record<string,unknown>
export function named(value:unknown):value is Folder{
  return isRecord(value) && validId(value.id) && typeof value.name==='string'
}
export type Patch={name:string,url:string,description:string,tags:string[]}
export type Changes={
  create:{name:string}
  add:{id:number,item:SavedTab,tags:{name:string}[],publicApproved?:boolean}
  update:{id:number,target:number,patch?:Patch,expected?:Bookmark,publicApproved?:boolean}
  reorder:{id:number,collectionId:number,beforeId:number|null}
  editCollection:{id:number,expected:Folder,patch:Partial<Record<'name'|'description'|'color'|'icon'|'iconWeight',string>>}
}

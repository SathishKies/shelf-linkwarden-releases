import type {Browser} from './view.js'
// Read the instance's own standard favicon without cookies or an API token.
// Use only decoded pixels. Custom deployments can replace the stock image.
export async function toolbar(ext:Browser,base:string,key:string,call:typeof import('./shared.js').call) {
  if (!ext.action?.setIcon || !document.createElement) return
  try {
    const cached=(await ext.storage.session.get('brandKey')).brandKey
    if(cached===key) return
    const res=await fetch(base+'/favicon.ico',{credentials:'omit',redirect:'error',
      referrerPolicy:'no-referrer',signal:AbortSignal.timeout(5000)})
    if(!res.ok || !res.headers.get('content-type')?.startsWith('image/')) return
    const blob=await res.blob()
    if(blob.size>512*1024) return
    const img=new Image()
    const url=URL.createObjectURL(blob)
    try {
      img.src=url
      await img.decode()
      const imageData:Record<number,ImageData>={}
      for(const n of [16,32,48]){
        const canvas=document.createElement('canvas')
        canvas.width=canvas.height=n
        const ctx=canvas.getContext('2d')!
        ctx.drawImage(img,0,0,n,n)
        imageData[n]=ctx.getImageData(0,0,n,n)
      }
      if((await call('status')).key!==key) return
      await ext.action.setIcon({imageData})
      await ext.storage.session.set({brandKey:key})
    } finally {URL.revokeObjectURL(url)}
  } catch { /* Keep the bundled brand mark on nonstandard instances. */ }
}

import {copy, uid, type Book, type Piece} from './model'
import {materialsById} from '../../scene-window/scrapbook-materials'
import type {openStudioStore} from './storage'

type Store = ReturnType<typeof openStudioStore>
function dataURL(blob:Blob):Promise<string>{
  return new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result));reader.onerror=()=>reject(reader.error);reader.readAsDataURL(blob)})
}
export async function pack(book:Book,store:Store){
  const assets:Record<string,string>={}
  for(const id of book.pages.flatMap(page=>page.pieces.flatMap(p=>[p.source,p.fontAsset]))){
    if(!id||materialsById.has(id)||Object.hasOwn(assets,id))continue
    const blob=await store.read<Blob>('assets',id)
    if(!blob)throw Error('素材缺失，未导出模板')
    assets[id]=await dataURL(blob)
  }
  return new Blob([JSON.stringify({format:'nuo-journal-1',book,assets})],{type:'application/json'})
}
const finite=(v:unknown,min:number,max:number)=>typeof v==='number'&&Number.isFinite(v)&&v>=min&&v<=max
function validPiece(p:Piece){
  return p&&typeof p.id==='string'&&['text','ink','paper','image','check','date','rating','letter','progress','link','table','pocket','audio','video'].includes(p.kind)&&
    finite(p.w,0.01,16000)&&finite(p.h,0.01,16000)&&finite(p.x,-32000,32000)&&finite(p.y,-32000,32000)&&finite(p.angle,-36000,36000)&&
    finite(p.opacity,0,1)&&typeof p.color==='string'&&(p.text===undefined||typeof p.text==='string')&&
    (!p.points||(Array.isArray(p.points)&&p.points.every(pt=>pt&&finite(pt.x,-1,2)&&finite(pt.y,-1,2)&&finite(pt.pressure,0,1))))&&
    (!p.crop||[p.crop.x,p.crop.y,p.crop.w,p.crop.h].every(v=>finite(v,0,1))&&p.crop.w>0&&p.crop.h>0)&&
    (p.value===undefined||finite(p.value,0,p.kind==='rating'?5:100))&&
    (!p.cells||(Array.isArray(p.cells)&&p.cells.every(row=>Array.isArray(row)&&row.every(v=>typeof v==='string'))))
}
export async function unpack(file:File,store:Store):Promise<Book>{
  const data=JSON.parse(await file.text())
  const book:Book=data.book
  if(data.format!=='nuo-journal-1'||!book||typeof book.name!=='string'||typeof book.cover!=='string'||!Array.isArray(book.pages)||!book.pages.length||
    !book.pages.every(p=>p&&finite(p.width,240,2400)&&finite(p.height,240,3200)&&typeof p.name==='string'&&typeof p.color==='string'&&typeof p.pattern==='string'&&Array.isArray(p.pieces)&&p.pieces.every(validPiece)))throw Error('请选择有效的手账模板文件')
  const replacement=new Map<string,string>(),blobs=new Map<string,Blob>()
  for(const p of book.pages.flatMap(v=>v.pieces)){
    if(p.fontAsset&&!replacement.has(p.fontAsset)){
      const encoded=data.assets?.[p.fontAsset]
      if(typeof encoded!=='string'||!/^data:[\w/.+;-]*;base64,/.test(encoded))throw Error('模板字体缺失')
      const bytes=Uint8Array.from(atob(encoded.slice(encoded.indexOf(',')+1)),ch=>ch.charCodeAt(0))
      const id=uid();await new FontFace('Studio'+id,bytes.buffer).load()
      replacement.set(p.fontAsset,id);blobs.set(id,new Blob([bytes],{type:'application/octet-stream'}))
    }
    if(!p.source||materialsById.has(p.source)||replacement.has(p.source))continue
    const encoded=data.assets?.[p.source]
    if(typeof encoded!=='string'||!/^data:(image\/(png|jpeg|webp|gif|avif|bmp)|(?:video|audio)\/[a-z0-9.+-]+)(?:;codecs=[a-z0-9.,="-]+)?;base64,/i.test(encoded))throw Error('模板中有无法读取的素材')
    const decoded=atob(encoded.slice(encoded.indexOf(',')+1))
    const blob=new Blob([Uint8Array.from(decoded,c=>c.charCodeAt(0))],{type:encoded.slice(5,encoded.indexOf(';'))})
    if(blob.type.startsWith('image/')){const bitmap=await createImageBitmap(blob);bitmap.close()}
    const id=uid();replacement.set(p.source,id);blobs.set(id,blob)
  }
  for(const [id,blob] of blobs)await store.write('assets',id,blob)
  const result=copy(book);result.id=uid()
  for(const page of result.pages){
    page.id=uid()
    const ids=new Map(page.pieces.map(p=>[p.id,uid()]))
    for(const p of page.pieces){p.id=ids.get(p.id)!;if(p.parent)p.parent=ids.get(p.parent);if(p.source)p.source=replacement.get(p.source)||p.source;if(p.fontAsset){p.fontAsset=replacement.get(p.fontAsset);p.font='Studio'+p.fontAsset}}
  }
  result.current=result.pages[0].id;return result
}

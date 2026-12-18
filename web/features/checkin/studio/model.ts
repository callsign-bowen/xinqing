export type Point = {x: number; y: number; pressure: number}
export type PieceKind = 'text' | 'ink' | 'image' | 'paper' | 'check' | 'date' | 'letter' | 'rating' | 'progress' | 'audio' | 'video' | 'table' | 'link' | 'pocket'
export interface Piece {
  id: string; kind: PieceKind; x: number; y: number; w: number; h: number; angle: number
  color: string; opacity: number; text?: string; source?: string; points?: Point[]; brush?: string
  weight?: number; font?: string; size?: number; bold?: boolean; italic?: boolean; align?: CanvasTextAlign
  checked?: boolean; value?: number; flipX?: boolean; flipY?: boolean; hidden?: boolean; locked?: boolean
  shadow?: boolean; outline?: boolean; radius?: number; filter?: string; pattern?: string; group?: string
  crop?: {x:number;y:number;w:number;h:number}; vertical?:boolean
  tracking?:number; leading?:number; textBack?:string; gradient?:boolean
  cells?:string[][]; link?:string; parent?:string; underline?:boolean;strike?:boolean;curve?:number
  edge?:string; emboss?:boolean; animated?:boolean
  clip?:{x:number;y:number}[]; glow?:boolean
  fontAsset?:string; accent?:{start:number;end:number;color:string;bold:boolean}
  effect?:'星光'|'小雨'|'飘雪'
}
export interface Page { id: string; name: string; day?: string; width: number; height: number; color: string; pattern: string; paperAlpha?:number;edge?:string;pieces: Piece[] }
export interface Book { id: string; name: string; cover: string; binding?:string; jacket?:string; back?:string; pages: Page[]; current: string }
export function uid(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  bytes[6] = (bytes[6] & 0x0f) | 0x40
  bytes[8] = (bytes[8] & 0x3f) | 0x80
  const hex = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('')
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-')
}
export const copy = <T>(value: T): T => structuredClone(value)
export function blankPage(name = '空白页', day?: string): Page {
  return {id:uid(),name,day,width:720,height:960,color:'#fffdf7',pattern:'空白纸',pieces:[]}
}
export function newBook(name: string, day?: string): Book {
  const page = blankPage(undefined,day)
  return {id:uid(),name,cover:'#59765f',pages:[page],current:page.id}
}
export function localPoint(piece: Piece, x: number, y: number) {
  const a = -piece.angle * Math.PI / 180, dx = x-piece.x, dy = y-piece.y
  return {x:(dx*Math.cos(a)-dy*Math.sin(a))*(piece.flipX?-1:1),y:(dx*Math.sin(a)+dy*Math.cos(a))*(piece.flipY?-1:1)}
}
export const brushes = ['中性笔','钢笔','圆珠笔','铅笔','彩色铅笔','荧光笔','马克笔','水彩笔','毛笔','蜡笔','油画棒','金属色笔','闪粉笔','高光笔','软头笔','描边笔']
export const papers = ['空白纸','横线纸','方格纸','点阵纸','牛皮纸','水彩纸','信纸','格纹纸','渐变纸','硫酸纸','彩色卡纸','宣纸','复古报纸','旧书页','碎花纸','皱褶纸','纹理纸']

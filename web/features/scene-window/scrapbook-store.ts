import { localRecordKey } from '../../kernel/account-records'
import type { PhotoComposition, PhotoFrame } from './scrapbook-photo'

export const fonts = {
  handwriting: { label: '手写', family: '"Nuo Paper Script", "Kaiti SC", KaiTi, cursive' },
  serif: { label: '宋体', family: '"Songti SC", SimSun, "Noto Serif CJK SC", serif' },
  sans: { label: '黑体', family: '"PingFang SC", "Microsoft YaHei", "Noto Sans CJK SC", sans-serif' },
  mono: { label: '等宽', family: '"Courier New", monospace' },
} as const
export type Font = keyof typeof fonts

export const paperStyles = {
  blank: '空白纸',
  ruled: '横线纸',
  grid: '方格纸',
  dot: '点阵纸',
  vintage: '复古纸',
  kraft: '牛皮纸',
  gingham: '格纹纸',
  gradient: '渐变纸',
  botanical: '插画纸',
} as const
export type PaperStyle = keyof typeof paperStyles

type Layout = { id: string; x: number; y: number; width: number; height: number; scale: number; angle: number }
export type Piece = Layout & (
  | { kind: 'text'; text: string; font: Font }
  | { kind: 'image'; file: Blob; photo?: PhotoComposition }
  | { kind: 'frame'; frame: PhotoFrame }
  | { kind: 'sticker'; symbol: string; label: string }
  | { kind: 'material'; assetId: string }
)

export type ScrapbookPage = { pieces: Piece[]; paper?: PaperStyle }

export function createScrapbookStore() {
  const ready = new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(localRecordKey('nuo_scrapbook'), 1)
    request.onupgradeneeded = () => request.result.createObjectStore('pages')
    request.onsuccess = () => {
      request.result.onversionchange = () => request.result.close()
      resolve(request.result)
    }
    request.onerror = request.onblocked = () => reject(request.error)
  })

  return {
    async read(page: number | string): Promise<ScrapbookPage> {
      const db = await ready
      return new Promise((resolve, reject) => {
        const request = db.transaction('pages').objectStore('pages').get(page)
        request.onsuccess = () => {
          const stored: ScrapbookPage | Piece[] | undefined = request.result
          if (!stored || Array.isArray(stored)) {
            resolve({ pieces: stored ?? [], paper: typeof page === 'number' ? 'blank' : undefined })
            return
          }
          resolve({ ...stored, paper: stored.paper && Object.hasOwn(paperStyles, stored.paper) ? stored.paper : undefined })
        }
        request.onerror = () => reject(request.error)
      })
    },
    async pageKeys(): Promise<IDBValidKey[]> {
      const db = await ready
      return new Promise((resolve, reject) => {
        const request = db.transaction('pages').objectStore('pages').getAllKeys()
        request.onsuccess = () => resolve(request.result)
        request.onerror = () => reject(request.error)
      })
    },
    async write(page: number | string, data: ScrapbookPage): Promise<void> {
      const db = await ready
      return new Promise((resolve, reject) => {
        const transaction = db.transaction('pages', 'readwrite')
        const pages = transaction.objectStore('pages')
        if (typeof page === 'string' && !data.pieces.length && !data.paper) pages.delete(page)
        else pages.put(data, page)
        transaction.oncomplete = () => resolve()
        transaction.onabort = () => reject(transaction.error)
      })
    },
  }
}

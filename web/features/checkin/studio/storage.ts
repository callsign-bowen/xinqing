import { localRecordKey } from '../../../kernel/account-records'
import { partsFromDay } from '../records.mjs'
import { newBook, type Book, type Page } from './model'

interface BookCollection {
  books: Book[]
  activeId: string
  legacyDatesImported?: true
}

const collectionKey = 'collection'

export interface Library {
  favorites: string[]; recent: string[]; uploads: {id:string;name:string;category?:string;thumbnail?:string}[]
  templates: {id:string;name:string;page:Page}[]
  fonts?:{id:string;name:string}[]
  bookTemplates?:Book[]
}
export const emptyLibrary = (): Library => ({favorites:[],recent:[],uploads:[],templates:[]})
export function openStudioStore() {
  const db = new Promise<IDBDatabase>((resolve,reject) => {
    const request = indexedDB.open(localRecordKey('diary_studio'),1)
    request.onupgradeneeded = () => {
      for (const name of ['books','assets','settings','versions']) request.result.createObjectStore(name)
    }
    request.onsuccess = () => {request.result.onversionchange=()=>request.result.close();resolve(request.result)}
    request.onerror = () => reject(request.error)
  })
  async function read<T>(store:string,key:string):Promise<T|undefined> {
    const connection = await db
    return new Promise((resolve,reject) => {
      const r = connection.transaction(store).objectStore(store).get(key)
      r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error)
    })
  }
  async function write(store:string,key:string,value:unknown) {
    const connection = await db
    return new Promise<void>((resolve,reject) => {
      const tx = connection.transaction(store,'readwrite')
      tx.objectStore(store).put(value,key)
      tx.oncomplete = () => resolve(); tx.onabort = () => reject(tx.error)
    })
  }
  async function loadCollection(day: string): Promise<BookCollection> {
    const connection = await db
    return new Promise((resolve, reject) => {
      const tx = connection.transaction(['books', 'settings'], 'readwrite')
      const booksStore = tx.objectStore('books')
      const request = booksStore.get(collectionKey)
      let collection: BookCollection
      tx.oncomplete = () => resolve(collection)
      tx.onabort = () => reject(tx.error)
      request.onsuccess = () => {
        const stored = request.result as BookCollection | undefined
        if (stored?.legacyDatesImported) {
          collection = stored
          return
        }

        const active = tx.objectStore('settings').get('active:' + day)
        const books = new Map<string, Book>()
        const legacyDates = new Map<string, string>()
        let preferred: Book | undefined
        const cursor = booksStore.openCursor()
        cursor.onsuccess = () => {
          const entry = cursor.result
          if (entry) {
            const date = entry.key
            if (typeof date === 'string' && partsFromDay(date) && Array.isArray(entry.value)) {
              const datedBooks: Book[] = entry.value
              for (const book of datedBooks) {
                books.set(book.id, book)
                for (const page of book.pages) legacyDates.set(page.id, date)
              }
              if (date === day) preferred = datedBooks[0]
            }
            entry.continue()
            return
          }

          const allBooks = stored?.books ?? [...books.values()]
          if (!allBooks.length) allBooks.push(newBook('我的手账', day))
          for (const book of allBooks) {
            for (const page of book.pages) {
              const date = legacyDates.get(page.id)
              if (!page.day && date) page.day = date
            }
          }
          const current = allBooks.find(book => book.id === (stored?.activeId ?? active.result)) ?? preferred ?? allBooks[0]
          collection = { books: allBooks, activeId: current.id, legacyDatesImported: true }
          booksStore.put(collection, collectionKey)
        }
      }
    })
  }
  async function saveCollection(updates: Book[], activeId: string) {
    const connection = await db
    return new Promise<void>((resolve, reject) => {
      const tx = connection.transaction('books', 'readwrite')
      const store = tx.objectStore('books')
      const request = store.get(collectionKey)
      request.onsuccess = () => {
        const collection: BookCollection = request.result
        const books = new Map(collection.books.map(book => [book.id, book]))
        for (const book of updates) books.set(book.id, book)
        store.put({ ...collection, books: [...books.values()], activeId }, collectionKey)
      }
      tx.oncomplete = () => resolve()
      tx.onabort = () => reject(tx.error)
    })
  }
  return {read,write,close:()=>void db.then(connection=>connection.close()).catch(()=>{}),
    loadCollection,saveCollection,
    readLibrary:()=>read<Library>('settings','library')}
}

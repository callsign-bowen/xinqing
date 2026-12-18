import { materialCatalog } from './scrapbook-materials-data'

const imageRoot = '../../assets/diary/scrapbook-materials/'
const images = import.meta.glob<string>('../../assets/diary/scrapbook-materials/*/*.webp', {
  eager: true,
  import: 'default',
  query: '?url&no-inline',
})

export const materialCategories = materialCatalog.map(({ id, label, items }) => ({
  id,
  label,
  items: items.map(([name, label, width, height]) => ({
    id: `${id}/${name}`,
    label,
    width,
    height,
    src: images[`${imageRoot}${id}/${name}.webp`],
  })),
}))

export type MaterialCategory = typeof materialCategories[number]
export type Material = MaterialCategory['items'][number]

export const materialsById = new Map(materialCategories.flatMap(category => category.items.map(item => [item.id, item] as const)))

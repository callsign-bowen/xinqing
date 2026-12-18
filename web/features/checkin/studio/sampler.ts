import {collageStickers} from './collage'

const urls = import.meta.glob<string>('../../../assets/diary/studio-sampler/*.webp', {
  eager: true, import: 'default', query: '?url&no-inline',
})

function collection(type: string, labels: string[]) {
  return labels.map((label, index) => {
    const filename = type + (index + 1)
    const path = '../../../assets/diary/studio-sampler/' + filename
    return {id: 'sampler/' + filename, label, src: urls[path + '.webp'], thumb: urls[path + '-thumb.webp']}
  })
}

const legacyStickerSamples = collection('sticker', ['雨天宅家','森林观察笔记','蕾丝与珠串','我的小书桌','旧书与花签','小幽灵烘焙店','月夜自然观察','压花转印'])
export const paperSamples = collection('paper', ['奶油书写纸','透页薄纸','复古牛皮纸','冷压水彩纸','雾蓝点阵纸','手风琴折页','长纤维和纸','蓝地装饰和纸'])
export const tapeSamples = collection('tape', ['植物图鉴','邮票与邮戳','黄铜门把手','古书装帧烫金','复古织物花藤','独立小花环','柔色和纸'])
const motifs = import.meta.glob<string>('../../../assets/diary/studio-stickers/*.svg', {
  eager: true, import: 'default', query: '?url&no-inline',
})
const illustratedStickers = [
  ['cloud','雨云','天气与星空'],['moon','月牙','天气与星空'],['star','星芒','天气与星空'],
  ['lemon','柠檬','食物与饮品'],['cup','热茶杯','食物与饮品'],['book','摊开的书','书桌文具'],['mush','红蘑菇','花草植物'],
  ['leaf','绿叶枝','花草植物'],['ghost','小幽灵','角色与表情'],['bow','粉色蝴蝶结','手工装饰'],
  ['lace','蕾丝边','手工装饰'],['pearls','珍珠链','手工装饰'],
].map(([key,label,group])=>{
  const src=motifs['../../../assets/diary/studio-stickers/'+key+'.svg']
  return {id:'motif/'+key,label,group,src,thumb:src}
})

export const singleStickers = [...illustratedStickers, ...collageStickers]
export const samplesById = new Map([...legacyStickerSamples, ...singleStickers, ...paperSamples, ...tapeSamples].map(item => [item.id, item]))

export const studioFonts: Record<string,string> = {
  '默认':'sans-serif','衬线':'serif','手写':'KaiTi, STKaiti, cursive',
  '文楷':'StudioWenKai','楷书':'StudioMaShan','行书':'StudioZhiMang',
  '快乐体':'StudioKuaiLe','黄油体':'StudioHuangYou',
  '仿宋':'FangSong, STFangsong, serif','宋体':'SimSun, Songti SC, serif','黑体':'SimHei, Heiti SC, sans-serif',
}

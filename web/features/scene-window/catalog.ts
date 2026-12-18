export const SCENES = [
  { id: 'forest', name: '森林营地', character: '小狗', description: '坐在火堆旁，和小狗聊聊。' },
  { id: 'ocean', name: '水彩海底', character: '小章鱼', description: '在海草和珊瑚之间，和小章鱼说说话。' },
  { id: 'lunar', name: '月面观星', character: '宇航员', description: '和宇航员一起，看看月面与星空。' }
] as const
export type SceneId = typeof SCENES[number]['id']

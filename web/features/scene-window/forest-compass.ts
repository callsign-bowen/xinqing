// Chinese adaptation of Donnellan et al. (2006), https://ipip.ori.org/MiniIPIPKey.htm
// Key N points toward emotional reactivity. The last scale has three reversed items.
export const traits = {
  E: {
    name: '外向性', poles: ['安静独处', '主动社交'],
    notes: ['你更喜欢先在一旁观察。聚会时，从一场一对一的交谈开始，可能更自在。',
      '你有时愿意带动气氛，有时也享受安静。回想一次舒服的聚会，当时有几个人？',
      '你常主动打开话题。下次聊天时，也可以邀请安静的朋友说说他们的想法。'],
  },
  A: {
    name: '宜人性', poles: ['关注自身', '共情他人'],
    notes: ['你习惯把注意力放在自己的事情上。朋友诉苦时，可以先问问对方想被倾听，还是想一起找办法。',
      '你会留意别人的感受，也会衡量自己有多少精力。答应帮忙前，给自己一点考虑时间。',
      '别人的喜怒哀乐容易牵动你。听完一段心事后，也留几分钟感受自己的心情。'],
  },
  C: {
    name: '尽责性', poles: ['随性灵活', '有条有理'],
    notes: ['你做事时更愿意留些弹性。遇到琐事堆积时，可以只挑一件最容易开始的。',
      '你有些事情喜欢提前安排，有些则愿意随机应变。试着为明天只定一个优先项。',
      '你喜欢把事情安排妥当。下次列计划时，不妨留一段没有安排的时间。'],
  },
  N: {
    name: '情绪敏感度', poles: ['相对平稳', '容易波动'],
    notes: ['你的心情通常比较平稳。偶尔停下来，看看最近有什么小事让你感到开心。',
      '有些事情会影响你的心情，有些很快就过去了。哪一种环境让你最容易放松？',
      '你容易觉察到心情的起伏。下一次情绪涌上来时，试着先用一个词说出此刻的感受。'],
  },
  I: {
    name: '开放性', poles: ['具体实际', '抽象想象'],
    notes: ['比起抽象概念，你可能更喜欢具体的例子。学新东西时，可以从一次动手尝试开始。',
      '你既会琢磨新点子，也会看它能否用到生活里。最近有什么想法值得试一试？',
      '你乐于在脑海中探索不同的可能。今天可以把一个有趣的念头画下来，或写进手账。'],
  },
} as const

export type Trait = keyof typeof traits
export const dimensions = Object.keys(traits) as Trait[]
export const questions: readonly [Trait, 1 | -1, string][] = [
  ['E', 1, '朋友聚在一起时，我常常是带动气氛的人。'],
  ['A', 1, '别人难过时，我很能体谅对方的感受。'],
  ['C', 1, '有家务要做时，我一般会马上动手。'],
  ['N', 1, '我的心情经常起起落落。'],
  ['I', 1, '我能在脑海里想象出很生动的画面。'],
  ['E', -1, '和别人待在一起时，我通常话不多。'],
  ['A', -1, '我对别人遇到的烦恼没什么兴趣。'],
  ['C', -1, '东西用完后，我经常忘记把它放回原处。'],
  ['N', -1, '大多数时候，我都感觉很放松。'],
  ['I', -1, '我很少对抽象的想法产生兴趣。'],
  ['E', 1, '聚会时，我会和许多不同的人聊天。'],
  ['A', 1, '身边人的情绪，我常常也能感同身受。'],
  ['C', 1, '我喜欢让生活中的事情井井有条。'],
  ['N', 1, '一点小事就容易让我心烦。'],
  ['I', -1, '理解抽象的概念对我来说有些吃力。'],
  ['E', -1, '集体活动中，我习惯待在不显眼的位置。'],
  ['A', -1, '我很少想去了解别人是怎样的人。'],
  ['C', -1, '我常常把手头的事情弄得一团乱。'],
  ['N', -1, '我很少感到心情低落。'],
  ['I', -1, '我觉得自己不太擅长发挥想象力。'],
]

export type CompassRecord = { answers: number[] } | { scores: number[] }
const validAnswer = (n: number) => Number.isInteger(n) && n >= 1 && n <= 5

export function parseCompass(json: string): CompassRecord | undefined {
  try {
    const data = JSON.parse(json)
    if (Array.isArray(data?.scores) && data.scores.length === dimensions.length &&
      data.scores.every((n: number) => Number.isInteger(n) && n >= 4 && n <= 20)) return { scores: data.scores }
    if (Array.isArray(data?.answers) && data.answers.length > 0 && data.answers.length <= questions.length &&
      data.answers.every(validAnswer)) return { answers: data.answers }
  } catch { /* Ignore a damaged record. */ }
}

export function scoreCompass(answers: number[]) {
  if (answers.length !== questions.length || !Array.from(answers).every(validAnswer)) throw new Error('请完成所有题目')
  return dimensions.map(key => questions.reduce((sum, [trait, direction], i) =>
    trait === key ? sum + (direction === 1 ? answers[i] : 6 - answers[i]) : sum, 0))
}

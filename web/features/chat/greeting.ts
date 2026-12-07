interface GreetingOptions {
  previous?: string | null
  random?: () => number
}

const MORNING = [
  // 温柔日常
  '早呀，新的一天开始啦。',
  '早上好，今天打算怎么度过？',
  '你来啦，清晨安。',
  '早安，不管忙不忙，都可以歇一小会儿。',
  // 极简安静
  '早，我在。',
  '清晨好。',
  '你来咯。',
  // 轻治愈
  '早安，不用急着赶路，慢慢来。',
  '清晨的时光，想随便聊聊也可以。',
  '早上好，希望今天能有一件让你轻松的小事。'
]

const NOON = [
  // 温柔日常
  '中午好呀，有没有好好吃饭？',
  '到午休的时候啦。',
  '午安，短暂歇一歇吧。',
  // 极简安静
  '午安。',
  '我在。',
  // 轻治愈
  '中午好，累了就放空一会儿。',
  '趁着午休，想唠两句也没关系。',
  '午间安，不用逼着自己一直紧绷着。'
]

const AFTERNOON = [
  // 温柔日常
  '下午好，今天过得还好吗？',
  '你来啦，午后时光。',
  '下午安。',
  // 极简安静
  '下午好。',
  '我陪着你。',
  // 轻治愈
  '下午好，如果觉得疲惫，可以在这里喘口气。',
  '午后慢慢的，想说什么都可以。',
  '下午安，琐碎的小事也可以和我说。'
]

const NIGHT = [
  // 温柔日常
  '晚上好，一天快要收尾啦。',
  '你来啦，夜里安。',
  '晚上好呀。',
  // 极简安静
  '晚上好。',
  '我在这儿。',
  // 轻治愈
  '晚上好，不用强迫自己说很多。',
  '夜色慢慢沉下来，想安静待着也可以。',
  '辛苦了一天，在这里可以卸下一点疲惫。'
]

function poolFor(date: Date): readonly string[] {
  const minute = date.getHours() * 60 + date.getMinutes()
  if (minute < 6 * 60) return NIGHT
  if (minute < 11 * 60 + 30) return MORNING
  if (minute < 14 * 60) return NOON
  if (minute < 18 * 60 + 30) return AFTERNOON
  return NIGHT
}

export function isCurrentGreeting(date: Date, text: string): boolean {
  return poolFor(date).includes(text)
}

export function greetingFor(date: Date, { previous, random = Math.random }: GreetingOptions = {}): string {
  const pool = poolFor(date)
  const candidates = pool.filter(line => line !== previous)
  return candidates[Math.floor(random() * candidates.length)]
}

import test from 'node:test'
import assert from 'node:assert/strict'
import { greetingFor, isCurrentGreeting } from './greeting.ts'

const at = (hour, minute = 0, second = 0) => new Date(2026, 10, 25, hour, minute, second)

test('以设备当地时间判定四个时段，交界分钟归入下一时段', () => {
  const cases = [
    [at(0), '晚上好，一天快要收尾啦。'],
    [at(5, 59, 59), '晚上好，一天快要收尾啦。'],
    [at(6), '早呀，新的一天开始啦。'],
    [at(11, 29, 59), '早呀，新的一天开始啦。'],
    [at(11, 30), '中午好呀，有没有好好吃饭？'],
    [at(13, 59, 59), '中午好呀，有没有好好吃饭？'],
    [at(14), '下午好，今天过得还好吗？'],
    [at(18, 29, 59), '下午好，今天过得还好吗？'],
    [at(18, 30), '晚上好，一天快要收尾啦。'],
    [at(23, 59, 59), '晚上好，一天快要收尾啦。']
  ]
  for (const [date, expected] of cases) {
    assert.equal(greetingFor(date, { random: () => 0 }), expected, date.toTimeString())
  }
})

test('每个时段可抽到该时段全部原句，跨时段的词条互不混用', () => {
  const periods = [
    [at(8), 10, '早上好，希望今天能有一件让你轻松的小事。'],
    [at(12), 8, '午间安，不用逼着自己一直紧绷着。'],
    [at(15), 8, '下午安，琐碎的小事也可以和我说。'],
    [at(21), 8, '辛苦了一天，在这里可以卸下一点疲惫。']
  ]
  const seen = new Set()
  for (const [date, count, last] of periods) {
    for (let index = 0; index < count; index++) {
      const line = greetingFor(date, { random: () => (index + 0.5) / count })
      assert.equal(isCurrentGreeting(date, line), true)
      assert.equal(seen.has(line), false, line)
      seen.add(line)
    }
    assert.equal(greetingFor(date, { random: () => 0.999 }), last)
  }
  assert.equal(seen.size, 34)
  assert.equal(isCurrentGreeting(at(12), '下午好。'), false)
  assert.equal(isCurrentGreeting(at(21), '晚上好，想说的时候就说。'), false)
})

test('连续开场跳过上次那一句，并允许它在之后再被抽中', () => {
  const date = at(12)
  const random = () => 0
  const first = greetingFor(date, { random })
  const second = greetingFor(date, { previous: first, random })
  assert.equal(first, '中午好呀，有没有好好吃饭？')
  assert.equal(second, '到午休的时候啦。')
  assert.equal(greetingFor(date, { previous: second, random }), first)
  assert.equal(greetingFor(at(15), { previous: first, random }), '下午好，今天过得还好吗？')
})

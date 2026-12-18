import test from 'node:test'
import assert from 'node:assert/strict'
import { meditationFrame } from './forest-chime.ts'
import { dimensions, parseCompass, questions, scoreCompass } from './forest-compass.ts'

test('按实际练习时间计算倒计时，吸气四秒、呼气六秒，不累积刷新延迟', () => {
  const frame = ms => meditationFrame(ms, 60000, 30)
  assert.equal(frame(0).time, '01:00')
  assert.equal(frame(0).expansion, 0)
  assert.equal(frame(3999).cue, '轻轻吸气')
  assert.equal(frame(4000).expansion, 1)
  assert.equal(frame(4000).cue, '慢慢呼气')
  assert.equal(frame(10000).expansion, 0)
  assert.equal(frame(10000).cue, '轻轻吸气')
  assert.equal(frame(59999).time, '00:01')
  assert.equal(frame(59999).done, false)
  assert.equal(frame(60000).done, true)
  assert.equal(frame(64000).time, '00:00')
})

test('间隔铃按已跨过的时间段触发，跳帧后仍能落在正确区间', () => {
  const frame = (ms, interval) => meditationFrame(ms, 600000, interval)
  assert.equal(frame(0, 60).time, '10:00')
  assert.equal(frame(29999, 30).bell, 0)
  assert.equal(frame(30124, 30).bell, 1)
  assert.equal(frame(59990, 30).bell, 1)
  assert.equal(frame(60000, 60).bell, 1)
  assert.equal(frame(121000, 60).bell, 2)
  assert.equal(frame(121000, 0).bell, 0)
})

test('Mini-IPIP 各维度独立计分，含 9 道正向题、11 道反向题', () => {
  const max = [5,5,5,5,5, 1,1,1,1,1, 5,5,5,5,1, 1,1,1,1,1]
  assert.equal(questions.length, 20)
  assert.deepEqual(dimensions, ['E', 'A', 'C', 'N', 'I'])
  assert.deepEqual(scoreCompass(max), [20,20,20,20,20])
  assert.deepEqual(scoreCompass(max.map(n => 6 - n)), [4,4,4,4,4])
  assert.deepEqual(scoreCompass(Array(20).fill(3)), [12,12,12,12,12])
  assert.deepEqual(scoreCompass(Array(20).fill(5)), [12,12,12,12,8])
  assert.deepEqual(scoreCompass([1,2,3,4,5, ...max.slice(5)]), [16,17,18,19,20])
})

test('未完成或越界不生成报告，损坏的本地存档不能进入答题或结果页', () => {
  assert.throws(() => scoreCompass([2]))
  assert.throws(() => scoreCompass(Array(20).fill(0)))
  assert.throws(() => scoreCompass(new Array(20)))
  for (const json of ['{', 'null', '{"answers":["1"]}', '{"answers":[1,2.5]}', '{"scores":[9,8,7,6,22]}', '{"scores":[9]}']) {
    assert.equal(parseCompass(json), undefined)
  }
  const draft = { answers: [5,1,4] }
  const complete = { scores: [4,20,14,12,9] }
  assert.deepEqual(parseCompass(JSON.stringify(draft)), draft)
  assert.deepEqual(parseCompass(JSON.stringify(complete)), complete)
})

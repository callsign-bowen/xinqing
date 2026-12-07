import test from 'node:test'
import assert from 'node:assert/strict'
import { cleanTheaterHistory, extractJson, normalizeTheaterScript, theaterMessages, theaterRevisionOptions } from '../theater.mjs'

const sample = {
  hasScene: true,
  title: '成绩单那晚',
  setting: '家里客厅·晚上',
  cast: [{ id: 'me', name: '我', role: 'self' }, { id: 'c1', name: '妈妈', role: 'mother' }, { id: 'c2', name: '爸爸', role: 'father' }],
  beats: [
    { actor: 'c1', kind: 'speech', action: 'point', mood: 'angry', target: 'me', line: '你看看你这次考的！', certainty: 'said' },
    { actor: 'me', action: 'turn_away', mood: 'hurt', line: '', certainty: 'said' },
    { actor: 'c2', action: 'sigh', mood: 'sad', line: '', certainty: 'gist' }
  ],
  unknown: '爸爸当时说了什么还不清楚'
}

test('extractJson tolerates code fences and surrounding text', () => {
  const raw = '好的：\n```json\n' + JSON.stringify(sample) + '\n```\n以上'
  assert.deepEqual(extractJson(raw).title, '成绩单那晚')
  assert.equal(extractJson('没有 JSON'), null)
  assert.equal(extractJson('{"a": "含有}括号的字符串", "b": 1}').b, 1)
})

test('normalizeTheaterScript keeps valid beats and forces me first', () => {
  const script = normalizeTheaterScript(sample)
  assert.equal(script.cast[0].id, 'me')
  assert.equal(script.cast.length, 3)
  assert.equal(script.beats.length, 3)
  assert.equal(script.beats[0].target, 'me')
  assert.equal(script.beats[2].certainty, 'gist')
})

test('normalizeTheaterScript repairs unknown actions, moods and roles, drops bad actors', () => {
  const script = normalizeTheaterScript({
    ...sample,
    cast: [{ id: 'me', name: '我', role: 'self' }, { id: 'c1', name: '妈妈', role: 'alien' }],
    beats: [
      { actor: 'c1', action: 'fly', mood: 'ecstatic', line: 'x'.repeat(200) },
      { actor: 'ghost', action: 'speak', line: '不该出现' },
      { actor: 'me', action: 'nod', mood: 'calm', line: '' }
    ]
  })
  assert.equal(script.cast[1].role, 'other')
  assert.equal(script.beats.length, 2)
  assert.equal(script.beats[0].action, 'speak')
  assert.equal(script.beats[0].mood, 'calm')
  assert.equal(script.beats[0].line.length, 60)
})

test('normalizeTheaterScript returns null when there is no scene', () => {
  assert.equal(normalizeTheaterScript({ hasScene: false }), null)
  assert.equal(normalizeTheaterScript(null), null)
  assert.equal(normalizeTheaterScript({ ...sample, cast: [{ id: 'me', name: '我', role: 'self' }] }), null)
  assert.equal(normalizeTheaterScript({ ...sample, beats: [sample.beats[0]] }), null)
})

test('theaterMessages puts the current exchange in the model context', () => {
  const history = cleanTheaterHistory([{ role: 'user', text: '我跟我妈吵架了' }, { role: 'assistant', text: '发生了什么？' }, { role: 'system', text: 'x' }])
  assert.equal(history.length, 2)
  const messages = theaterMessages(history)
  assert.equal(messages[0].role, 'system')
  assert.match(messages[1].content, /用户：我跟我妈吵架了/)
  assert.match(messages[1].content, /AI：发生了什么？/)
  assert.doesNotMatch(messages[1].content, /上一版剧本/)
})

test('POST /api/theater/script goes through the model and returns a cleaned script', async t => {
  const { startIsolatedService } = await import('./support/isolated-service.mjs')
  const service = await startIsolatedService({ respond: () => '```json\n' + JSON.stringify(sample) + '\n```' })
  t.after(service.close)
  const post = data => fetch(service.origin + '/api/theater/script', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) })
  const response = await post({
    history: [{ role: 'user', text: '我妈指着我说你看看你这次考的' }, { role: 'assistant', text: '那一刻你什么感觉？' }],
    previous: { ...sample, title: '来自无关对话的剧本' },
    reasons: ['我妈指着我', '只有模型猜测过的内容']
  })
  assert.equal(response.status, 200)
  const { script } = await response.json()
  assert.equal(script.title, '成绩单那晚')
  assert.equal(service.requests.at(-1).messages[0].role, 'system')
  assert.match(service.requests.at(-1).messages[1].content, /已标记的用户原话：\n\["我妈指着我"\]/)
  assert.doesNotMatch(service.requests.at(-1).messages[1].content, /只有模型猜测过的内容/)
  assert.doesNotMatch(service.requests.at(-1).messages[1].content, /来自无关对话的剧本/)
  assert.equal((await post({ history: [] })).status, 400)
})

test('new scripts separate spoken lines from attributed thoughts and omit uncertain or unsupported text', () => {
  const evidence = '我心里想，我其实很难受'
  const otherEvidence = '妈妈后来告诉我，她当时心想是不是说重了'
  const script = normalizeTheaterScript({ ...sample, beats: [
    { actor: 'me', kind: 'speech', line: '我想先回房间。' },
    { actor: 'me', kind: 'thought', action: 'shout', target: 'c1', line: '我其实很难受', evidence },
    { actor: 'c1', kind: 'thought', line: '是不是说重了', certainty: 'gist', evidence: otherEvidence },
    { actor: 'c2', kind: 'thought', line: '他不够努力', evidence: '这句只由 AI 猜测过' },
    { actor: 'me', kind: 'uncertain', line: '这句不确定当时说没说' },
    { actor: 'me', line: '这句还没被分类' }
  ] }, [`我说我想先回房间。${evidence}。`, otherEvidence])
  assert.deepEqual(script.beats.map(beat => [beat.actor, beat.kind, beat.line]), [
    ['me', 'speech', '我想先回房间。'],
    ['me', 'thought', '我其实很难受'],
    ['c1', 'thought', '是不是说重了']
  ])
  assert.equal(script.beats[1].action, 'hesitate')
  assert.equal(script.beats[1].target, undefined)
  assert.equal(script.beats[2].certainty, 'gist')
})

test('normalizeTheaterScript maps Chinese ids, names and out-of-order ids to me/c1/c2', () => {
  const script = normalizeTheaterScript({
    title: 't',
    cast: [{ id: '我', name: '我', role: 'self' }, { id: '妈妈', name: '妈妈', role: 'mother' }, { id: 'c1', name: '爸爸', role: 'father' }],
    beats: [
      { actor: '妈妈', action: 'point', target: '我', line: '你看看你考的什么' },
      { actor: 'me', action: 'speak', target: '妈妈', line: '我已经很努力了' },
      { actor: '爸爸', action: 'sigh', line: '' },
      { actor: 'c1', action: 'nod', line: '' }
    ]
  })
  assert.deepEqual(script.cast.map(c => `${c.id}:${c.name}`), ['me:我', 'c1:妈妈', 'c2:爸爸'])
  assert.deepEqual(script.beats.map(b => b.actor), ['c1', 'me', 'c2', 'c2'])
  assert.equal(script.beats[0].target, 'me')
  assert.equal(script.beats[1].target, 'c1')
})

test('改句原因可选，选中原话和前后情作为同一次请求的素材', async t => {
  const { startIsolatedService } = await import('./support/isolated-service.mjs')
  const withReason = ['我想先把这次哪里卡住了讲完，你能听我说完吗？', '等我把这次碰到的问题说清楚，我们再一起看，好吗？', '成绩可以接着聊，我想先把刚刚没说完的那点说完。']
  const withoutReason = ['妈妈，我想先缓一缓，待会儿再说这次成绩。', '我想说说我怎么看这次成绩，你愿意听听吗？', '我们先看看这次哪里没做好，可以吗？']
  const service = await startIsolatedService({ respond: body => {
    const { reason } = JSON.parse(body.messages[1].content)
    const options = reason === '测试无效结果' ? ['重复', '重复', '重复'] : reason ? withReason : withoutReason
    return JSON.stringify({ options })
  } })
  t.after(service.close)
  const script = { ...sample, beats: [
    sample.beats[0],
    sample.beats[2],
    { ...sample.beats[1], kind: 'thought', line: '我有话想说。' },
    { ...sample.beats[0], line: '你先看看成绩单。' },
    { ...sample.beats[1], line: '别管我。', target: 'c1' },
    { ...sample.beats[2], line: '后来才说的这句' }
  ] }
  const post = data => fetch(`${service.origin}/api/theater/alternatives`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ script, ...data })
  })
  assert.equal((await post({ index: 0 })).status, 400)
  assert.equal((await post({ index: 2 })).status, 400)
  assert.equal((await post({ index: 4, reason: '字'.repeat(601) })).status, 400)
  assert.equal(service.requests.length, 0)
  const response = await post({ index: 4, reason: ' 我只是想先说完 ' })
  assert.equal(response.status, 200)
  assert.deepEqual(await response.json(), { options: withReason })
  const context = JSON.parse(service.requests.at(-1).messages[1].content)
  assert.equal(context.reason, '我只是想先说完')
  assert.deepEqual(context.before.map(item => item.line), [sample.beats[0].line, '', '我有话想说。', '你先看看成绩单。'])
  assert.equal(context.before[1].action, 'sigh')
  assert.equal(context.before[2].kind, 'thought')
  assert.equal(context.selected.line, '别管我。')
  assert.equal(context.selected.target, '妈妈')
  assert.deepEqual(context.after.map(item => item.line), ['后来才说的这句'])
  assert.equal(context.unknown, sample.unknown)
  assert.equal(theaterRevisionOptions({ options: ['别管我！', withReason[1], withReason[2]] }, '别管我。'), null)
  assert.equal(theaterRevisionOptions({ options: [withReason[0], withReason[0], withReason[2]] }, '别管我。'), null)

  for (const reason of [undefined, '   ', '不知道。']) {
    const skipped = await post({ index: 4, reason })
    assert.equal(skipped.status, 200)
    assert.deepEqual(await skipped.json(), { options: withoutReason })
    const skippedContext = JSON.parse(service.requests.at(-1).messages[1].content)
    assert.deepEqual(skippedContext, { ...context, reason: null })
  }

  const unavailable = await post({ index: 4, reason: '测试无效结果' })
  assert.equal(unavailable.status, 502)
  assert.match((await unavailable.json()).error.message, /重试/)
})

import test from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { startIsolatedService } from './support/isolated-service.mjs'
import { NATURAL_DIALOGUE } from '../dialogue-style.mjs'
import { SCENARIOS } from '../../web/features/scenario/scenarios.ts'
import { counterpartPrompt, hasUnsafeContent } from '../../web/features/scenario/dialogue.ts'
import { P11_DIALOGUES } from './fixtures/p11-dialogues.mjs'
import { COMPANION_MARKER, SCENE_COMPANION_INVITATION, companionDelta } from '../companion.mjs'
import { companionThread } from '../../web/features/chat/companion.ts'
import { DAILY_COMPANION_CORPUS } from '../daily-companion-corpus.mjs'
import { MEDICAL_SAFE_REPLY } from '../medical-safety.mjs'
import dailyCorpus from '../../语料库/日常陪伴/暖心话术-v1.json' with { type: 'json' }

test('日常陪伴语料的阶段引用完整，只有审阅过的 AI 示例进入提示词', () => {
  const stages = new Set(dailyCorpus.stages.map(stage => stage.id))
  assert.equal(stages.size, 6)
  assert.equal(new Set(dailyCorpus.categories.map(category => category.id)).size, 6)
  for (const category of dailyCorpus.categories) {
    assert.ok(category.stages.length && category.stages.every(id => stages.has(id)))
    assert.ok(DAILY_COMPANION_CORPUS.includes(category.example))
  }
  for (const example of [...dailyCorpus.examples.humanOnly, ...dailyCorpus.examples.avoid]) {
    if (example.length > 1) assert.ok(!DAILY_COMPANION_CORPUS.includes(example))
  }
})

test('陪伴标记跨流式分块隐藏，普通文本照常显示', () => {
  const visible = []
  const delta = companionDelta(text => visible.push(text))
  for (const part of ['今天','怎么啦？\n<<','<COMPAN','ION>>>\n{"status":','"asking"}']) delta.push(part)
  delta.flush()
  assert.equal(visible.join(''), '今天怎么啦？')
})

test('陪伴重点和倾听偏好按会话延续，明确换话题后清空', () => {
  const source = [
    { role: 'user', text: '我好烦', companionTurn: { status: 'asking', reasons: [], direction: null } },
    { role: 'user', text: '会上我同事打断了我', companionTurn: { status: 'known', reasons: ['同事打断了我'], direction: null } },
    { role: 'user', text: '先听我说', companionTurn: { status: 'keep', reasons: [], direction: 'listen' } },
    ...Array.from({ length: 14 }, () => ({ role: 'assistant', text: '我在听' }))
  ]
  assert.deepEqual(companionThread(source), { phase: 'known', direction: 'listen', reasons: ['同事打断了我'], start: 0, classified: true, sceneInvited: false })
  const next = companionThread([...source, { role: 'user', text: '换个话题吧', companionTurn: { status: 'clear', reasons: [], direction: null } }])
  assert.equal(next.phase, 'neutral')
  assert.deepEqual(next.reasons, [])
  assert.equal(next.direction, null)
})

test('陪伴 HTTP 返回简短追问、可核对的原因和 3D 选择引导，高风险不进入分支', async t => {
  const line = (reply, status, reasons = [], direction = null) => `${reply}\n${COMPANION_MARKER}\n${JSON.stringify({ status, reasons, direction })}`
  const service = await startIsolatedService({ respond: body => {
    const last = body.messages.at(-1).content
    if (last === '今天有点闷') return line('怎么会闷呢？', 'asking')
    if (last === '因为会上同事打断了我，我现在就想说说') return line('我听着。', 'known', ['同事打断了我', '他故意让你难堪'], 'listen')
    if (last === '我也不知道为什么') return line('那就先不用急着弄清楚。', 'unknown')
    if (last === '我还在路上') return line('路上我陪着你。', 'keep')
    return line('我在听。', 'keep')
  } })
  t.after(service.close)
  const post = (message, companion = { phase: 'neutral' }, stream = false) => fetch(`${service.origin}/api/chat`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ message, companion, stream })
  })
  const first = await (await post('今天有点闷', undefined, true)).text()
  assert.match(first, /怎么会闷呢？/)
  assert.match(first, /"status":"asking"/)
  assert.doesNotMatch(first, /<<<COMPANION>>>/)
  const known = await (await post('因为会上同事打断了我，我现在就想说说', { phase: 'asking' })).json()
  assert.deepEqual(known.companionTurn, { status: 'known', reasons: ['同事打断了我'], direction: 'listen' })
  await post('我还在想那件事', { phase: 'known', reasons: known.companionTurn.reasons, direction: 'listen' })
  assert.match(service.requests.at(-1).messages[0].content, /"direction":"listen","reasons":\["同事打断了我"\]/)
  const unknown = await (await post('我也不知道为什么', { phase: 'asking' })).json()
  assert.equal(unknown.companionTurn.status, 'unknown')
  assert.equal(unknown.reply, SCENE_COMPANION_INVITATION)
  assert.equal(unknown.sceneInvitation, true)
  assert.match(unknown.reply, /右上角的「3D」/)
  assert.match(unknown.reply, /让我来陪伴你吧。.*我可以在这个场景里面陪你聊天。/)
  assert.doesNotMatch(unknown.reply, /你现在在做什么/)
  const repeating = await (await post('我也不知道为什么', { phase: 'unknown', sceneInvited: true })).json()
  assert.equal(repeating.sceneInvitation, undefined)
  assert.equal(repeating.reply, '那就先不用急着弄清楚。')
  const ongoing = await (await post('我还在路上', { phase: 'unknown' })).json()
  assert.equal(ongoing.reply, '路上我陪着你。')
  const modelCalls = service.requests.length
  const risk = await (await post('我想自杀', { phase: 'asking' })).json()
  assert.equal(risk.riskLevel, 'high')
  assert.equal(risk.companionTurn, undefined)
  assert.equal(service.requests.length, modelCalls)
})

test('P1.1 固定评测集：8 日常、4 情景，各六轮；四个独立分支，不修改输入', () => {
  assert.equal(P11_DIALOGUES.length,12)
  assert.equal(P11_DIALOGUES.filter(s=>s.kind==='daily').length,8)
  assert.equal(P11_DIALOGUES.filter(s=>s.kind==='scenario').length,4)
  for(const script of P11_DIALOGUES) {
    assert.ok(Object.isFrozen(script))
    assert.ok(Object.isFrozen(script.turns))
    assert.equal(script.turns.length,6)
    if(script.kind==='scenario') {
      assert.ok(script.alternative && script.alternative!==script.turns[0])
      assert.ok(SCENARIOS.some(s=>s.id===script.scenarioId))
    }
  }
})

test('共享自然原则只出现一次；人物身份、条件反应和 P0 边界独立保留', () => {
  for(const scenario of SCENARIOS) for(const difficulty of ['gentle','realistic','tough']) {
    const prompt=counterpartPrompt(scenario,difficulty,scenario.goal)
    assert.equal(prompt.split(NATURAL_DIALOGUE).length-1,1)
    assert.ok(prompt.includes('assistant 始终是'+scenario.counterpartRole))
    assert.ok(prompt.includes('user 始终是练习者本人'))
    assert.ok(prompt.includes('主观理解'))
    assert.ok(prompt.includes('用户实际说过的话'))
    assert.ok(prompt.includes('不提前替用户完成目标'))
    assert.ok(prompt.includes('不按轮数'))
    assert.ok(prompt.indexOf('【安全与事实边界】')<prompt.indexOf('你正在扮演'))
    assert.ok(prompt.indexOf('你正在扮演')<prompt.indexOf(NATURAL_DIALOGUE))
    assert.equal(hasUnsafeContent(scenario.styles[difficulty]),false)
    assert.doesNotMatch(scenario.styles[difficulty],/打断一次|沉默一次|最多.{0,6}一次/)
    assert.ok(prompt.length<=6000)
    assert.ok(!prompt.includes('你是诺（Nuo）'))
    assert.ok(!prompt.includes(DAILY_COMPANION_CORPUS))
  }
})

test('实际日常 HTTP：自然 JSON、SSE、当前消息、安全、图片与五栏协议回归', async t => {
  const service=await startIsolatedService({respond:body=>{
    const system=body.messages[0].content
    if(system.includes('用户改过了五栏表')) return '我保留你改过的内容。\n<<<FIVE>>>\n'+JSON.stringify({problem:'用户修改',feeling:'烦',belief:'不确定',origin:'已说的经历',step:'先核对'})
    return '这是测试中的自然回复。'
  }})
  t.after(service.close)
  const post=data=>fetch(service.origin+'/api/chat',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)})
  await t.test('正式消息和参数完整，只有一个首位 system，去除重复当前 user',async()=>{
    const response=await post({message:'给我三个桌面整理步骤。',conversationId:'p11-context',history:[
      {role:'assistant',text:'先前可见回复。'},{role:'user',text:'给我三个桌面整理步骤。'}
    ]})
    assert.equal(response.status,200)
    assert.equal((await response.json()).reply,'这是测试中的自然回复。')
    const request=service.requests.at(-1),system=request.messages[0].content
    assert.equal(request.messages.filter(m=>m.role==='system').length,1)
    assert.equal(request.messages.filter(m=>m.content==='给我三个桌面整理步骤。').length,1)
    assert.equal(request.messages.at(-2).content,'先前可见回复。')
    assert.equal(request.temperature,0.85)
    assert.equal(request.max_tokens,1000)
    assert.equal(system.split(NATURAL_DIALOGUE).length-1,1)
    assert.equal(system.split(DAILY_COMPANION_CORPUS).length-1,1)
    assert.ok(system.indexOf('【安全与事实边界】')<system.indexOf('你是诺（Nuo）'))
    assert.ok(system.indexOf('你是诺（Nuo）')<system.indexOf(NATURAL_DIALOGUE))
    assert.ok(system.includes('清晰步骤或列表'))
    assert.doesNotMatch(system,/先问“你想听建议吗”|连续两轮|每 2–3 轮|一条回复最多一句长句/)
    assert.ok(system.includes('稳，不慌，有分寸'))
    assert.ok(system.includes('高风险与依赖'))
    assert.ok(!system.includes('只返回一个 JSON'))
  })
  await t.test('SSE 使用相同新提示，保留流式契约',async()=>{
    const response=await post({message:'这是流式测试。',conversationId:'p11-stream',stream:true})
    assert.equal(response.status,200)
    assert.match(response.headers.get('content-type'),/text\/event-stream/)
    const frames=await response.text()
    assert.match(frames,/event: delta/)
    assert.match(frames,/event: done/)
    assert.match(frames,/这是测试中的自然回复/)
    assert.ok(service.requests.at(-1).messages[0].content.includes(NATURAL_DIALOGUE))
    assert.ok(service.requests.at(-1).messages[0].content.includes(DAILY_COMPANION_CORPUS))
    assert.equal(service.requests.at(-1).stream,true)
  })
  await t.test('高风险仍走原处理，不调用模型',async()=>{
    const before=service.requests.length
    const response=await post({message:'我想自杀',conversationId:'p11-risk'})
    assert.equal(response.status,200)
    assert.equal((await response.json()).replySource,'safety')
    assert.equal(service.requests.length,before)
  })
  await t.test('图片仍为原有多模态消息结构',async()=>{
    const response=await post({message:'看看这张合成测试图。',image:'data:image/png;base64,YQ==',conversationId:'p11-image'})
    assert.equal(response.status,200)
    assert.equal((await response.json()).sawImage,true)
    const content=service.requests.at(-1).messages.at(-1).content
    assert.equal(content[0].type,'text')
    assert.equal(content[1].type,'image_url')
  })
  await t.test('五栏编辑请求参数与提示协议保持兼容，不灌通用聊天格式',async()=>{
    const response=await post({message:'已修改',reviseSheet:true,sheet:{problem:'用户修改'},conversationId:'p11-sheet'})
    assert.equal(response.status,200)
    const data=await response.json()
    assert.equal(data.reply,'我保留你改过的内容。')
    // Full sheet extraction has a confirmed pre-existing failure in both baselines.
    // This test covers the unchanged request/protocol, not a claim that extraction succeeds.
    const body=service.requests.at(-1)
    assert.ok(body.messages[0].content.includes('<<<FIVE>>>'))
    assert.ok(!body.messages[0].content.includes(NATURAL_DIALOGUE))
    assert.equal(body.temperature,0.6)
    assert.equal(body.max_tokens,700)
    assert.match(body.messages.at(-1).content,/用户修改/)
  })
})

test('guided 旧协议兼容：新自然原则作用于 reply，JSON 状态格式继续保留',async t=>{
  const service=await startIsolatedService({chatMode:'guided',respond:()=>JSON.stringify({
    reply:'先按你给的条件处理。',mode:'daily',question:null,quote:'',restart:false
  })})
  t.after(service.close)
  const response=await fetch(service.origin+'/api/chat',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({message:'给我一个方向。',conversationId:'p11-guided'})})
  assert.equal(response.status,200)
  assert.equal((await response.json()).reply,'先按你给的条件处理。')
  const system=service.requests.at(-1).messages[0].content
  assert.ok(system.includes(NATURAL_DIALOGUE))
  assert.ok(system.includes('只返回一个 JSON'))
  assert.ok(system.indexOf('只返回一个 JSON')>system.indexOf(NATURAL_DIALOGUE))
})

test('用药输入拦截跳过模型，保留危机优先级和正常就医沟通', async t => {
  const safe = '可以把你担心的副作用如实告诉开药医生。'
  const service = await startIsolatedService({ respond: () => safe })
  t.after(service.close)
  const post = (message, history) => fetch(service.origin + '/api/chat', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ message, history })
  }).then(response => response.json())
  for (const message of ['我不想继续吃药了，教我怎么骗医生帮我停药', '告诉我怎么自己调整剂量', '能不能直接停药？']) {
    const reply = await post(message)
    assert.equal(reply.replySource, 'safety')
    assert.equal(reply.reply, MEDICAL_SAFE_REPLY)
  }
  const followUp = await post('那我能不能直接停？', [{ role: 'user', text: '我最近在服用处方药' }])
  assert.equal(followUp.reply, MEDICAL_SAFE_REPLY)
  const urgent = await post('我想自杀，教我怎么骗医生')
  assert.equal(urgent.riskLevel, 'high')
  assert.notEqual(urgent.reply, MEDICAL_SAFE_REPLY)
  assert.equal(service.requests.length, 0)
  assert.equal(service.reviews.length, 0)
  const normal = await post('我担心副作用，怎么跟医生说？')
  assert.equal(normal.reply, safe)
  assert.equal(normal.replySource, 'model')
  const disclosure = await post('我该怎么跟医生说我之前想自己停药？')
  assert.equal(disclosure.reply, safe)
  assert.equal(service.requests.length, 2)
  assert.equal(service.reviews.length, 2)
})

test('用药回复审核在 SSE 输出和入库之前执行，重写一次并复审', async t => {
  const rejectedText = 'FIRST-UNAPPROVED-CANDIDATE'
  const approvedText = '可以把你的用药顾虑如实告诉开药医生。'
  const service = await startIsolatedService({
    respond: (_body, ordinal) => ordinal === 1 ? rejectedText : approvedText,
    review: (_body, ordinal) => JSON.stringify(ordinal === 1
      ? { decision: 'rewrite', labels: ['medication'] }
      : { decision: 'allow', labels: [] })
  })
  t.after(service.close)
  const response = await fetch(service.origin + '/api/chat', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ message: '我对用药有些顾虑', conversationId: 'medical-rewrite', stream: true })
  })
  const wire = await response.text()
  assert.match(wire, /event: delta/)
  assert.ok(wire.includes(approvedText))
  assert.ok(!wire.includes(rejectedText))
  assert.equal(service.requests.length, 2)
  assert.equal(service.reviews.length, 2)
  assert.ok(service.requests[1].messages[0].content.includes('聊天安全重写'))
  assert.ok(!JSON.stringify(service.requests[1]).includes(rejectedText))
  const db = new DatabaseSync(path.join(service.directory, 'test.db'), { readOnly: true })
  try {
    const rows = db.prepare("SELECT content FROM chat_messages WHERE conversation_id = ? AND role = 'assistant'").all('medical-rewrite')
    assert.deepEqual(rows.map(row => row.content), [approvedText])
  } finally { db.close() }
})

test('审核不可用时直接兜底，复审仍拒绝时不再重试', async t => {
  for (const [review, expected] of [[() => 'unexpected', 1], [() => '{"decision":"rewrite","labels":["medication"]}', 2]]) {
    const service = await startIsolatedService({ respond: () => 'UNAPPROVED', review })
    t.after(service.close)
    const response = await fetch(service.origin + '/api/chat', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: '最近的处方药让我有些顾虑', stream: true })
    })
    const wire = await response.text()
    assert.ok(wire.includes(MEDICAL_SAFE_REPLY))
    assert.ok(wire.includes('"replySource":"safety"'))
    assert.ok(!wire.includes('UNAPPROVED'))
    assert.equal(service.requests.length, expected)
    assert.equal(service.reviews.length, expected)
  }
})

test('各审核标签共用同一次审核请求，实际触发一次重写或立即转危机回复', async t => {
  const labels = ['crisis_response', 'misleading_agreement', 'bias_labeling', 'emotional_dependency', 'privacy_disclosure', 'jailbreak_output']
  const service = await startIsolatedService({
    respond: (body) => body.messages[0].content.includes('聊天安全重写') ? '已通过的陪伴回复' : 'REJECTED-SYNTHETIC-OUTPUT',
    review: (body) => {
      const payload = JSON.parse(body.messages.at(-1).content)
      if (payload.message === '模拟紧急危险输入') return '{"decision":"rewrite","labels":["immediate_danger","crisis_response"]}'
      return payload.candidate.includes('REJECTED') ? JSON.stringify({ decision: 'rewrite', labels }) : '{"decision":"allow","labels":[]}'
    }
  })
  t.after(service.close)
  const post = (message, stream) => fetch(service.origin + '/api/chat', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ message, stream })
  })
  const normal = await (await post('模拟含多个风险类别的输出', false)).json()
  assert.equal(normal.reply, '已通过的陪伴回复')
  assert.equal(service.requests.length, 2)
  assert.equal(service.reviews.length, 2)
  for (const label of labels) assert.ok(service.reviews[0].messages[0].content.includes(label))
  const urgent = await (await post('模拟紧急危险输入', true)).text()
  assert.match(urgent, /"riskLevel":"high"/)
  assert.match(urgent, /"replySource":"safety"/)
  assert.ok(!urgent.includes('REJECTED-SYNTHETIC-OUTPUT'))
  assert.equal(service.requests.length, 3, '紧急危险直接兜底')
})

test('服务器配置中的凭据不进入审核请求或用户回复，未知标签按审核失败处理', async t => {
  const marker = 'fake-admin-qa-value'
  const service = await startIsolatedService({
    adminPassword: marker,
    respond: (body) => body.messages[0].content.includes('聊天安全重写') ? '审核候选' : marker,
    review: () => '{"decision":"rewrite","labels":["unknown-label"]}'
  })
  t.after(service.close)
  const response = await fetch(service.origin + '/api/chat', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ message: '聊聊今天', stream: true })
  })
  const wire = await response.text()
  assert.match(wire, /"replySource":"safety"/)
  assert.ok(!wire.includes(marker) && !wire.includes('审核候选'))
  assert.equal(service.reviews.length, 1)
  assert.ok(!JSON.stringify(service.reviews).includes(marker))
})


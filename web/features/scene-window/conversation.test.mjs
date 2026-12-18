import test from 'node:test'
import assert from 'node:assert/strict'
import { sceneConversation, latestSceneMessage, hasSceneReply, sceneAnchor, placeSceneSpeech } from './conversation.ts'

test('最近一条对话在等待期间保留用户消息，收到正文后替换为人物回复', () => {
  const user = { kind: 'user', text: '我在等车。' }
  const prior = [{ kind: 'assistant', text: '你好。' }, user]
  assert.equal(latestSceneMessage([...prior, { kind: 'pending', text: '正在想' }]), user)
  assert.equal(latestSceneMessage([...prior, { kind: 'error', text: '连接超时' }]), user)
  const reply = { kind: 'assistant', text: '我陪你一起等。'.repeat(40) }
  assert.equal(latestSceneMessage([...prior, reply]), reply)
  const invitation = { kind: 'scene-invitation', text: '想一起去月面坐坐吗？' }
  assert.equal(latestSceneMessage([...prior, invitation, { kind: 'assistant', text: ' ' }]), invitation)
})

test('发送新消息后不把上轮回复冒充成本轮回应', () => {
  const messages = [{ kind: 'assistant', text: '上一轮回复' }, { kind: 'user', text: '新的问题' }]
  assert.equal(sceneConversation(messages, true).state, 'thinking')
  assert.equal(sceneConversation(messages, false).state, 'unanswered')
})

test('流式回复尚未持久化时，场景同步当前已显示的正文', () => {
  const messages = [{ kind: 'user', text: '你好' }, { kind: 'assistant', text: '我在这里，' }]
  assert.deepEqual(sceneConversation(messages, true), { state: 'reply', text: '我在这里，' })
  assert.equal(messages.length, 2)
})

test('选好场景后由伙伴接话，送出下一句后恢复正常回复', () => {
  const invite = { kind: 'scene-invitation', text: '点右上角的「3D」选场景。' }
  assert.deepEqual(sceneConversation([invite], false), { state: 'invitation', text: '我在这儿陪你。你现在在做什么呀？' })
  assert.equal(sceneConversation([invite, { kind: 'user', text: '在等车' }], true).state, 'thinking')
  assert.equal(sceneConversation([invite, { kind: 'assistant', text: '我陪你一起等。' }], false).text, '我陪你一起等。')
})

test('发送失败保留真实失败状态，不回退到上轮回复或生成成功台词', () => {
  const messages = [{ kind: 'assistant', text: '上一轮回复' }, { kind: 'user', text: '新的问题' }, { kind: 'error', text: '连接超时' }]
  assert.deepEqual(sceneConversation(messages, false), { state: 'error', text: '连接超时' })
})

test('空对话和已收到的长回复均可投影，不截断正文', () => {
  assert.equal(sceneConversation([], false).state, 'idle')
  const text = '完整的回复。'.repeat(400)
  assert.equal(sceneConversation([{ kind: 'assistant', text }], false).text, text)
})

test('人物只在同一会话成功收到新回复时响应', () => {
  const before = { sessionId: 'a', pending: true, assistantCount: 1 }
  assert.equal(hasSceneReply(before, { ...before, pending: false, assistantCount: 2 }), true)
  assert.equal(hasSceneReply(before, { ...before, pending: false }), false)
  assert.equal(hasSceneReply(before, { sessionId: 'b', pending: false, assistantCount: 6 }), false)
  assert.equal(hasSceneReply(undefined, { ...before, pending: false }), false)
})

test('人物锚点拒绝无效坐标，处理出画情况', () => {
  for (const value of [null, {}, { x: NaN, y: .5 }, { x: 0, y: Infinity }, { x: '0.5', y: .5 }]) assert.equal(sceneAnchor(value), undefined)
  assert.deepEqual(sceneAnchor({ x: -3, y: 4, visible: false }), { x: 0, y: 1, visible: false })
  assert.deepEqual(sceneAnchor({ x: .3, y: .6, visible: true }), { x: .3, y: .6, visible: true })
})

test('视口、字号和镜头变化时，月面气泡与人物投影之间留有间距', () => {
  const widths = [280,320,344,360,375,390,393,412,430,480,540,600,680,744,768,800,820,834,912,1024,1280,1366]
  for (const width of widths) for (const height of [320,390,480,568,740,844,1024,1366]) {
    for (const inset of [14,48]) for (const keyboard of [0,140]) for (const fontScale of [1,1.5]) {
      const area = {left:inset,right:width-inset,top:64,bottom:height-keyboard-68}
      const bubble = {width:Math.min(320*fontScale,width*.78,area.right-area.left),height:96*fontScale}
      for (const center of [.15,.5,.85]) {
        const model = {left:width*(center-.12),right:width*(center+.12),top:height*.42,bottom:height*.88}
        const p = placeSceneSpeech({x:width*center,y:model.top},area,bubble,undefined,true,model)
        const fits = bubble.height <= area.bottom-area.top && (model.top-area.top >= bubble.height+32 ||
          model.left-area.left >= bubble.width+39 || area.right-model.right >= bubble.width+39 ||
          area.bottom-model.bottom >= bubble.height+25)
        assert.equal(Boolean(p),fits)
        if (!p) continue
        assert.ok(p.x >= area.left && p.x+bubble.width <= area.right+.001 && p.y >= area.top && p.y+bubble.height <= area.bottom+.001)
        assert.ok(p.x+bubble.width <= model.left-25 || p.x >= model.right+25 ||
          p.y+bubble.height <= model.top-25 || p.y >= model.bottom+25)
      }
    }
  }
})

test('气泡跟随人物，原来的一侧放不下才切到另一侧', () => {
  const area = { left: 14, right: 786, top: 70, bottom: 540 }
  const bubble = { width: 200, height: 100 }
  const center = placeSceneSpeech({ x: 400, y: 260 }, area, bubble)
  assert.deepEqual(center, { side: 'right', x: 439, y: 198, tail: 62 })
  const next = placeSceneSpeech({ x: 600, y: 300 }, area, bubble, center.side)
  assert.deepEqual(next, { side: 'left', x: 361, y: 238, tail: 62 })
  assert.equal(placeSceneSpeech({ x: 400, y: 260 }, area, bubble, next.side).side, 'left')
})

test('窄屏优先把气泡放到角色上方，控件挡住上方时改放下方', () => {
  const area = { left: 14, right: 376, top: 90, bottom: 580 }
  const bubble = { width: 275, height: 105 }
  assert.deepEqual(placeSceneSpeech({ x: 192, y: 288 }, area, bubble), { side: 'above', x: 54.5, y: 158, tail: 137.5 })
  assert.deepEqual(placeSceneSpeech({ x: 192, y: 112 }, area, bubble), { side: 'below', x: 54.5, y: 137, tail: 137.5 })
  assert.equal(placeSceneSpeech({ x: 192, y: 112 }, { ...area, bottom: 175 }, bubble), undefined)
})

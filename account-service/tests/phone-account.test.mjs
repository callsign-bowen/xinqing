import assert from 'node:assert/strict'
import test from 'node:test'
import { createPhoneChallenges, createSmsSender, normalizePhone } from '../phone-sms.mjs'
import { startIsolatedService } from './support/isolated-service.mjs'
import { applyRecords, projectRecords, reconcileRecords } from '../../web/kernel/account-record-sync.ts'

test('验证码需要当前挑战、只能用一次并会过期', async () => {
  let time = 10_000
  const sent = []
  const phone = normalizePhone('0086 199-0000-0001')
  assert.equal(phone, '+8619900000001')
  assert.equal(normalizePhone('+1 800 555 0199'), null)
  const codes = createPhoneChallenges({
    sendSms: async (...message) => sent.push(message),
    generateCode: () => '031729',
    now: () => time
  })
  const first = await codes.request(phone, 'fixture')
  assert.deepEqual(sent, [[phone, '031729']])
  assert.equal((await codes.request(phone, 'fixture')).status, 429)
  assert.equal(codes.verify(phone, 'other-challenge', '031729'), false)
  assert.equal(codes.verify(phone, first.challenge, '111111'), false)
  assert.equal(codes.verify(phone, first.challenge, '031729'), true)
  assert.equal(codes.verify(phone, first.challenge, '031729'), false)
  time += 61_000
  const second = await codes.request(phone, 'fixture')
  time += 5 * 60_000
  assert.equal(codes.verify(phone, second.challenge, '031729'), false)
  const third = await codes.request(phone, 'fixture')
  for (let i = 0; i < 5; i++) assert.equal(codes.verify(phone, third.challenge, '111111'), false)
  assert.equal(codes.verify(phone, third.challenge, '031729'), false)
})

test('腾讯云适配器传递国内短信格式、模板参数并检查发送结果', async () => {
  const env = {
    TENCENT_SMS_SECRET_ID: 'fixture-id', TENCENT_SMS_SECRET_KEY: 'fixture-secret', TENCENT_SMS_APP_ID: '123',
    TENCENT_SMS_SIGN: '测试', TENCENT_SMS_TEMPLATE_ID: '456', TENCENT_SMS_TEMPLATE_MINUTES: '1'
  }
  const sender = createSmsSender(env, async (url, request) => {
    assert.equal(url, 'https://sms.tencentcloudapi.com/')
    assert.equal(request.headers['X-TC-Version'], '2021-01-11')
    assert.match(request.headers.Authorization, /SignedHeaders=content-type;host, Signature=[a-f0-9]{64}$/)
    assert.deepEqual(JSON.parse(request.body), {
      PhoneNumberSet: ['+8619900000001'], SmsSdkAppId: '123', SignName: '测试',
      TemplateId: '456', TemplateParamSet: ['031729', '5']
    })
    return Response.json({ Response: { SendStatusSet: [{ Code: 'Ok' }] } })
  })
  await sender('+8619900000001', '031729')
  const rejected = createSmsSender(env, async () => Response.json({ Response: { SendStatusSet: [{ Code: 'Failed' }] } }))
  await assert.rejects(rejected('+8619900000001', '031729'))
})

test('手机号会话保存完整日记和聊天，同账号可读取，另一账号不可读取', async t => {
  const code = '031729'
  const service = await startIsolatedService({ phoneCode: code })
  t.after(service.close)
  function makeClient() {
    let cookie = ''
    return async (route, method = 'GET', data) => {
      const response = await fetch(service.origin + '/api/auth/' + route, {
        method,
        headers: { ...(cookie ? { Cookie: cookie } : {}), ...(data ? { 'Content-Type': 'application/json' } : {}) },
        ...(data ? { body: JSON.stringify(data) } : {})
      })
      const session = response.headers.get('set-cookie')
      if (session) {
        assert.match(session, /HttpOnly; Path=\/api; SameSite=Lax/)
        cookie = session.split(';')[0]
      }
      return { status: response.status, data: await response.json() }
    }
  }
  async function login(client, phone) {
    const requested = await client('phone/request', 'POST', { phone })
    assert.equal(requested.status, 200)
    assert.equal('code' in requested.data, false)
    const challenge = requested.data.challenge
    assert.equal((await client('phone/verify', 'POST', { phone, challenge, code: '000000' })).status, 401)
    const verified = await client('phone/verify', 'POST', { phone, challenge, code })
    assert.equal(verified.status, 200)
    assert.equal((await client('phone/verify', 'POST', { phone, challenge, code })).status, 401)
    return verified.data
  }

  const firstClient = makeClient()
  const phone = '19900000001'
  const first = await login(firstClient, phone)
  assert.equal(first.phoneMasked, '199****0001')
  assert.equal((await firstClient('me')).data.id, first.id)
  const diaries = `records?account=${first.id}&kind=diaries`
  const chats = `records?account=${first.id}&kind=chats`
  const readDiary = diaries + '&id=old-1'
  const diary = {
    id: 'old-1', day: '2025-09-01', text: '之前已经记下的日记', emotion: '平静', source: 'home',
    mascotId: 'cat', moodPosition: 44, images: Array.from({ length: 5 }, () => 'data:image/png;base64,AA==')
  }
  const chat = {
    backendId: 'historic-chat', createdAt: 17,
    messages: Array.from({ length: 35 }, (_, i) => ({ text: `第 ${i + 1} 句`, time: i, role: i % 2 === 0 ? 'user' : 'assistant' }))
  }
  const saved = await firstClient(readDiary, 'PUT', { base: null, data: diary })
  assert.equal(saved.status, 200)
  assert.deepEqual(await firstClient(readDiary, 'PUT', { base: null, data: diary }), saved)
  assert.equal((await firstClient(chats + '&id=historic-chat', 'PUT', { base: null, data: chat })).status, 200)

  const secondDevice = makeClient()
  const second = await secondDevice('me')
  assert.equal(second.status, 401)
  // Same phone resolves to the same SQLite identity after subsequent verification.
  // Use a second independent SQLite-backed session via the phone store, since fresh SMS has a cooldown.
  const database = await import('node:sqlite')
  const db = new database.DatabaseSync(service.directory + '/test.db')
  try {
    const { createAccountRecords } = await import('../account-records.mjs')
    const accountStore = createAccountRecords(db)
    const firstInternalId = accountStore.phoneUser('+86' + phone)
    assert.deepEqual(accountStore.publicAccount(firstInternalId), first)
    assert.equal(db.prepare('SELECT count(*) AS count FROM account_identities').get().count, 1)
    assert.deepEqual(accountStore.read(firstInternalId, 'diaries', 'old-1').data, diary)
    assert.deepEqual(accountStore.read(firstInternalId, 'chats', 'historic-chat').data, chat)
  } finally {
    db.close()
  }

  const other = await login(secondDevice, '19900000002')
  assert.notEqual(other.id, first.id)
  assert.equal((await secondDevice(readDiary)).status, 401)
  assert.deepEqual((await secondDevice(`records?account=${other.id}&kind=diaries`)).data.records, [])
  assert.equal((await firstClient(readDiary, 'PUT', { base: 'outdated', data: { ...diary, text: '新版本' } })).status, 409)
  assert.equal((await firstClient(readDiary, 'PUT', { base: saved.data.revision, data: null })).status, 200)
  assert.deepEqual((await firstClient(readDiary)).data.data, null)
  assert.equal((await firstClient(`logout?account=${first.id}`, 'POST', {})).status, 200)
  assert.equal((await firstClient(chats)).status, 401)
})

test('本地旧记录导入可重试，归档聊天沿用同一个同步 ID', async () => {
  const saved = new Map()
  let revision = 0
  let offline = true
  const api = {
    async list() {
      if (offline) throw new Error('offline')
      return [...saved].map(([id, row]) => ({ id, revision: row.revision, deleted: row.data === null }))
    },
    async read(id) { return saved.get(id) },
    async put(id, base, data) {
      const current = saved.get(id)
      if (current && JSON.stringify(current.data) === JSON.stringify(data)) return current
      if ((current?.revision ?? null) !== base) return null
      const updated = { data, revision: String(++revision) }
      saved.set(id, updated)
      return updated
    }
  }
  const session = {
    id: 'nuo-main', backendId: 'conversation-1', createdAt: 7,
    messages: [{ role: 'user', text: '之前的原话' }, { role: 'assistant', text: '之前的回复' }]
  }
  const raw = JSON.stringify({ sessions: [session], activeId: session.id })
  const local = projectRecords('chats', raw)
  await assert.rejects(reconcileRecords('chats', local, {}, api), /offline/)
  offline = false
  const first = await reconcileRecords('chats', local, {}, api)
  const again = await reconcileRecords('chats', local, {}, api)
  assert.deepEqual(again.baseline, first.baseline)
  const secondDevice = await reconcileRecords('chats', new Map(), {}, api)
  const downloaded = JSON.parse(applyRecords('chats', null, secondDevice.records))
  assert.deepEqual(downloaded.sessions[0].messages, session.messages)
  assert.equal(downloaded.sessions[0].backendId, session.backendId)

  const archived = projectRecords('chats', JSON.stringify({ sessions: [{ ...session, id: 's_archived', title: '已归档' }] }))
  await reconcileRecords('chats', archived, first.baseline, api)
  assert.deepEqual([...saved.keys()], ['conversation-1'])
  const changedOnAnotherDevice = projectRecords('chats', JSON.stringify({ sessions: [{ ...session, title: '另一份编辑' }] }))
  const conflict = await reconcileRecords('chats', changedOnAnotherDevice, first.baseline, api)
  assert.equal(conflict.records.size, 2)
  assert.deepEqual(new Set([...conflict.records.values()].map(row => row.title)), new Set(['已归档', '另一份编辑']))
})

import assert from 'node:assert/strict'
import { scryptSync } from 'node:crypto'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { writeAccountBackup } from '../db-backup.mjs'
import { savedChatId } from '../record-shapes.mjs'
import { startIsolatedService } from './support/isolated-service.mjs'

function client(origin, cookie = '') {
  return {
    get cookie() { return cookie },
    async request(route, { method = 'GET', body, headers = {} } = {}) {
      const response = await fetch(origin + '/api/auth/' + route, {
        method, headers: {
          ...(cookie ? { Cookie: cookie } : {}),
          ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
          ...headers
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) })
      })
      const session = response.headers.get('set-cookie')
      if (session) cookie = session.split(';')[0]
      return { status: response.status, data: await response.json(), session }
    }
  }
}

const password = 'Test-only-2026'
const credentials = (accountName) => ({ accountName, password, confirmPassword: password })
const post = (body) => ({ method: 'POST', body })
const put = (data, base = null) => ({ method: 'PUT', body: { base, data } })

test('旧用户名和旧会话都恢复同一个账号，导入历史且保留删除记录与账号隔离', async t => {
  const service = await startIsolatedService()
  t.after(service.close)
  const oldUser = '营地旧账号'
  const oldToken = 'a'.repeat(64)
  const diaryPhoto = 'data:image/png;base64,AA=='
  const chat = { id: 'saved-chat', createdAt: 12, messages: [{ role: 'user', text: '旧对话和原图', image: diaryPhoto }] }
  const db = new DatabaseSync(path.join(service.directory, 'test.db'))
  const salt = 'f'.repeat(32)
  const passwordHash = scryptSync(password, salt, 32).toString('hex')
  const insertUser = db.prepare('INSERT INTO users(username, username_lower, salt, password_hash, created_at) VALUES (?, ?, ?, ?, ?)')
  const userId = insertUser.run(oldUser, oldUser, salt, passwordHash, 1).lastInsertRowid
  const otherId = insertUser.run('第二个旧账号', '第二个旧账号', salt, passwordHash, 1).lastInsertRowid
  db.prepare('INSERT INTO sessions(token, user_id, expires_at) VALUES (?, ?, ?)').run(oldToken, userId, Date.now() + 60_000)
  db.prepare('INSERT INTO emotions(user_id, client_id, day, emotion, text, image) VALUES (?, ?, ?, ?, ?, ?)')
    .run(userId, '571', '2026-10-01', '平静', '旧版日记', diaryPhoto)
  db.prepare('INSERT INTO user_state(user_id, payload) VALUES (?, ?)').run(userId, JSON.stringify({
    nuo_chat_sessions: JSON.stringify({ sessions: [chat] }), nuo_comfort_letter: '旧版的信'
  }))
  db.prepare('INSERT INTO chat_messages(user_id, conversation_id, role, content, created_at) VALUES (?, ?, ?, ?, ?)')
    .run(otherId, 'earlier-chat', 'user', '服务器仍保存的旧对话', 24)
  db.close()

  const legacy = client(service.origin)
  assert.equal((await legacy.request('login', post({ username: oldUser, password: 'wrong-password', legacy: true }))).status, 401)
  const signedIn = await legacy.request('login', post({ username: oldUser, password, legacy: true }))
  assert.equal(signedIn.status, 200)
  assert.equal(signedIn.data.accountName, oldUser)
  assert.match(signedIn.session, /HttpOnly/)
  const { id } = signedIn.data
  const diaries = `records?account=${id}&kind=diaries`
  const chats = `records?account=${id}&kind=chats`
  const first = await legacy.request(diaries)
  assert.equal(first.data.records[0].id, '571')
  const diary = (await legacy.request(diaries + '&id=571')).data.data
  assert.deepEqual({ day: diary.day, text: diary.text, images: diary.images }, { day: '2026-10-01', text: '旧版日记', images: [diaryPhoto] })
  assert.deepEqual((await legacy.request(chats + '&id=' + savedChatId(chat))).data.data.messages, chat.messages)
  assert.equal((await legacy.request(chats)).data.records[0].id, savedChatId(chat))
  assert.deepEqual((await legacy.request(chats + '&id=' + savedChatId(chat))).data.data.messages, chat.messages)
  assert.equal((await legacy.request(`vault?account=${id}`)).data.nuo_comfort_letter, '旧版的信')

  const returning = client(service.origin)
  assert.deepEqual((await returning.request('me', { headers: { Authorization: 'Bearer ' + oldToken } })).data, { username: oldUser })
  assert.deepEqual((await returning.request('me?resume=1', { headers: { Authorization: 'Bearer ' + oldToken } })).data, signedIn.data)
  assert.deepEqual((await returning.request('me?resume=1')).data, signedIn.data)
  assert.equal((await client(service.origin).request('me', { headers: { Authorization: 'Bearer ' + oldToken } })).status, 401)
  assert.equal((await returning.request(diaries + '&id=571', put(null, first.data.records[0].revision))).status, 200)
  assert.equal((await legacy.request(diaries)).data.records[0].deleted, true)

  const other = client(service.origin)
  const second = await other.request('login', post({ username: '第二个旧账号', password, legacy: true }))
  assert.equal((await other.request(diaries)).status, 401)
  assert.equal((await other.request(`vault?account=${id}`)).status, 401)
  const otherChats = `records?account=${second.data.id}&kind=chats`
  const entries = (await other.request(otherChats)).data.records
  assert.equal(entries.length, 1)
  assert.equal((await other.request(otherChats + '&id=' + entries[0].id)).data.data.messages[0].text, '服务器仍保存的旧对话')
})

test('并发注册同一数字账号只创建一条身份，默认暂停短信注册', async t => {
  const service = await startIsolatedService()
  t.after(service.close)
  const first = client(service.origin)
  const second = client(service.origin)
  const results = await Promise.all([
    first.request('register', post(credentials('12345'))),
    second.request('register', post(credentials('12345')))
  ])
  assert.deepEqual(results.map(result => result.status).sort(), [200, 409])
  assert.equal((await first.request('phone/request', post({ phone: '19900000001' }))).status, 410)
  const db = new DatabaseSync(path.join(service.directory, 'test.db'), { readOnly: true })
  try {
    assert.equal(db.prepare("SELECT count(*) AS count FROM account_identities WHERE provider = 'numeric'").get().count, 1)
    assert.equal(db.prepare('SELECT count(*) AS count FROM users').get().count, 1)
  } finally { db.close() }
})

test('SQLite 注册、登录、跨设备恢复和备份', async t => {
  const service = await startIsolatedService()
  t.after(service.close)
  const firstDevice = client(service.origin)
  const body = credentials('0012345')
  assert.equal((await firstDevice.request('register', post(credentials('12abc')))).status, 400)
  assert.equal((await firstDevice.request('register', post({ ...body, confirmPassword: 'different' }))).status, 400)
  assert.equal((await firstDevice.request('register', { ...post(body), headers: { 'Sec-Fetch-Site': 'cross-site' } })).status, 403)

  const registered = await firstDevice.request('register', post(body))
  assert.equal(registered.status, 200)
  assert.deepEqual(Object.keys(registered.data).sort(), ['accountName', 'id'])
  const identity = registered.data
  assert.equal(identity.accountName, '0012345')
  assert.match(registered.session, /HttpOnly; Path=\/api; SameSite=Lax; Max-Age=31536000/)
  assert.equal((await firstDevice.request('register', post(body))).status, 409)
  assert.equal((await firstDevice.request('login', post({ ...body, password: 'wrong-password' }))).status, 401)
  const reopened = client(service.origin, firstDevice.cookie)
  assert.deepEqual((await reopened.request('me')).data, identity)

  const diary = {
    id: 'diary-1', day: '2026-11-25', emotion: '开心', source: 'home', text: '测试日记',
    images: ['data:image/png;base64,AA=='],
    weather: {
      day: '2026-11-25', code: 61, temperature: 22, isDay: 1, kind: 'current',
      source: 'open-meteo', observedAt: '2026-11-25T17:00', retrievedAt: '2026-11-25T09:05:00Z'
    }
  }
  const chat = { backendId: 'chat-1', createdAt: 1, messages: Array.from({ length: 30 }, (_, time) => ({
    role: time % 2 ? 'assistant' : 'user', text: `测试消息 ${time}`, time
  })) }
  const diaryUrl = `records?account=${identity.id}&kind=diaries&id=diary-1`
  const chatUrl = `records?account=${identity.id}&kind=chats&id=chat-1`
  assert.equal((await firstDevice.request(diaryUrl, put(diary))).status, 200)
  assert.equal((await firstDevice.request(chatUrl, put(chat))).status, 200)
  assert.equal((await firstDevice.request(`logout?account=${identity.id}`, post({}))).status, 200)
  assert.equal((await reopened.request('me')).status, 401)

  const secondDevice = client(service.origin)
  assert.equal((await secondDevice.request('me')).status, 401)
  assert.deepEqual((await secondDevice.request('login', post({ accountName: body.accountName, password }))).data, identity)
  assert.deepEqual((await secondDevice.request(chatUrl)).data.data, chat)
  assert.deepEqual((await secondDevice.request(diaryUrl)).data.data, diary)
  const other = client(service.origin)
  const otherAccount = await other.request('register', post(credentials('12345')))
  assert.notEqual(otherAccount.data.id, identity.id)
  assert.equal((await other.request(chatUrl)).status, 401)
  assert.deepEqual((await other.request(`records?account=${otherAccount.data.id}&kind=diaries`)).data.records, [])

  const live = new DatabaseSync(path.join(service.directory, 'test.db'))
  const backupDirectory = path.join(service.directory, 'backups')
  let snapshot
  try {
    const saved = live.prepare(`
      SELECT u.salt, u.password_hash FROM users u JOIN account_identities i ON u.id = i.user_id
      WHERE i.provider = 'numeric' ORDER BY i.account_name
    `).all()
    assert.equal(saved.length, 2)
    assert(saved.every(row => /^scrypt-v1:[a-f0-9]{64}$/.test(row.password_hash)))
    assert.notEqual(saved[0].salt, saved[1].salt)
    assert.notEqual(saved[0].password_hash, saved[1].password_hash)
    assert.equal(service.requests.length, 0)
    const storedTokens = live.prepare('SELECT token FROM sessions').all()
    assert.equal(storedTokens.length, 2)
    assert(storedTokens.every(row => /^sha256:[a-f0-9]{64}$/.test(row.token)))
    const digestClient = client(service.origin)
    assert.equal((await digestClient.request('me', { headers: { Authorization: 'Bearer ' + storedTokens[0].token } })).status, 401)
    live.prepare('UPDATE sessions SET expires_at = ?').run(Date.now() + 12 * 60 * 60 * 1000)
    const renewed = await secondDevice.request('me')
    assert.deepEqual(renewed.data, identity)
    assert.match(renewed.session, /Max-Age=31536000/)
    snapshot = await writeAccountBackup(live, backupDirectory)
    assert.equal(await writeAccountBackup(live, backupDirectory), snapshot)
  } finally {
    live.close()
  }
  const restored = new DatabaseSync(snapshot, { readOnly: true })
  try {
    const saved = restored.prepare(`
      SELECT kind, payload FROM account_records r JOIN account_identities i ON i.user_id = r.user_id
      WHERE i.provider = 'numeric' AND i.subject = ?
    `).all(identity.id)
    assert.deepEqual(Object.fromEntries(saved.map(row => [row.kind, JSON.parse(row.payload)])), { diaries: diary, chats: chat })
    assert.equal(restored.prepare('SELECT count(*) AS count FROM sessions').get().count, 0)
  } finally {
    restored.close()
  }
})

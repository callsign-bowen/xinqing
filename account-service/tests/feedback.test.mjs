import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { test } from 'node:test'
import { startIsolatedService } from './support/isolated-service.mjs'

const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jHuoAAAAASUVORK5CYII='
const screenshot = `data:image/png;base64,${png}`

function post(origin, route, body, headers = {}) {
  return fetch(origin + route, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body)
  })
}

test('游客可提交文字和截图，后台登录后可查看，重试保留同一条 SQLite 记录', async (t) => {
  const password = 'isolated-admin-feedback-test'
  const { origin, directory, close } = await startIsolatedService({ adminPassword: password })
  t.after(close)
  const body = { requestId: randomBytes(16).toString('hex'), message: '  首页截图和说明\n第二行 <b>原文</b>  ', screenshots: [screenshot, screenshot] }
  const sent = await post(origin, '/api/feedback', body)
  assert.equal(sent.status, 201)
  const { id } = await sent.json()
  const replay = await post(origin, '/api/feedback', body)
  assert.equal((await replay.json()).id, id)

  const inboxPath = '/api/admin/feedback'
  const imagePath = `${inboxPath}/${id}/screenshots/1`
  assert.equal((await fetch(origin + inboxPath)).status, 401)
  assert.equal((await fetch(origin + imagePath)).status, 401)
  const admin = await post(origin, '/api/admin/login', { password })
  assert.equal(admin.status, 200)
  const headers = { Cookie: admin.headers.get('set-cookie').split(';')[0] }
  const response = await fetch(origin + inboxPath, { headers })
  assert.equal(response.status, 200)
  const inbox = await response.json()
  assert.equal(inbox.items.length, 1)
  assert.equal(inbox.items[0].message, body.message.trim())
  assert.equal(inbox.items[0].screenshotCount, 2)
  assert.equal(inbox.nextBefore, null)
  assert.deepEqual((await (await fetch(origin + inboxPath + '?before=' + id, { headers })).json()).items, [])
  const image = await fetch(origin + imagePath, { headers })
  assert.equal(image.headers.get('content-type'), 'image/png')
  assert.equal(image.headers.get('cache-control'), 'no-store')
  assert.deepEqual(Buffer.from(await image.arrayBuffer()), Buffer.from(png, 'base64'))

  const db = new DatabaseSync(path.join(directory, 'test.db'), { readOnly: true })
  try {
    assert.equal(db.prepare('SELECT count(*) AS total FROM feedback').get().total, 1)
    assert.equal(db.prepare('SELECT count(*) AS total FROM feedback_screenshots').get().total, 2)
  } finally {
    db.close()
  }
})

test('支持纯文字反馈，拒绝空白说明、伪装截图和跨站提交', async (t) => {
  const { origin, close } = await startIsolatedService()
  t.after(close)
  const body = { requestId: randomBytes(16).toString('hex'), message: '只是文字', screenshots: [] }
  assert.equal((await post(origin, '/api/feedback', { ...body, message: '  ' })).status, 400)
  assert.equal((await post(origin, '/api/feedback', { ...body, screenshots: [screenshot, 'data:image/png;base64,PGgxPk5vdCBhbiBpbWFnZTwvaDE+'] })).status, 400)
  assert.equal((await post(origin, '/api/feedback', { ...body, screenshots: Array(4).fill(screenshot) })).status, 400)
  assert.equal((await post(origin, '/api/feedback', body, { 'Sec-Fetch-Site': 'cross-site' })).status, 403)
  assert.equal((await post(origin, '/api/feedback', body)).status, 201)
  assert.equal((await post(origin, '/api/admin/login', { password: 'any' })).status, 503)
})

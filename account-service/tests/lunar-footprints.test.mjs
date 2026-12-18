import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { startIsolatedService } from './support/isolated-service.mjs'
import { createLunarFootprintStore } from '../lunar-footprints.mjs'

test('月球足迹按账号保存，其他人的足迹每次随机取最多十条', async t => {
  const service = await startIsolatedService()
  t.after(service.close)

  function client() {
    let cookie
    return async function request(path, body) {
      const headers = cookie ? { Cookie: cookie } : {}
      if (body) headers['Content-Type'] = 'application/json'
      const response = await fetch(service.origin + '/api/' + path, {
        method: body ? 'POST' : 'GET', headers, body: body && JSON.stringify(body),
      })
      const session = response.headers.get('set-cookie')
      if (session) cookie = session.split(';')[0]
      return { status: response.status, data: await response.json() }
    }
  }

  const path = 'lunar/footprints'
  const a = client()
  const b = client()
  assert.equal((await a(path)).status, 401)
  for (const [request, accountName] of [[a, '813720'], [b, '813721']]) {
    const password = 'Lunar-test-only-2026'
    const registered = await request('auth/register', { accountName, password, confirmPassword: password })
    assert.equal(registered.status, 200)
  }
  const sample = { requestId: randomBytes(16).toString('hex'), area: 'hub', x: -2.6, y: 1.7, z: 5.3, note: '  看到了地球  ' }
  assert.equal((await a(path, { ...sample, area: 'unknown' })).status, 400)
  assert.equal((await a(path, { ...sample, note: '  ' })).status, 400)
  assert.equal((await a(path, sample)).status, 200)
  assert.equal((await a(path, sample)).status, 200)
  const { own, others } = (await a(path)).data
  assert.deepEqual(others, [])
  assert.equal(own.length, 1)
  assert.deepEqual(own[0], { id: own[0].id, area: 'hub', x: -2.6, y: 1.7, z: 5.3, note: '看到了地球' })
  const otherView = (await b(path)).data
  assert.deepEqual(otherView.own, [])
  assert.deepEqual(otherView.others, [{ id: own[0].id, area: 'hub', x: -2.6, y: 1.7, z: 5.3 }])
  for (const scene of ['forest', 'ocean']) {
    const saved = await a(path, { ...sample, scene, area: 'surface', note: scene, requestId: randomBytes(16).toString('hex') })
    assert.equal(saved.status, 200)
    const listed = await a(path + '?scene=' + scene)
    assert.deepEqual(listed.data.own.map(item => item.note), [scene])
    assert.equal((await b(path + '?scene=' + scene)).data.others[0].id, saved.data.marker.id)
  }
  assert.deepEqual((await a(path)).data.own, own)
  const card = `${path}/${own[0].id}`
  assert.equal((await b(card)).data.note, null)
  assert.equal((await b(card + '/publish', {})).status, 404)
  assert.equal((await a(card + '/publish', {})).data.published, true)
  assert.deepEqual((await b(card)).data, { id: own[0].id, mine: false, published: true, note: '看到了地球' })
  assert.equal((await b(card + '/comments', { requestId: randomBytes(16).toString('hex'), note: '访客补充' })).status, 404)
  assert.equal((await a(card + '/read', { throughId: 1 })).status, 404)

  for (let i = 0; i < 14; i++) {
    const note = { ...sample, area: 'surface', x: i, requestId: randomBytes(16).toString('hex') }
    assert.equal((await a(path, note)).status, 200)
    assert.equal((await b(path, note)).status, 200)
  }

  const samples = new Set()
  for (let i = 0; i < 5; i++) {
    const view = (await a(path)).data
    assert.equal(view.own.length, 15)
    assert.equal(view.others.length, 10)
    const ownIds = new Set(view.own.map(item => item.id))
    const stars = new Set(view.others.map(item => item.id))
    assert.equal(stars.size, 10)
    assert.ok(view.others.every(item => !ownIds.has(item.id) && !('note' in item)))
    samples.add([...stars].sort((left, right) => left - right).join(','))
  }
  assert.ok(samples.size > 1)

})

test('迁移后已有留言只有作者能读，已有位置仍可加载', () => {
  const db = new DatabaseSync(':memory:')
  try {
    db.exec(`
      CREATE TABLE users (id INTEGER PRIMARY KEY);
      INSERT INTO users VALUES (1), (2);
      CREATE TABLE lunar_footprints (
        id INTEGER PRIMARY KEY, user_id INTEGER, request_id TEXT,
        area TEXT, x REAL, y REAL, z REAL, note TEXT, UNIQUE(user_id, request_id)
      );
      INSERT INTO lunar_footprints VALUES (1, 1, 'old', 'surface', 1, 2, 3, '私人留言');
      CREATE TABLE lunar_footprint_comments (id INTEGER PRIMARY KEY, footprint_id INTEGER, note TEXT);
      INSERT INTO lunar_footprint_comments VALUES (1, 1, '历史评论');
    `)
    const store = createLunarFootprintStore(db)
    assert.equal(store.card(1, 1).note, '私人留言')
    assert.equal(store.card(2, 1).note, null)
    assert.equal(store.list(2, false).others[0].id, 1)
    store.publish(1, 1)
    assert.deepEqual(store.card(2, 1), { id: 1, mine: false, published: true, note: '私人留言' })
    assert.equal(db.prepare('SELECT note FROM lunar_footprint_comments').get().note, '历史评论')
  } finally {
    db.close()
  }
})

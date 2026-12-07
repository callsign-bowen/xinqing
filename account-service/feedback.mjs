const MAX_SCREENSHOTS = 3
const MAX_IMAGE_BYTES = 3 * 1024 * 1024
const PAGE_SIZE = 20
const PNG_SIGNATURE = Buffer.from('89504e470d0a1a0a', 'hex')

export const MAX_FEEDBACK_BODY = MAX_SCREENSHOTS * MAX_IMAGE_BYTES * 4 / 3 + 16_384

function imageType(bytes) {
  if (bytes.length >= 24 && bytes.subarray(0, 8).equals(PNG_SIGNATURE) && bytes.toString('ascii', 12, 16) === 'IHDR') return 'image/png'
  if (bytes.length >= 4 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg'
  if (bytes.length >= 16 && bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP') return 'image/webp'
  return null
}

export function parseFeedback(body) {
  const message = typeof body?.message === 'string' ? body.message.trim() : ''
  if (!message || message.length > 2000) return { error: '请输入 1–2000 字的反馈说明' }
  if (typeof body.requestId !== 'string' || !/^[a-f0-9]{32}$/.test(body.requestId)) return { error: '反馈请求无效，请重新打开表单' }
  if (!Array.isArray(body.screenshots) || body.screenshots.length > MAX_SCREENSHOTS) return { error: '最多添加 3 张截图' }

  const screenshots = []
  for (const screenshot of body.screenshots) {
    const match = typeof screenshot === 'string' && /^data:(image\/(?:png|jpeg|webp));base64,(.+)$/.exec(screenshot)
    if (!match) return { error: '请使用 PNG、JPG 或 WebP 截图' }
    if (match[2].length > MAX_IMAGE_BYTES * 4 / 3) return { error: '每张截图最多 3 MB', status: 413 }
    const bytes = Buffer.from(match[2], 'base64')
    const type = imageType(bytes)
    if (type !== match[1] || bytes.toString('base64') !== match[2]) return { error: '有一张截图无法读取，请重新添加' }
    screenshots.push({ type, bytes })
  }
  return { requestId: body.requestId, message, screenshots }
}

export function createFeedbackStore(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS feedback (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      request_id TEXT NOT NULL UNIQUE,
      message TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS feedback_screenshots (
      feedback_id INTEGER NOT NULL REFERENCES feedback(id) ON DELETE CASCADE,
      position INTEGER NOT NULL,
      media_type TEXT NOT NULL,
      bytes BLOB NOT NULL,
      PRIMARY KEY (feedback_id, position)
    );
  `)
  const existing = db.prepare('SELECT id FROM feedback WHERE request_id = ?')
  const insert = db.prepare('INSERT INTO feedback (request_id, message, created_at) VALUES (?, ?, ?) RETURNING id')
  const attach = db.prepare('INSERT INTO feedback_screenshots (feedback_id, position, media_type, bytes) VALUES (?, ?, ?, ?)')
  const list = db.prepare(`
    SELECT id, message, created_at AS createdAt,
      (SELECT count(*) FROM feedback_screenshots WHERE feedback_id = feedback.id) AS screenshotCount
    FROM feedback WHERE id < ? ORDER BY id DESC LIMIT ?
  `)
  const screenshot = db.prepare('SELECT media_type AS type, bytes FROM feedback_screenshots WHERE feedback_id = ? AND position = ?')

  return {
    save({ requestId, message, screenshots }) {
      db.exec('BEGIN IMMEDIATE')
      try {
        const previous = existing.get(requestId)
        const id = previous?.id ?? insert.get(requestId, message, Date.now()).id
        if (!previous) {
          screenshots.forEach(({ type, bytes }, position) => attach.run(id, position, type, bytes))
        }
        db.exec('COMMIT')
        return id
      } catch (error) {
        db.exec('ROLLBACK')
        throw error
      }
    },
    page(before = Number.MAX_SAFE_INTEGER) {
      const items = list.all(before, PAGE_SIZE + 1)
      const hasMore = items.length > PAGE_SIZE
      if (hasMore) items.pop()
      return { items, nextBefore: hasMore ? items.at(-1).id : null }
    },
    screenshot(id, position) {
      return screenshot.get(id, position)
    }
  }
}

export function createLunarFootprintStore(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS lunar_footprints (
      id INTEGER PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      request_id TEXT NOT NULL,
      area TEXT NOT NULL CHECK (area IN ('surface', 'hub')),
      x REAL NOT NULL, y REAL NOT NULL, z REAL NOT NULL,
      note TEXT NOT NULL,
      published INTEGER NOT NULL DEFAULT 0,
      UNIQUE (user_id, request_id)
    );
  `)
  if (!db.prepare('PRAGMA table_info(lunar_footprints)').all().some(column => column.name === 'published')) {
    db.exec('ALTER TABLE lunar_footprints ADD COLUMN published INTEGER NOT NULL DEFAULT 0')
  }
  if (!db.prepare('PRAGMA table_info(lunar_footprints)').all().some(column => column.name === 'scene')) {
    db.exec("ALTER TABLE lunar_footprints ADD COLUMN scene TEXT NOT NULL DEFAULT 'lunar'")
  }
  const write = db.prepare(`
    INSERT INTO lunar_footprints (user_id, request_id, area, x, y, z, note, published, scene)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (user_id, request_id) DO UPDATE SET note = excluded.note
    RETURNING id, area, x, y, z
  `)
  const own = db.prepare('SELECT id, area, x, y, z, note FROM lunar_footprints WHERE user_id = ? AND scene = ? ORDER BY id')
  const others = db.prepare('SELECT id, area, x, y, z FROM lunar_footprints WHERE user_id <> ? AND scene = ? ORDER BY random() LIMIT 10')
  const find = db.prepare('SELECT id, user_id, note, published FROM lunar_footprints WHERE id = ?')
  const publish = db.prepare('UPDATE lunar_footprints SET published = 1 WHERE id = ? AND user_id = ?')

  return {
    save(userId, { requestId, area, x, y, z, note, published, scene = 'lunar' }) {
      return write.get(userId, requestId, area, x, y, z, note, Number(published), scene)
    },
    list(userId, ownOnly, scene = 'lunar') {
      return { own: own.all(userId, scene), others: ownOnly ? [] : others.all(userId, scene) }
    },
    card(userId, id) {
      const footprint = find.get(id)
      if (!footprint) return null
      const mine = footprint.user_id === userId
      const published = Boolean(footprint.published)
      return { id, mine, published, note: mine || published ? footprint.note : null }
    },
    publish(userId, id) {
      return Boolean(publish.run(id, userId).changes)
    },
  }
}


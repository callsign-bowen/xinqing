import { randomBytes, randomUUID } from 'node:crypto'

export const RECORD_KINDS = new Set(['diaries', 'chats'])
const RECORD_ID = /^[^\u0000-\u001f\u007f]{1,180}$/u
export const validRecordId = (id) => typeof id === 'string' && RECORD_ID.test(id)

export function createAccountRecords(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS account_identities (
      provider TEXT NOT NULL,
      subject TEXT NOT NULL,
      user_id INTEGER NOT NULL UNIQUE REFERENCES users(id),
      account_name TEXT,
      PRIMARY KEY (provider, subject)
    );
    CREATE TABLE IF NOT EXISTS account_records (
      user_id INTEGER NOT NULL REFERENCES users(id),
      kind TEXT NOT NULL,
      record_id TEXT NOT NULL,
      revision TEXT NOT NULL,
      payload TEXT,
      PRIMARY KEY (user_id, kind, record_id)
    );
    CREATE TABLE IF NOT EXISTS account_legacy_imports (
      user_id INTEGER NOT NULL REFERENCES users(id),
      kind TEXT NOT NULL,
      PRIMARY KEY (user_id, kind)
    );
  `)
  if (!db.prepare('PRAGMA table_info(account_identities)').all().some(column => column.name === 'account_name')) {
    db.exec('ALTER TABLE account_identities ADD COLUMN account_name TEXT')
  }
  db.exec("CREATE UNIQUE INDEX IF NOT EXISTS idx_numeric_account_name ON account_identities(account_name) WHERE provider = 'numeric'")
  const identity = db.prepare('SELECT user_id FROM account_identities WHERE provider = ? AND subject = ?')
  const byUser = db.prepare(`
    SELECT i.provider, i.subject, i.account_name, u.username FROM users u
    LEFT JOIN account_identities i ON i.user_id = u.id WHERE u.id = ?
  `)
  const insertUser = db.prepare('INSERT INTO users(username, username_lower, salt, password_hash, created_at) VALUES (?, ?, ?, ?, ?)')
  const insertIdentity = db.prepare('INSERT INTO account_identities(provider, subject, user_id, account_name) VALUES (?, ?, ?, ?)')
  const numericCredentials = db.prepare(`
    SELECT u.id, u.salt, u.password_hash AS passwordHash
    FROM account_identities i JOIN users u ON u.id = i.user_id
    WHERE i.provider = 'numeric' AND i.account_name = ?
  `)
  const legacyCredentials = db.prepare(`
    SELECT u.id, u.salt, u.password_hash AS passwordHash
    FROM users u LEFT JOIN account_identities i ON i.user_id = u.id
    WHERE u.username_lower = ? AND i.user_id IS NULL
  `)
  const reservedName = db.prepare("SELECT 1 FROM account_identities WHERE provider = 'supabase' AND account_name = ?")
  const list = db.prepare('SELECT record_id AS id, revision, payload IS NULL AS deleted FROM account_records WHERE user_id = ? AND kind = ?')
  const get = db.prepare('SELECT revision, payload FROM account_records WHERE user_id = ? AND kind = ? AND record_id = ?')
  const write = db.prepare(`
    INSERT INTO account_records(user_id, kind, record_id, revision, payload) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(user_id, kind, record_id) DO UPDATE SET revision = excluded.revision, payload = excluded.payload
  `)
  const alreadyImported = db.prepare('SELECT 1 FROM account_legacy_imports WHERE user_id = ? AND kind = ?')
  const markImported = db.prepare('INSERT OR IGNORE INTO account_legacy_imports(user_id, kind) VALUES (?, ?)')
  const importRecord = db.prepare(
    'INSERT OR IGNORE INTO account_records(user_id, kind, record_id, revision, payload) VALUES (?, ?, ?, ?, ?)'
  )

  function transaction(operation) {
    db.exec('BEGIN IMMEDIATE')
    try {
      const result = operation()
      db.exec('COMMIT')
      return result
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
  }

  function ensureIdentity(provider, subject, accountName, internalName) {
    return transaction(() => {
      const existing = identity.get(provider, subject)
      if (existing) return Number(existing.user_id)
      const result = insertUser.run(internalName, internalName, randomBytes(16).toString('hex'), randomBytes(64).toString('hex'), Date.now())
      const id = Number(result.lastInsertRowid)
      insertIdentity.run(provider, subject, id, accountName)
      return id
    })
  }

  function publicAccount(id) {
    const row = byUser.get(id)
    if (row?.provider === 'numeric' || row?.provider === 'supabase') return { id: row.subject, accountName: row.account_name }
    if (row?.provider === 'phone') {
      return { id: row.username.slice('phone:'.length), phoneMasked: `${row.subject.slice(3, 6)}****${row.subject.slice(-4)}` }
    }
    if (row && !row.provider) return { id: `legacy-${id}`, accountName: row.username }
    return null
  }

  return {
    phoneUser: (phoneNumber) => ensureIdentity('phone', phoneNumber, null, `phone:${randomUUID()}`),
    registerNumeric(accountName, { salt, passwordHash }) {
      return transaction(() => {
        if (numericCredentials.get(accountName) || legacyCredentials.get(accountName) || reservedName.get(accountName)) return null
        const subject = randomUUID()
        const internalName = `numeric:${subject}`
        const result = insertUser.run(internalName, internalName, salt, passwordHash, Date.now())
        const userId = Number(result.lastInsertRowid)
        insertIdentity.run('numeric', subject, userId, accountName)
        return userId
      })
    },
    findNumeric(accountName) {
      return numericCredentials.get(accountName) || legacyCredentials.get(accountName)
    },
    bindNumeric(userId, accountName) {
      return transaction(() => {
        const existing = numericCredentials.get(accountName)
        if (existing) return Number(existing.id) === userId
        const legacy = legacyCredentials.get(accountName)
        if (!legacy || Number(legacy.id) !== userId || reservedName.get(accountName)) return false
        insertIdentity.run('numeric', randomUUID(), userId, accountName)
        return true
      })
    },
    publicAccount,
    importLegacyRecords(userId, kind, readLegacy) {
      if (alreadyImported.get(userId, kind)) return
      transaction(() => {
        if (!markImported.run(userId, kind).changes) return
        const hasModernRecords = list.get(userId, kind) !== undefined
        for (const [id, data] of readLegacy(hasModernRecords)) {
          if (validRecordId(id)) importRecord.run(userId, kind, id, randomUUID(), JSON.stringify(data))
        }
      })
    },
    list(userId, kind) {
      return list.all(userId, kind).map(row => ({ ...row, deleted: Boolean(row.deleted) }))
    },
    read(userId, kind, id) {
      const row = get.get(userId, kind, id)
      return row ? { revision: row.revision, data: row.payload === null ? null : JSON.parse(row.payload) } : null
    },
    put(userId, kind, id, base, data) {
      const payload = data === null ? null : JSON.stringify(data)
      return transaction(() => {
        const current = get.get(userId, kind, id)
        if (current && current.payload === payload) return { revision: current.revision }
        if ((current?.revision ?? null) !== base) return null
        const revision = randomUUID()
        write.run(userId, kind, id, revision, payload)
        return { revision }
      })
    }
  }
}

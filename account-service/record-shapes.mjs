export function fingerprint(value) {
  const text = JSON.stringify(value)
  let first = 2166136261
  let second = 5381
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i)
    first = Math.imul(first ^ code, 16777619)
    second = Math.imul(second, 33) ^ code
  }
  return `${text.length.toString(36)}-${(first >>> 0).toString(36)}-${(second >>> 0).toString(36)}`
}

export function savedChatId(session) {
  return session.backendId || `legacy-${session.createdAt || 0}-${fingerprint(session.id ?? '')}`
}

export function chatData(session, id) {
  const { id: _localId, backendId: _oldBackendId, ...data } = session
  if (typeof data.createdAt !== 'number') data.createdAt = 0
  return { ...data, backendId: id }
}

export function projectRecords(kind, raw) {
  const stored = JSON.parse(raw || (kind === 'diaries' ? '[]' : '{}'))
  const rows = kind === 'diaries' ? stored : stored?.sessions
  const records = new Map()
  if (!Array.isArray(rows)) return records
  for (const row of rows) {
    if (!row || typeof row !== 'object') continue
    if (kind === 'diaries') {
      const id = row.id ?? `legacy-${fingerprint(row)}`
      records.set(String(id), row.id == null ? { ...row, id } : row)
    } else if (Array.isArray(row.messages) &&
      (row.id !== 'nuo-main' || row.messages.length > 1 || row.messages.some(message => message?.role === 'user'))) {
      const id = savedChatId(row)
      records.set(id, chatData(row, id))
    }
  }
  return records
}

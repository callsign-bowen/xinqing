import { chatData, fingerprint, projectRecords, savedChatId } from '../../account-service/record-shapes.mjs'

export { fingerprint, projectRecords, savedChatId }

export type RecordKind = 'diaries' | 'chats'
export type RecordData = { id?: string | number; createdAt?: number; backendId?: string; [key: string]: unknown }
export type RecordVersion = { id: string; revision: string; deleted: boolean }
export type RecordBaseline = Record<string, { revision: string; fingerprint: string }>
export type RecordsApi = {
  list: () => Promise<RecordVersion[]>
  read: (id: string) => Promise<{ revision: string; data: RecordData | null }>
  put: (id: string, base: string | null, data: RecordData | null) => Promise<{ revision: string } | null>
}

function conflictId(id: string, version: string) {
  return `copy-${fingerprint(id)}-${version}`
}

export function applyRecords(kind: RecordKind, raw: string | null, records: Map<string, RecordData>) {
  if (kind === 'diaries') {
    // Preserve the existing local order, with freshly downloaded entries first.
    const previous = projectRecords(kind, raw)
    return JSON.stringify([
      ...Array.from(records).filter(([id]) => !previous.has(id)).map(([, data]) => data).reverse(),
      ...Array.from(previous.keys()).flatMap(id => records.has(id) ? [records.get(id)] : [])
    ])
  }

  const stored = JSON.parse(raw || '{}')
  const sessions: RecordData[] = Array.isArray(stored.sessions) ? stored.sessions : []
  const handles = new Map(sessions.map(row => [savedChatId(row), row.id]))
  const localRecords = projectRecords(kind, raw)
  const localOnly = sessions.filter(row => !localRecords.has(savedChatId(row)))
  const merged = [...records].map(([id, data]) => ({
    ...data, backendId: id, id: handles.get(id) ?? `s_sync_${fingerprint(id)}`
  }))
  const next = [...localOnly, ...merged]
  const activeId = next.some(row => row.id === stored.activeId) ? stored.activeId :
    next.find(row => row.id === 'nuo-main')?.id ?? next[0]?.id ?? null
  return JSON.stringify({ ...stored, sessions: next, activeId })
}

/** Changes are compared to the last applied revision, so offline edits are safe to retry. */
export async function reconcileRecords(
  kind: RecordKind, local: Map<string, RecordData>, baseline: RecordBaseline, api: RecordsApi,
  acknowledge: (id: string, version: RecordBaseline[string] | null) => void = () => {}
) {
  const remote = new Map((await api.list()).map(row => [row.id, row]))
  const result = new Map<string, RecordData>()
  const next: RecordBaseline = Object.create(null)

  function keep(id: string, data: RecordData, revision: string) {
    result.set(id, data)
    next[id] = { revision, fingerprint: fingerprint(data) }
  }

  for (const id of new Set([...local.keys(), ...Object.keys(baseline), ...remote.keys()])) {
    const data = local.get(id)
    const previous = Object.hasOwn(baseline, id) ? baseline[id] : undefined
    const latest = remote.get(id)
    const changed = data ? !previous || fingerprint(data) !== previous.fingerprint : Boolean(previous)

    if (changed) {
      // An interrupted apply may have uploaded a revision already. The API accepts identical retries.
      const updated = await api.put(id, previous?.revision ?? null, data ?? null)
      if (updated) {
        if (data) keep(id, data, updated.revision)
        acknowledge(id, data ? next[id] : null)
        continue
      }
      if (data) {
        // Keep both concurrent edits. The deterministic ID makes saving the copy retry-safe.
        const copyId = conflictId(id, fingerprint(data))
        const copy = kind === 'diaries' ? { ...data, id: copyId } : chatData(data, copyId)
        const saved = await api.put(copyId, null, copy)
        if (!saved) throw new Error('两台设备同时修改了记录，请稍后重试')
        keep(copyId, copy, saved.revision)
      }
    }

    if (!changed && (!latest || latest.deleted)) continue
    if (!changed && data && previous && previous.revision === latest?.revision) {
      keep(id, data, previous.revision)
      continue
    }
    const record = await api.read(id)
    if (record.data) keep(id, record.data, record.revision)
  }
  return { records: result, baseline: next }
}

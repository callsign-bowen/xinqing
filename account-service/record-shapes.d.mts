import type { RecordData, RecordKind } from '../web/kernel/account-record-sync.ts'
export function fingerprint(value: unknown): string
export function savedChatId(session: Pick<RecordData, 'id' | 'createdAt' | 'backendId'>): string
export function chatData(session: RecordData, id: string): RecordData
export function projectRecords(kind: RecordKind, raw: string | null): Map<string, RecordData>

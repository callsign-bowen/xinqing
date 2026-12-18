import { ApiRequestError, type NuoApi, type AccountIdentity } from './api.ts'
import { applyRecords, fingerprint, projectRecords, reconcileRecords, type RecordBaseline, type RecordKind } from './account-record-sync.ts'

const BINDING_KEY = 'nuo_phone_accounts_v1' // Keep existing local namespaces and migration ownership.
const LOGOUT_NOTICE_KEY = 'nuo_logout_sync_pending'
const ACCOUNT_ENTRY_KEY = 'nuo_account_entry'
const RECORD_KEYS = { diaries: 'nuo_emotions', chats: 'nuo_chat_sessions' }
const KINDS = Object.keys(RECORD_KEYS) as RecordKind[]
const LEGACY_HISTORY_KEYS = ['nuo_safety_plan', 'nuo_comfort_letter', 'nuo_energy_log', 'nuo_night_log', 'nuo_personality', 'nuo_personal_report']
const SYNC_DELAY = 350
const SYNC_INTERVAL = 30_000

type Binding = { account: AccountIdentity | null; guest: number; scopes: Record<string, number> }
type Status = 'checking' | 'syncing' | 'synced' | 'pending' | 'storage'
type RecordsEvent = 'changed' | 'applied'

function readBinding(): Binding {
  try {
    const json = localStorage.getItem(BINDING_KEY)
    if (json) return JSON.parse(json)
  } catch { /* The original keys remain usable without an account. */ }
  return { account: null, guest: 0, scopes: {} }
}

const binding = readBinding()
export const activeAccount = binding.account
export const accountScope = activeAccount ? binding.scopes[activeAccount.id] : binding.guest

export function consumeAccountEntry() {
  try {
    const entered = sessionStorage.getItem(ACCOUNT_ENTRY_KEY) === '1'
    sessionStorage.removeItem(ACCOUNT_ENTRY_KEY)
    return entered
  } catch { return false }
}

export function consumeLogoutSyncNotice() {
  try {
    const pending = sessionStorage.getItem(LOGOUT_NOTICE_KEY) === '1'
    sessionStorage.removeItem(LOGOUT_NOTICE_KEY)
    return pending
  } catch { return false }
}

export function localRecordKey(key: string) {
  return accountScope ? `nuo_scope_${accountScope}:${key}` : key
}

function announce(event: RecordsEvent, kind: RecordKind) {
  window.dispatchEvent(new CustomEvent(`nuo-records-${event}`, { detail: kind }))
}

export function localRecordsChanged(kind: RecordKind) {
  announce('changed', kind)
}

export function onLocalRecordsApplied(kind: RecordKind, listener: () => void) {
  window.addEventListener('nuo-records-applied', event => {
    if ((event as CustomEvent).detail === kind) listener()
  })
}

export function clearGuestCache() {
  const prefix = accountScope ? `nuo_scope_${accountScope}:` : 'nuo_'
  for (let i = localStorage.length - 1; i >= 0; i--) {
    const key = localStorage.key(i)
    if (!key || !key.startsWith(prefix)) continue
    if (key === BINDING_KEY || (!accountScope && key.startsWith('nuo_scope_')) || key === 'nuo_auth_token') continue
    localStorage.removeItem(key)
  }
  const suffix = accountScope ? `-scope-${accountScope}` : ''
  try { indexedDB.deleteDatabase(`nuo-diary-drafts-v1${suffix}`) } catch { /* IndexedDB can be unavailable. */ }
  try { indexedDB.deleteDatabase(localRecordKey('nuo_scrapbook')) } catch { /* IndexedDB can be unavailable. */ }
  try { indexedDB.deleteDatabase(localRecordKey('diary_studio')) } catch { /* IndexedDB can be unavailable. */ }
  if (accountScope) {
    const prefix = `nuo_diary_draft_v1${suffix}:`
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const key = localStorage.key(i)
      if (key?.startsWith(prefix)) localStorage.removeItem(key)
    }
  }
}

/** Claim the guest namespace in one write. Even a nearly full browser needs no second copy. */
function activate(account: AccountIdentity | null, fromCredentials = false) {
  const state = readBinding()
  if (account && state.scopes[account.id] === undefined) {
    state.scopes[account.id] = state.guest
    state.guest += 1
  }
  state.account = account
  localStorage.setItem(BINDING_KEY, JSON.stringify(state))
  localStorage.removeItem('nuo_auth_token')
  if (fromCredentials) {
    try { sessionStorage.setItem(ACCOUNT_ENTRY_KEY, '1') } catch { /* Login also works without session storage. */ }
  }
  window.location.reload()
}

export function startAccountRecords(api: NuoApi['auth']) {
  let status: Status = 'checking'
  let scheduled = 0
  let running: Promise<void> | null = null
  let switching = false
  let requestedAgain = false
  const statusListeners = new Set<(value: Status) => void>()

  function setStatus(value: Status) {
    status = value
    statusListeners.forEach(listener => listener(value))
  }

  function schedule(delay = SYNC_DELAY) {
    window.clearTimeout(scheduled)
    if (switching || !activeAccount) return
    scheduled = window.setTimeout(() => { void sync() }, delay)
  }

  function isCurrent() {
    return readBinding().account?.id === activeAccount?.id
  }

  async function reconcile(kind: RecordKind, account: AccountIdentity) {
    const key = localRecordKey(RECORD_KEYS[kind])
    const metaKey = localRecordKey(`nuo_record_sync_${kind}`)
    const original = localStorage.getItem(key)
    const local = projectRecords(kind, original)
    const baseline: RecordBaseline = JSON.parse(localStorage.getItem(metaKey) || '{}')
    const acknowledged: RecordBaseline = Object.assign(Object.create(null), baseline)
    const output = await reconcileRecords(kind, local, baseline, api.records(account.id, kind), (id, version) => {
      if (!isCurrent()) return
      if (version) acknowledged[id] = version
      else delete acknowledged[id]
      // A later download may fail. Preserve which edits reached SQLite before trying again.
      localStorage.setItem(metaKey, JSON.stringify(acknowledged))
    })
    if (!isCurrent()) return

    const current = localStorage.getItem(key)
    if (current !== original) {
      const latest = projectRecords(kind, current)
      for (const id of new Set([...local.keys(), ...latest.keys()])) {
        const before = local.get(id)
        const after = latest.get(id)
        if (fingerprint(before ?? null) === fingerprint(after ?? null)) continue
        if (after) output.records.set(id, after)
        else output.records.delete(id)
        if (Object.hasOwn(acknowledged, id)) output.baseline[id] = acknowledged[id]
        else delete output.baseline[id]
      }
      requestedAgain = true
    }
    const next = applyRecords(kind, current, output.records)
    if (current !== next) localStorage.setItem(key, next)
    try {
      localStorage.setItem(metaKey, JSON.stringify(output.baseline))
    } catch (error) {
      if (current !== next) {
        if (current === null) localStorage.removeItem(key)
        else localStorage.setItem(key, current)
      }
      throw error
    }
    if (current !== next) announce('applied', kind)
  }

  function sync() {
    if (running) {
      requestedAgain = true
      return running
    }
    if (!activeAccount || switching || !isCurrent()) return Promise.resolve()
    const account = activeAccount
    window.clearTimeout(scheduled)
    requestedAgain = false
    setStatus('syncing')
    const work = async () => {
      if (!isCurrent() || switching) return
      for (const kind of KINDS) await reconcile(kind, account)
      const restoredHistory = localRecordKey('nuo_legacy_history_restored')
      if (!localStorage.getItem(restoredHistory)) {
        const legacy = await api.legacyHistory(account.id)
        if (!isCurrent()) return
        for (const key of LEGACY_HISTORY_KEYS) {
          const scoped = localRecordKey(key)
          if (typeof legacy[key] === 'string' && localStorage.getItem(scoped) === null) localStorage.setItem(scoped, legacy[key])
        }
        localStorage.setItem(restoredHistory, '1')
      }
      setStatus('synced')
    }
    const lock = `nuo-records-${account.id}`
    running = (navigator.locks ? navigator.locks.request(lock, work) : work()).catch(async error => {
      if (error instanceof ApiRequestError && error.status === 401) {
        try {
          const current = await api.me()
          if ('id' in current && current.id !== account.id) {
            activate(current)
            return
          }
          if (!('id' in current)) {
            activate(null)
            return
          }
        } catch (meError) {
          if (meError instanceof ApiRequestError && meError.status === 401) {
            activate(null)
            return
          }
        }
      }
      setStatus(error instanceof DOMException && error.name === 'QuotaExceededError' ? 'storage' : 'pending')
    }).then(() => {}).finally(() => {
      running = null
      schedule(requestedAgain ? SYNC_DELAY : SYNC_INTERVAL)
    })
    return running
  }

  window.addEventListener('storage', event => {
    if (event.key === BINDING_KEY && !isCurrent()) {
      switching = true
      window.location.reload()
      return
    }
    for (const kind of KINDS) {
      if (event.key === localRecordKey(RECORD_KEYS[kind])) {
        announce('applied', kind)
        schedule()
      }
    }
  })
  window.addEventListener('nuo-records-changed', () => schedule())
  window.addEventListener('online', () => { void sync() })
  document.addEventListener('visibilitychange', () => { if (!document.hidden) void sync() })
  if (activeAccount) void sync()
  const ready = activeAccount ? Promise.resolve() : api.me().then(account => {
    if ('id' in account && isCurrent() && !switching) activate(account)
  }).catch(() => { /* Guest use remains available offline. */ })

  return {
    whenReady: () => ready,
    onStatus(listener: (value: Status) => void) {
      statusListeners.add(listener)
      listener(status)
    },
    async login(account: AccountIdentity) {
      switching = true
      try {
        activate(account, true)
      } catch (error) {
        await api.logout(account.id).catch(() => {})
        if (error instanceof DOMException && error.name === 'QuotaExceededError') {
          throw new Error('本机空间不足，无法完成登录。已有记录已保留。')
        }
        throw error
      } finally {
        switching = false
      }
    },
    async logout() {
      if (!activeAccount) return
      // Flush recent edits before the cookie is revoked so another device can fetch them.
      if (running) await running
      await sync()
      if (requestedAgain) await sync()
      if (!isCurrent()) return
      const pending = status !== 'synced' || requestedAgain
      switching = true
      window.clearTimeout(scheduled)
      try {
        try {
          await api.logout(activeAccount.id)
        } catch (error) {
          if (!(error instanceof ApiRequestError) || error.status !== 409) throw error
        }
        if (pending) {
          try { sessionStorage.setItem(LOGOUT_NOTICE_KEY, '1') } catch { /* The account cache remains local. */ }
        }
        activate(null)
      } catch (error) {
        switching = false
        schedule()
        throw error
      }
    }
  }
}

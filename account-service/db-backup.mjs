import { randomUUID } from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'
import { backup, DatabaseSync } from 'node:sqlite'

const BACKUP_NAME = /^nuo-\d{4}-\d{2}-\d{2}\.db$/
const BACKUPS_TO_KEEP = 30

/** Take a consistent snapshot of a live database, including committed WAL changes. */
export async function writeAccountBackup(database, directory, date = new Date()) {
  await fs.mkdir(directory, { recursive: true, mode: 0o700 })
  const name = `nuo-${date.toISOString().slice(0, 10)}.db`
  const destination = path.join(directory, name)
  const existing = await fs.readdir(directory)
  if (existing.includes(name)) return destination

  const temporary = path.join(directory, `.nuo-backup-${randomUUID()}.db`)
  try {
    await backup(database, temporary)
    await fs.chmod(temporary, 0o600)
    const copy = new DatabaseSync(temporary)
    try {
      // A restored snapshot must not re-enable sessions that were since signed out.
      copy.exec('PRAGMA journal_mode = DELETE; PRAGMA secure_delete = ON; DELETE FROM sessions;')
      if (copy.prepare('PRAGMA quick_check').get().quick_check !== 'ok') throw new Error('SQLite backup integrity check failed')
    } finally {
      copy.close()
    }
    await fs.rename(temporary, destination)
  } finally {
    await fs.rm(temporary, { force: true })
  }
  const names = [...existing.filter(file => BACKUP_NAME.test(file)), name].sort().reverse()
  for (const expired of names.slice(BACKUPS_TO_KEEP)) await fs.rm(path.join(directory, expired), { force: true })
  return destination
}

export function startDailyBackups(database, directory) {
  let inProgress = false
  let lastDay = ''
  async function run() {
    const now = new Date()
    const day = now.toISOString().slice(0, 10)
    if (inProgress || lastDay === day) return
    inProgress = true
    try {
      await writeAccountBackup(database, directory, now)
      lastDay = day
    } catch (error) {
      console.error(JSON.stringify({ event: 'account_backup_failed', code: error?.code || 'snapshot_error' }))
    } finally {
      inProgress = false
    }
  }
  void run()
  const timer = setInterval(() => { void run() }, 60 * 60 * 1000)
  timer.unref()
}

import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'

const derive = promisify(scrypt)
const CURRENT_PREFIX = 'scrypt-v1:'
const CURRENT_COST = { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 }
const LEGACY_COST = { N: 16384, r: 8, p: 1 }
const DUMMY_SALT = randomBytes(16).toString('hex')

export function validateNumericCredentials(body, registering) {
  const accountName = typeof body?.accountName === 'string' ? body.accountName.trim() : ''
  if (!/^\d{1,20}$/.test(accountName)) return { error: '请输入 1 到 20 位数字账号' }
  const password = body?.password
  if (typeof password !== 'string' || !password) return { error: '请输入密码' }
  if (password.length > 64) return { error: '密码最多 64 个字符' }
  if (registering && password.length < 8) return { error: '密码至少需要 8 个字符' }
  if (registering && password !== body.confirmPassword) return { error: '两次输入的密码不一致' }
  return { accountName, password }
}

export async function hashAccountPassword(password) {
  const salt = randomBytes(16).toString('hex')
  const hash = await derive(password, salt, 32, CURRENT_COST)
  return { salt, passwordHash: CURRENT_PREFIX + hash.toString('hex') }
}

export async function passwordMatches(password, salt, stored) {
  const expectedHash = stored || CURRENT_PREFIX + '0'.repeat(64)
  const current = expectedHash.startsWith(CURRENT_PREFIX)
  const hex = current ? expectedHash.slice(CURRENT_PREFIX.length) : expectedHash
  const actual = await derive(password, salt || DUMMY_SALT, 32, current ? CURRENT_COST : LEGACY_COST)
  return Boolean(stored) && /^[0-9a-f]{64}$/i.test(hex) && timingSafeEqual(actual, Buffer.from(hex, 'hex'))
}

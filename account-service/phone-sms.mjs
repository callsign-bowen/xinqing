import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto'

const CODE_LIFETIME = 5 * 60_000
const RESEND_DELAY = 60_000
const DAY = 24 * 60 * 60_000

export function normalizePhone(value) {
  if (typeof value !== 'string' || value.length > 30) return null
  const phone = value.replace(/[\s-]/g, '').replace(/^(?:\+86|0086)/, '')
  return /^1[3-9]\d{9}$/.test(phone) ? `+86${phone}` : null
}

function hash(value) {
  return createHash('sha256').update(value).digest('hex')
}

function hmac(key, value) {
  return createHmac('sha256', key).update(value).digest()
}

export function createSmsSender(env = process.env, request = fetch) {
  const secretId = env.TENCENT_SMS_SECRET_ID
  const secretKey = env.TENCENT_SMS_SECRET_KEY
  const appId = env.TENCENT_SMS_APP_ID
  const sign = env.TENCENT_SMS_SIGN
  const template = env.TENCENT_SMS_TEMPLATE_ID
  if (!secretId || !secretKey || !appId || !sign || !template) return null

  return async (phone, code) => {
    const host = 'sms.tencentcloudapi.com'
    const contentType = 'application/json; charset=utf-8'
    const timestamp = Math.floor(Date.now() / 1000)
    const date = new Date(timestamp * 1000).toISOString().slice(0, 10)
    const algorithm = 'TC3-HMAC-SHA256'
    const scope = `${date}/sms/tc3_request`
    const payload = JSON.stringify({
      PhoneNumberSet: [phone],
      SmsSdkAppId: appId,
      SignName: sign,
      TemplateId: template,
      TemplateParamSet: env.TENCENT_SMS_TEMPLATE_MINUTES === '1' ? [code, '5'] : [code]
    })
    const canonical = `POST\n/\n\ncontent-type:${contentType}\nhost:${host}\n\ncontent-type;host\n${hash(payload)}`
    const signingKey = hmac(hmac(hmac(`TC3${secretKey}`, date), 'sms'), 'tc3_request')
    const signature = hmac(signingKey, `${algorithm}\n${timestamp}\n${scope}\n${hash(canonical)}`).toString('hex')
    const response = await request(`https://${host}/`, {
      method: 'POST',
      headers: {
        'Content-Type': contentType,
        'X-TC-Action': 'SendSms',
        'X-TC-Version': '2021-01-11',
        'X-TC-Region': env.TENCENT_SMS_REGION || 'ap-guangzhou',
        'X-TC-Timestamp': String(timestamp),
        Authorization: `${algorithm} Credential=${secretId}/${scope}, SignedHeaders=content-type;host, Signature=${signature}`
      },
      body: payload,
      signal: AbortSignal.timeout(10_000)
    })
    const result = await response.json()
    const status = result.Response?.SendStatusSet?.[0]
    if (!response.ok || status?.Code !== 'Ok') throw new Error('SMS provider did not accept delivery')
  }
}

export function createPhoneChallenges({ sendSms, generateCode = () => String(randomInt(0, 1_000_000)).padStart(6, '0'), now = Date.now }) {
  const secret = randomBytes(32)
  const challenges = new Map()
  const usage = new Map()
  const digest = (phone, id, code) => hmac(secret, `${phone}:${id}:${code}`)

  return {
    async request(phone, originKey) {
      if (!sendSms) return { status: 503, message: '短信服务还未配置，请稍后再试' }
      const time = now()
      for (const [key, entry] of usage) if (entry.until <= time) usage.delete(key)
      for (const [key, entry] of challenges) if (entry.expires <= time) challenges.delete(key)
      const bounds = [
        [`phone:${phone}`, 5, DAY, RESEND_DELAY],
        [`ip:${originKey}`, 10, 10 * 60_000, 0],
        ['all', 120, 60 * 60_000, 0]
      ]
      for (const [key, limit, , delay] of bounds) {
        const entry = usage.get(key)
        if (entry && (entry.count >= limit || time - entry.last < delay)) {
          return { status: 429, message: '验证码发送太频繁，请稍后再试' }
        }
      }
      for (const [key, , duration] of bounds) {
        const entry = usage.get(key)
        usage.set(key, { count: (entry?.count ?? 0) + 1, last: time, until: entry?.until ?? time + duration })
      }

      const code = generateCode()
      const id = randomBytes(24).toString('hex')
      const challenge = { id, digest: digest(phone, id, code), expires: time + CODE_LIFETIME, tries: 0, ready: false }
      challenges.set(phone, challenge)
      try {
        await sendSms(phone, code)
      } catch {
        if (challenges.get(phone) === challenge) challenges.delete(phone)
        return { status: 502, message: '短信暂时发送失败，请稍后再试' }
      }
      challenge.ready = true
      return { status: 200, challenge: id, retryAfter: RESEND_DELAY / 1000 }
    },
    verify(phone, id, code) {
      if (typeof id !== 'string' || typeof code !== 'string' || !/^\d{6}$/.test(code)) return false
      const entry = challenges.get(phone)
      if (!entry?.ready || entry.id !== id || entry.expires <= now() || entry.tries >= 5) return false
      const matched = timingSafeEqual(entry.digest, digest(phone, id, code))
      entry.tries += 1
      if (matched || entry.tries >= 5) challenges.delete(phone)
      return matched
    }
  }
}

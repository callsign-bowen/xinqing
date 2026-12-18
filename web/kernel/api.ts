/**
 * 前端 API 客户端：对外用语义方法，对内仍打现有后端路径。
 * 本次不改 crisis-service 的 URL。
 */
import type { RecordKind, RecordsApi, RecordVersion } from './account-record-sync.ts'

export type NumericAccount = { id: string; accountName: string }
export type AccountIdentity = NumericAccount | { id: string; phoneMasked: string }

export type RiskLevel = 'low' | 'medium' | 'high'

export type CompanionDirection = 'listen' | 'solve' | null

export interface CompanionContext {
  phase: 'neutral' | 'asking' | 'known' | 'unknown'
  direction: CompanionDirection
  reasons: string[]
  sceneInvited?: boolean
}

export interface CompanionTurn {
  status: Exclude<CompanionContext['phase'], 'neutral'> | 'clear' | 'keep'
  direction: CompanionDirection
  reasons: string[]
}

export interface FiveSheet {
  problem: string
  feeling: string
  belief: string
  origin: string
  step: string
}

export interface PracticeGuide {
  version: 1
  cycle?: number
  status: 'daily' | 'guided' | 'paused' | 'complete'
  asked: Array<'problem' | 'feeling' | 'belief' | 'origin' | 'step'>
}

export interface ChatReply {
  reply: string
  replySource?: 'model' | 'safety'
  conversationId?: string
  riskLevel: RiskLevel
  riskSignal?: string
  resources?: unknown[]
  exercises?: unknown[]
  sheet?: FiveSheet | null
  sawImage?: boolean
  practiceGuide?: PracticeGuide | null
  companionTurn?: CompanionTurn | null
  sceneInvitation?: boolean
}

/** 本段对话里用户看得见的文字消息，随请求一起发给服务端。 */
export interface ChatHistoryItem {
  role: 'user' | 'assistant'
  text: string
}

export interface CrisisCheckResult {
  level: string
  action: string
  hitCategories: string[]
  detector: string
  careMessage?: string
  resources?: Array<{ name: string; phone: string; hours?: string; note?: string }>
  exercises?: unknown[]
  followUpMessage?: string
}

export interface AiMessage {
  role: 'system' | 'user' | 'assistant'
  content: string
}

export type AiErrorKind = 'http' | 'network' | 'timeout' | 'aborted' | 'response_json' | 'empty_content' | 'unexpected'
export interface AiDiagnostic {
  httpStatus: number | null
  errorType: AiErrorKind | null
  stage: 'fetch' | 'response' | 'response_json' | 'content' | 'success'
}

export type LunarFootprintPosition = { area: 'surface' | 'hub'; x: number; y: number; z: number }
export type LunarFootprintMarker = LunarFootprintPosition & { id: number }
export type LunarGroundFootprint = LunarFootprintMarker & { mine: boolean }
export type LunarFootprint = LunarFootprintMarker & { note: string }
export type LunarFootprintMap = { own: LunarFootprint[]; others: LunarFootprintMarker[] }
export type LunarFootprintCard = { id: number; mine: boolean; published: boolean; note: string | null }

export interface NuoApi {
  lunarFootprints: {
    list(signal: AbortSignal, ownOnly?: boolean, scene?: string): Promise<LunarFootprintMap>
    save(footprint: LunarFootprintPosition & { scene?: string; requestId: string; note: string; published: boolean }, signal: AbortSignal): Promise<{ saved: true; marker: LunarFootprintMarker }>
    card(id: number, signal: AbortSignal): Promise<LunarFootprintCard>
    publish(id: number, signal: AbortSignal): Promise<LunarFootprintCard>
  }
  feedback: {
    submit(requestId: string, message: string, screenshots: string[]): Promise<{ id: number }>
  }
  auth: {
    register(accountName: string, password: string, confirmPassword: string): Promise<NumericAccount>
    login(accountName: string, password: string): Promise<NumericAccount>
    loginLegacy(username: string, password: string): Promise<AccountIdentity>
    logout(account?: string): Promise<{ ok: boolean }>
    me(): Promise<{ username: string } | AccountIdentity>
    records(account: string, kind: RecordKind): RecordsApi
    legacyHistory(account: string): Promise<Record<string, string>>
    saveVault(data: Record<string, string | null>): Promise<{ ok: boolean }>
    ping(): Promise<{ ok: boolean }>
  }
  chat: {
    send(message: string, conversationId?: string, extra?: { reviseSheet?: boolean; sheet?: FiveSheet; image?: string; nickname?: string; history?: ChatHistoryItem[]; signal?: AbortSignal }): Promise<ChatReply>
    /** 优先流式；旧后端忽略 stream 字段时自动按普通 JSON 处理。 */
    stream(message: string, conversationId?: string, options?: { nickname?: string; image?: string; history?: ChatHistoryItem[]; companion?: CompanionContext; signal?: AbortSignal; onDelta?: (text: string) => void }): Promise<ChatReply>
  }
  crisis: {
    check(message: string, sessionId?: string): Promise<CrisisCheckResult>
    resources(): Promise<{ resources: CrisisCheckResult['resources'] }>
  }
  ai: {
    complete(messages: AiMessage[], opts?: { temperature?: number; maxTokens?: number; contextMode?: 'scenario-full'; signal?: AbortSignal; onDiagnostic?: (data: AiDiagnostic) => void }): Promise<string>
  }
  theater: {
    /** 演绎系统：把这段对话整理成木偶默剧剧本；没有人际场景时 script 为 null。结构由 features/theater 校验。 */
    script(history: ChatHistoryItem[], signal?: AbortSignal, reasons?: string[]): Promise<{ script: unknown | null }>
    alternatives(script: unknown, index: number, reason: string | undefined, signal: AbortSignal): Promise<{ options: string[] }>
  }
}

const AUTH_TOKEN_KEY = 'nuo_auth_token'

export class ApiRequestError extends Error {
  status?: number
  kind?: AiErrorKind

  constructor(message: string, status?: number, kind?: AiErrorKind) {
    super(message)
    this.name = 'ApiRequestError'
    this.status = status
    this.kind = kind
  }
}

async function requestJson<T>(url: string, init: RequestInit = {}, timeoutMs = 30_000, onStatus?: (status: number) => void): Promise<T> {
  const headers = new Headers(init.headers)
  if (init.body != null && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json')
  }
  const token = localStorage.getItem(AUTH_TOKEN_KEY)
  if (token && !headers.has('Authorization')) headers.set('Authorization', `Bearer ${token}`)
  const controller = new AbortController()
  const abort = () => controller.abort()
  if (init.signal?.aborted) abort()
  else init.signal?.addEventListener('abort', abort, { once: true })
  const timer = setTimeout(abort, timeoutMs)
  try {
    const response = await fetch(url, { ...init, headers, signal: controller.signal })
    onStatus?.(response.status)
    const data = (await response.json().catch(() => null)) as { error?: { message?: string } } | null
    if (!response.ok) {
      throw new ApiRequestError(data?.error?.message || '请求失败，请稍后再试', response.status, 'http')
    }
    if (controller.signal.aborted) throw new ApiRequestError(init.signal?.aborted ? '已停下，这句话还留着，可以重试' : '请求超时，请稍后重试', undefined, init.signal?.aborted ? 'aborted' : 'timeout')
    if (data == null) throw new ApiRequestError('服务器返回的内容无法读取，请稍后重试', response.status, 'response_json')
    return data as T
  } catch (error) {
    if (error instanceof ApiRequestError) throw error
    if (controller.signal.aborted) throw new ApiRequestError(init.signal?.aborted ? '已停下，这句话还留着，可以重试' : '请求超时，请稍后重试', undefined, init.signal?.aborted ? 'aborted' : 'timeout')
    throw new ApiRequestError('暂时连不上服务器，请稍后再试', undefined, 'network')
  } finally {
    clearTimeout(timer)
    init.signal?.removeEventListener('abort', abort)
  }
}

/** 让服务端知道“现在几点”用的是用户所在时区；拿不到就交给后端默认值。 */
function resolvedTimeZone(): string | undefined {
  try { return Intl.DateTimeFormat().resolvedOptions().timeZone || undefined } catch { return undefined }
}

export function createApi(): NuoApi {
  return {
    lunarFootprints: {
      list: (signal, ownOnly, scene = 'lunar') => requestJson('/api/lunar/footprints?scene=' + encodeURIComponent(scene) + (ownOnly ? '&view=own' : ''), { signal, cache: 'no-store' }),
      save: (footprint, signal) => requestJson('/api/lunar/footprints', {
        method: 'POST', body: JSON.stringify(footprint), signal
      }),
      card: (id, signal) => requestJson(`/api/lunar/footprints/${id}`, { signal, cache: 'no-store' }),
      publish: (id, signal) => requestJson(`/api/lunar/footprints/${id}/publish`, { method: 'POST', body: '{}', signal }),
    },
    feedback: {
      submit(requestId, message, screenshots) {
        return requestJson('/api/feedback', {
          method: 'POST',
          body: JSON.stringify({ requestId, message, screenshots })
        }, 60_000)
      }
    },
    auth: {
      register(accountName, password, confirmPassword) {
        return requestJson('/api/auth/register', {
          method: 'POST',
          body: JSON.stringify({ accountName, password, confirmPassword })
        })
      },
      login(accountName, password) {
        return requestJson('/api/auth/login', {
          method: 'POST',
          body: JSON.stringify({ accountName, password })
        })
      },
      loginLegacy(username, password) {
        return requestJson('/api/auth/login', {
          method: 'POST',
          body: JSON.stringify({ username, password, legacy: true })
        })
      },
      logout(account) {
        const query = account === undefined ? '' : `?account=${account}`
        return requestJson(`/api/auth/logout${query}`, { method: 'POST', body: '{}' })
      },
      me() {
        return requestJson('/api/auth/me?resume=1')
      },
      records(account, kind) {
        const url = `/api/auth/records?account=${account}&kind=${kind}`
        const item = (id: string) => `${url}&id=${encodeURIComponent(id)}`
        return {
          async list() {
            return (await requestJson<{ records: RecordVersion[] }>(url)).records
          },
          read(id) { return requestJson(item(id)) },
          async put(id, base, data) {
            try {
              return await requestJson<{ revision: string }>(item(id), { method: 'PUT', body: JSON.stringify({ base, data }) })
            } catch (error) {
              if (error instanceof ApiRequestError && error.status === 409) return null
              throw error
            }
          }
        }
      },
      legacyHistory(account) {
        return requestJson(`/api/auth/vault?account=${encodeURIComponent(account)}`)
      },
      saveVault(data) {
        return requestJson('/api/auth/vault', {
          method: 'PUT',
          body: JSON.stringify({ data })
        })
      },
      ping() {
        return requestJson('/api/auth/ping', { method: 'POST', body: '{}' })
      }
    },
    chat: {
      send(message, conversationId, extra) {
        return requestJson<ChatReply>('/api/chat', {
          method: 'POST',
          signal: extra?.signal,
          body: JSON.stringify({
            message,
            conversationId,
            reviseSheet: extra?.reviseSheet === true,
            sheet: extra?.sheet || null,
            image: extra?.image || undefined,
            nickname: extra?.nickname || undefined,
            history: extra?.history?.length ? extra.history : undefined,
            timeZone: resolvedTimeZone()
          })
        }, extra?.image ? 60_000 : 30_000)
      },
      async stream(message, conversationId, options = {}) {
        const controller = new AbortController()
        const abort = () => controller.abort()
        if (options.signal?.aborted) abort()
        else options.signal?.addEventListener('abort', abort, { once: true })
        const timer = setTimeout(abort, 120_000)
        try {
          const headers = new Headers({ 'Content-Type': 'application/json' })
          const token = localStorage.getItem(AUTH_TOKEN_KEY)
          if (token) headers.set('Authorization', `Bearer ${token}`)
          const response = await fetch('/api/chat', {
            method: 'POST',
            headers,
            signal: controller.signal,
            body: JSON.stringify({
              message,
              conversationId,
              stream: true,
              image: options.image || undefined,
              nickname: options.nickname || undefined,
              history: options.history?.length ? options.history : undefined,
              companion: options.companion,
              timeZone: resolvedTimeZone()
            })
          })
          if (!response.ok) {
            const data = (await response.json().catch(() => null)) as { error?: { message?: string } } | null
            throw new ApiRequestError(data?.error?.message || '请求失败，请稍后再试', response.status)
          }
          // 旧后端会忽略 stream 字段，直接返回 JSON；这里按普通回复处理。
          if (!(response.headers.get('content-type') || '').includes('text/event-stream')) {
            const data = (await response.json()) as ChatReply
            if (typeof data?.reply !== 'string') throw new ApiRequestError('服务器返回的内容无法读取')
            return data
          }
          if (!response.body) throw new ApiRequestError('暂时连不上服务器，请稍后再试')
          const reader = response.body.getReader()
          const decoder = new TextDecoder()
          let buffer = ''
          let finished: ChatReply | null = null
          let failure = ''
          while (true) {
            const part = await reader.read()
            if (part.done) break
            buffer += decoder.decode(part.value, { stream: true })
            let at = buffer.indexOf('\n\n')
            while (at >= 0) {
              const frame = buffer.slice(0, at)
              buffer = buffer.slice(at + 2)
              at = buffer.indexOf('\n\n')
              let event = 'message'
              const dataLines: string[] = []
              for (const line of frame.split('\n')) {
                if (line.startsWith('event:')) event = line.slice(6).trim()
                else if (line.startsWith('data:')) dataLines.push(line.slice(5).trim())
              }
              if (!dataLines.length) continue
              let payload: { text?: string; message?: string } & Partial<ChatReply>
              try { payload = JSON.parse(dataLines.join('\n')) } catch { continue }
              if (event === 'delta' && typeof payload.text === 'string') options.onDelta?.(payload.text)
              else if (event === 'done') finished = payload as ChatReply
              else if (event === 'error') failure = payload.message || 'AI 暂时连接失败，请稍后重试'
            }
          }
          if (finished) return finished
          throw new ApiRequestError(failure || '这次没收到回复，再试一次？')
        } catch (error) {
          if (error instanceof ApiRequestError) throw error
          if (controller.signal.aborted) {
            throw new ApiRequestError(options.signal?.aborted ? '已停下，这句话还留着，可以重试' : '请求超时，请稍后重试')
          }
          throw new ApiRequestError('暂时连不上服务器，请稍后再试')
        } finally {
          clearTimeout(timer)
          options.signal?.removeEventListener('abort', abort)
        }
      }
    },
    crisis: {
      check(message, sessionId) {
        return requestJson<CrisisCheckResult>('/api/v1/crisis/check', {
          method: 'POST', body: JSON.stringify({ message, sessionId })
        }, 5000)
      },
      resources() {
        return requestJson('/api/v1/crisis/resources', {}, 5000)
      }
    },
    theater: {
      alternatives(script, index, reason, signal) {
        return requestJson<{ options: string[] }>('/api/theater/alternatives', {
          method: 'POST', signal, body: JSON.stringify({ script, index, reason })
        })
      },
      script(history, signal, reasons) {
        return requestJson<{ script: unknown | null }>('/api/theater/script', {
          method: 'POST', signal, body: JSON.stringify({ history, reasons })
        }, 70_000)
      }
    },
    ai: {
      async complete(messages, opts) {
        let httpStatus: number | null = null
        let diagnostic: AiDiagnostic = { httpStatus: null, errorType: null, stage: 'fetch' }
        try {
        const data = await requestJson<{ content?: string; contextMode?: string }>('/api/ai/chat/completions', {
          method: 'POST',
          signal: opts?.signal,
          body: JSON.stringify({
            messages,
            ...(opts?.contextMode ? { contextMode: opts.contextMode } : {}),
            temperature: opts?.temperature ?? 0.8,
            maxTokens: opts?.maxTokens ?? 400
          })
        }, 30_000, status => { httpStatus = status })
        if (opts?.contextMode && data.contextMode !== opts.contextMode) {
          throw new ApiRequestError('当前服务尚未支持完整情景上下文，请使用 V4 验收地址', httpStatus ?? undefined, 'unexpected')
        }
        const content = typeof data.content === 'string' ? data.content.trim() : ''
        if (!content) throw new ApiRequestError('AI 没有返回内容，请重试', httpStatus ?? undefined, 'empty_content')
        diagnostic = { httpStatus, errorType: null, stage: 'success' }
        return content
        } catch (error) {
          const kind = error instanceof ApiRequestError ? error.kind || 'unexpected' : 'unexpected'
          diagnostic = { httpStatus, errorType: kind, stage: kind === 'response_json' ? 'response_json' : kind === 'empty_content' ? 'content' : kind === 'http' ? 'response' : 'fetch' }
          throw error
        } finally {
          // Opt-in metadata only. An observer cannot change the API outcome.
          try { opts?.onDiagnostic?.(diagnostic) } catch { /* No raw error logging. */ }
        }
      }
    }
  }
}

/**
 * 演绎系统：用户点开演绎后，把本次聊天里讲到的经历排成默剧，剧本保存在本机。
 * 只通过 ctx（事件、chat 服务、api）与外界通信，不 import 其它 features。
 */
import type { Feature } from '../../kernel/types'
import { localRecordKey } from '../../kernel/account-records.ts'
import { THEATER_KEY, addEpisode, episodesOf, readTheater, removeTheaterSession, theaterHistory, theaterSource, type TheaterStore } from './store.mjs'
import { createPlayer, type TheaterEpisode } from './player'
import './theater.css'

const theaterKey = localRecordKey(THEATER_KEY)

export const theaterFeature: Feature = {
  id: 'theater',
  init(ctx) {
    const page = document.querySelector<HTMLElement>('#page-ai')
    const actions = page?.querySelector<HTMLElement>('.ai-header-actions')
    if (!page || !actions || document.getElementById('ai-theater-button')) return

    const button = document.createElement('button')
    button.id = 'ai-theater-button'
    button.type = 'button'
    button.className = 'ai-theater-button'
    button.setAttribute('aria-haspopup', 'dialog')
    actions.append(button)

    function load(): TheaterStore {
      try { return readTheater(localStorage.getItem(theaterKey)) } catch { return readTheater(null) }
    }
    function save(store: TheaterStore) {
      try { localStorage.setItem(theaterKey, JSON.stringify(store)) } catch { /* 存不下就跳过这一版，不影响聊天 */ }
    }

    interface Source { conversationId: string; revision: string }
    let running: (Source & { controller: AbortController }) | undefined
    let playerConversationId = ''
    const notices = new Map<string, { revision: string; text: string; retry: boolean }>()

    function currentSource() {
      const chat = ctx.services.chat?.practiceContext()
      const conversationId = chat?.conversationId ? `chat:${chat.conversationId}` : ''
      const history = theaterHistory(chat?.messages)
      const round = history.filter(message => message.role === 'user').length
      return { chat, conversationId, history, round, revision: theaterSource(history) }
    }

    function sameSource(first: Source | undefined, second: Source) {
      return first?.conversationId === second.conversationId && first.revision === second.revision
    }

    function view(source = currentSource()) {
      const { conversationId, revision, chat, round } = source
      const saved = episodesOf(load(), conversationId)
      const notice = notices.get(conversationId)
      if (!round || chat?.messages.some(message => message.riskLevel === 'high')) return { conversationId, episodes: [], status: '' }
      if (sameSource(running, source)) return { conversationId, episodes: [], status: '正在根据这段对话排演…' }
      const episodes = saved.at(-1)?.source === revision ? saved as TheaterEpisode[] : []
      return { conversationId, episodes, status: notice?.revision === revision ? notice.text : '' }
    }

    function refresh() {
      const source = currentSource()
      const { episodes, status } = view(source)
      const count = episodes.length
      button.textContent = count > 1 ? `演绎 ${count}` : '演绎'
      button.setAttribute('aria-label', count ? `观看这段对话的演绎，共 ${count} 版` : '对话演绎（这段对话还没有演绎）')
      button.dataset.busy = String(sameSource(running, source))
      if (player.isOpen()) {
        if (playerConversationId === source.conversationId) player.update(episodes, status)
        else player.close()
      }
      ctx.events.emit('theater.updated', { sessionId: source.chat?.sessionId || '' })
    }

    async function rehearse() {
      const source = currentSource()
      const { chat, conversationId, history, round, revision } = source
      if (!chat || !conversationId || !round || sameSource(running, source)) return
      if (chat.messages.some(message => message.riskLevel === 'high')) return
      const notice = notices.get(conversationId)
      if (notice?.revision === revision && !notice.retry) return
      if (episodesOf(load(), conversationId).at(-1)?.source === revision) return
      running?.controller.abort()
      const controller = new AbortController()
      const request = { conversationId, revision, controller }
      running = request
      notices.delete(conversationId)
      refresh()
      try {
        const reasons = chat.companion?.phase === 'known' ? chat.companion.reasons : undefined
        const { script } = await ctx.api.theater.script(history, controller.signal, reasons)
        if (running !== request || !sameSource(request, currentSource())) return
        if (script) {
          const store = load()
          const result = addEpisode(store, conversationId, script, { round, source: revision })
          if (result.store !== store) save(result.store)
        } else {
          notices.set(conversationId, { revision, retry: false, text: '这段对话暂时没有可演的内容。可以聊聊当时发生了什么、在场的人和说过的话。' })
        }
      } catch {
        if (running === request && !controller.signal.aborted && sameSource(request, currentSource())) {
          notices.set(conversationId, { revision, retry: true, text: '暂时没排好。可以关掉，再点一次「演绎」重试。' })
        }
      } finally {
        if (running === request) {
          running = undefined
          refresh()
        }
      }
    }

    const player = createPlayer({
      alternatives: ctx.api.theater.alternatives,
      onDeleteAll() {
        const id = playerConversationId
        if (running?.conversationId === id) {
          running.controller.abort()
          running = undefined
        }
        notices.delete(id)
        save(removeTheaterSession(load(), id))
        refresh()
      },
      onClose() {
        playerConversationId = ''
        button.setAttribute('aria-expanded', 'false')
      }
    })

    button.addEventListener('click', () => {
      void rehearse()
      const { conversationId, episodes, status } = view()
      playerConversationId = conversationId
      button.setAttribute('aria-expanded', 'true')
      player.open(episodes, status)
    })

    ctx.services.theater = {
      snapshot: view,
      ensureEpisode() { void rehearse() }
    }

    ctx.events.on('chat.contextChanged', () => {
      const source = currentSource()
      if (running && !sameSource(running, source)) {
        running.controller.abort()
        running = undefined
      }
      if (player.isOpen() && source.conversationId === playerConversationId) void rehearse()
      refresh()
    })
    ctx.events.on('navigate', () => { if (player.isOpen()) player.close() })
    refresh()
  }
}

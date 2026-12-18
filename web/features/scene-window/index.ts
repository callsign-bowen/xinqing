import type { Feature } from '../../kernel/types'
import { todayKey } from '../checkin/records.mjs'
import { SCENES, type SceneId } from './catalog'
import { createScheduleCalendar } from './schedule-calendar'
import { createForestActivities } from './forest-activities'
import { createScrapbook } from './scrapbook'
import { cloudOutline, cloudTail, sceneConversation, latestSceneMessage, hasSceneReply, sceneAnchor, placeSceneSpeech, type SceneMessage, type SceneChatProgress } from './conversation'
import './scene-window.css'
import './scene-journal.css'
import type { SceneProfileEntry } from '../../../scene-runtime/web/sceneProfileEntries'

const DEFAULT_SCENE: SceneId = 'lunar'
const SCENE_PROFILE_ENTRIES: Record<SceneProfileEntry, { trigger: string; panel: string; open: string }> = {
  mascot: { trigger: '#profile-mascot-button', panel: '#mascotSheet', open: '.open' },
  account: { trigger: '.profile-account-entry', panel: '#account-modal', open: '.account-modal-visible' },
  feedback: { trigger: '#profile-help-button', panel: '.profile-feedback', open: '[open]' },
  about: { trigger: '#profile-about-button', panel: '.nuo-about', open: '[open]' },
}
const SCENE_LOADING_TEXT = '3D页面正在加载'

export const sceneWindowFeature: Feature = {
  id: 'scene-window',
  init(ctx) {
    const page = document.querySelector<HTMLElement>('#page-ai')
    const header = page?.querySelector<HTMLElement>('.ai-header')
    const actions = header?.querySelector<HTMLElement>('.ai-header-actions')
    const messages = page?.querySelector<HTMLElement>('#ai-messages')
    const input = page?.querySelector<HTMLTextAreaElement>('#ai-input')
    const homeNav = document.querySelector<HTMLButtonElement>('.bottom-nav [data-nav="首页"]')
    const aiNav = document.querySelector<HTMLButtonElement>('.bottom-nav [data-nav="AI"]')
    if (!page || !header || !actions || !messages || !input || !homeNav || !aiNav || document.getElementById('ai-3d-button')) return
    const calendar = createScheduleCalendar()
    const forest = createForestActivities(syncSceneActivity)
    const scrapbook = createScrapbook()
    const button = document.createElement('button')
    button.id = 'ai-3d-button'; button.type = 'button'; button.className = 'ai-3d-button'
    button.textContent = '3D'; button.setAttribute('aria-label', '打开全屏 3D 场景')
    button.setAttribute('aria-controls', 'ai-scene-window')
    actions.append(button)
    const picker = document.createElement('section')
    picker.id = 'ai-3d-picker'; picker.className = 'ai-3d-picker'; picker.hidden = true
    picker.setAttribute('role', 'dialog'); picker.setAttribute('aria-label', '选择 3D 场景')
    picker.innerHTML = `<div class="ai-3d-picker-heading"><strong>选择 3D 场景</strong><button type="button" aria-label="关闭场景选择">×</button></div><div class="ai-3d-choices">${SCENES.map(scene => `<button type="button" data-scene="${scene.id}" aria-pressed="false"><strong>${scene.name}</strong><span>${scene.description}</span></button>`).join('')}</div>`
    const stage = document.createElement('section')
    stage.id = 'ai-scene-window'; stage.className = 'ai-scene-window'; stage.hidden = true
    stage.setAttribute('role', 'region'); stage.setAttribute('aria-label', '3D 场景窗口')
    stage.innerHTML = `
      <header class="ai-scene-window-bar">
        <div class="ai-scene-toolbar-heading">
          <strong class="ai-scene-name"></strong>
          <button type="button" data-scene-history aria-controls="ai-sidebar" aria-expanded="false">历史会话</button>
          <button type="button" data-scene-minimize>缩小</button>
        </div>
        <button type="button" data-scene-help>需要帮助</button>
      </header>
      <div class="ai-scene-viewport">
        <aside class="ai-scene-speech" aria-label="Nuo 的当前回复" hidden>
          <div class="ai-scene-cloud" aria-hidden="true"></div>
          <svg class="ai-scene-cloud-mobile" aria-hidden="true" focusable="false" preserveAspectRatio="none">
            <defs><linearGradient id="ai-scene-cloud-color" x2="100%" y2="100%">
              <stop class="ai-scene-cloud-light" offset="0"/>
              <stop class="ai-scene-cloud-fill" offset="1"/>
            </linearGradient></defs>
            <path fill="url(#ai-scene-cloud-color)"/>
          </svg>
          <div class="ai-scene-speech-text" tabindex="0"></div>
        </aside>
        <div class="ai-scene-latest-area" hidden>
          <button type="button" class="ai-scene-latest-toggle" data-edge="right" aria-controls="ai-scene-latest" aria-expanded="false" aria-label="history，展开本次对话记录">
            <svg viewBox="0 0 80 70" aria-hidden="true">
              <defs><radialGradient id="history-cloud-fill" cx=".44" cy=".36" r=".7"><stop offset=".42" stop-color="#fff"/><stop offset=".78" stop-color="#f3f3f2"/><stop offset="1" stop-color="#aaaeb1"/></radialGradient></defs>
              <g fill="url(#history-cloud-fill)" stroke="#a6a8aa" stroke-width=".75">
                <path d="M9 25C6 16 15 7 25 10C29 2 38 1 45 7C55 1 66 8 67 18C76 20 80 31 73 38C81 49 73 57 63 58C60 67 48 67 42 61C34 68 24 65 20 60C10 61 6 54 8 49C-1 44 0 31 9 25Z"/>
                <circle cx="7" cy="63" r="5"/>
              </g>
            </svg>
            <span lang="en">history</span>
          </button>
          <p class="ai-scene-latest-status" role="status" hidden></p>
          <div class="ai-scene-chat-panel" hidden>
            <section id="ai-scene-latest" class="ai-scene-latest" aria-labelledby="ai-scene-transcript-title" hidden>
              <header><h2 id="ai-scene-transcript-title">本次对话</h2><button type="button" class="ai-scene-transcript-close" aria-label="收起本次对话记录">×</button></header>
              <ol class="ai-scene-transcript" tabindex="0" aria-label="完整对话记录"></ol>
            </section>
          </div>
        </div>
        <div class="ai-scene-loading" role="status"><span>${SCENE_LOADING_TEXT}</span><button type="button" data-scene-retry hidden>重试</button></div>
      </div>`
    header.after(stage)
    const world = stage.querySelector<HTMLElement>('.ai-scene-viewport')!
    const toolbar = stage.querySelector<HTMLElement>('.ai-scene-window-bar')!
    const plusPanel = page.querySelector<HTMLElement>('#ai-plus-panel')!
    plusPanel.insertAdjacentHTML('beforeend', `
      <button type="button" class="ai-plus-item" data-scene-switch aria-expanded="false" aria-haspopup="dialog" aria-controls="ai-3d-picker"><span class="ai-plus-icon" aria-hidden="true">◇</span>其他场景</button>
      <button type="button" class="ai-plus-item" data-forest-activity="chime" aria-haspopup="dialog"><span class="ai-plus-icon" aria-hidden="true"><svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M12 2 3 7h18L12 2ZM6 10v5m4-5v9m4-9v12m4-12v7"/></svg></span>风铃冥想</button>
      <button type="button" class="ai-plus-item" data-forest-activity="compass" aria-haspopup="dialog"><span class="ai-plus-icon" aria-hidden="true"><svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="12" cy="12" r="10"/><path d="m17 7-3 7-7 3 3-7Z"/></svg></span>人格测试</button>
      <button type="button" class="ai-plus-item" data-scene-immersive hidden>进入全屏</button>`)
    plusPanel.querySelectorAll<HTMLButtonElement>('[data-forest-activity]').forEach(entry => {
      entry.onclick = () => openForestActivity(entry.dataset.forestActivity)
    })
    const switchScene = plusPanel.querySelector<HTMLButtonElement>('[data-scene-switch]')!
    toolbar.append(picker)
    const choices = [...picker.querySelectorAll<HTMLButtonElement>('[data-scene]')]
    const composer = page.querySelector<HTMLElement>('.ai-input-area')
    const composerPlus = composer?.querySelector<HTMLElement>('.ai-plus')
    const status = stage.querySelector<HTMLElement>('.ai-scene-loading')!
    const retry = stage.querySelector<HTMLButtonElement>('[data-scene-retry]')!
    const speech = stage.querySelector<HTMLElement>('.ai-scene-speech')!
    const speechText = stage.querySelector<HTMLElement>('.ai-scene-speech-text')!
    const mobileCloud = speech.querySelector<SVGSVGElement>('.ai-scene-cloud-mobile')!
    const mobileCloudShape = mobileCloud.querySelector('path')!
    const mobileCloudMedia = matchMedia('(pointer: coarse), (max-width: 700px)')
    const latestArea = stage.querySelector<HTMLElement>('.ai-scene-latest-area')!
    const chatPanel = latestArea.querySelector<HTMLElement>('.ai-scene-chat-panel')!
    const latestToggle = latestArea.querySelector<HTMLButtonElement>('.ai-scene-latest-toggle')!
    const latest = latestArea.querySelector<HTMLElement>('.ai-scene-latest')!
    const latestStatus = latestArea.querySelector<HTMLElement>('.ai-scene-latest-status')!
    const transcript = latest.querySelector<HTMLOListElement>('.ai-scene-transcript')!
    type TranscriptMessage = SceneMessage & { photo?: string }
    let renderedTranscript: TranscriptMessage[] = []
    composer?.before(latestArea)
    let showSpeech = true
    let lastCharacterTap = -Infinity
    let latestExpanded = false
    let progress: SceneChatProgress | undefined
    let frame: HTMLIFrameElement | undefined
    let loading: AbortController | undefined
    let diaryObserver: MutationObserver | undefined
    let profileObserver: MutationObserver | undefined
    let timeout: ReturnType<typeof setTimeout> | undefined
    let resumeSerial = 0
    let pendingResume = 0
    let resumeTimer: ReturnType<typeof setTimeout> | undefined
    function cancelResumeCheck() {
      clearTimeout(resumeTimer); resumeTimer = undefined
    }
    function checkResumedFrame() {
      if (!pendingResume || resumeTimer !== undefined) return
      command('confirm-frame', pendingResume)
      resumeTimer = setTimeout(() => {
        command('active', false); command('active', true)
        command('confirm-frame', pendingResume)
        resumeTimer = setTimeout(failed, 6000)
      }, 2000)
    }
    let awaitingFirstFrame = false
    let loadFrame = 0
    let chatPaint = 0
    let interactionTimer: ReturnType<typeof setTimeout> | undefined
    let chatPriority = false
    let selected: SceneId | undefined
    let anchor: ReturnType<typeof sceneAnchor>
    let speechPosition: ReturnType<typeof placeSceneSpeech>
    let speechFrame = 0
    let speechMetrics: {
      width: number
      height: number
      area: Parameters<typeof placeSceneSpeech>[1]
      bubble: Parameters<typeof placeSceneSpeech>[2]
      cloudOutline: string
    } | undefined
    const visible = () => !stage.hidden && page.classList.contains('ai-page-visible') && !document.hidden
    const fullscreen = () => page.hasAttribute('data-scene-fullscreen')
    const command = (command: string, value?: unknown) => frame?.contentWindow?.postMessage({ type: 'xinqing-3d:command', command, value }, location.origin)
    let lastLunarPlacement = ''
    function syncLunarExplorationPlacement() {
      if (!fullscreen() || !frame?.isConnected) return
      const area = world.getBoundingClientRect()
      if (!area.width || !area.height) return
      const inputBounds = composer?.getBoundingClientRect()
      const sendBounds = composer?.querySelector('.ai-send')?.getBoundingClientRect()
      const toolbarBounds = toolbar.getBoundingClientRect()
      const latestBounds = latestArea.hidden ? undefined : chatPanel.getBoundingClientRect()
      const exploring = stage.hasAttribute('data-lunar-exploring')
      const roomBesideTranscript = latestBounds && latestBounds.right + 100 < (sendBounds?.right ?? area.right)
      const useChatPanelTop = latestBounds?.height && (latest.hidden ? !roomBesideTranscript : roomBesideTranscript)
      const inputTop = inputBounds?.height
        ? Math.min(inputBounds.top, !exploring && useChatPanelTop ? latestBounds.top : inputBounds.top) : area.bottom
      const placement = {
        bottom: Math.max(exploring ? 4 : 12, Math.round(area.bottom - inputTop + (exploring ? 4 : 8))),
        right: sendBounds?.width ? Math.max(12, Math.round(area.right - sendBounds.right)) : 12,
        hintTop: toolbarBounds.height ? Math.max(12, Math.round(toolbarBounds.bottom - area.top + 8)) : 12,
        hintLeft: toolbarBounds.width ? Math.max(12, Math.round(toolbarBounds.left - area.left)) : 12,
      }
      const signature = JSON.stringify(placement)
      if (signature === lastLunarPlacement) return
      lastLunarPlacement = signature
      command('lunar-exploration-placement', placement)
    }
    function queueSpeechPosition(measure = false) {
      if (measure) speechMetrics = undefined
      if (speech.hidden || !anchor?.visible) {
        delete speech.dataset.side
        return
      }
      if (!speechFrame) speechFrame = requestAnimationFrame(updateSpeechPosition)
    }
    function updateSpeechPosition() {
      speechFrame = 0
      if (speech.hidden || !anchor?.visible) return
      if (!speechMetrics) {
        const viewport = world.getBoundingClientRect()
        const gutter = fullscreen() ? Math.max(14, toolbar.getBoundingClientRect().left - viewport.left) : 14
        speech.style.setProperty('--cloud-available-width', `${Math.max(0, viewport.width - 2 * gutter)}px`)
        const lowerEdges = [fullscreen() ? composer : null, latestArea.hidden ? null : latestArea]
          .map(control => control?.getBoundingClientRect())
          .filter((rect): rect is DOMRect => Boolean(rect?.height))
        const top = fullscreen() ? Math.max(12, toolbar.getBoundingClientRect().bottom - viewport.top + 12) : 10
        const bottom = Math.min(viewport.height, ...lowerEdges.map(rect => rect.top - viewport.top)) - 12
        const room = bottom - top
        // A narrow full-screen view may need to place the cloud above or below the head.
        const narrow = fullscreen() && viewport.width < 750
        const textLimit = narrow ? 162 : fullscreen() ? 216 : 112
        const textRoom = narrow ? room / 2 - 70 : room - 52
        const lineHeight = Number.parseFloat(getComputedStyle(speechText).lineHeight)
        const lines = Math.max(1, Math.floor(Math.min(textLimit, textRoom, (room - 2) * .6) / lineHeight))
        const maxText = lines * lineHeight
        speech.style.setProperty('--cloud-text-height', `${maxText}px`)
        // Keep the text rectangle inside the scalloped outline even for tall replies.
        const verticalInset = Math.max(12, Math.ceil(speechText.clientHeight / 3))
        speech.style.setProperty('--cloud-text-inset', `${verticalInset}px`)
        const bubble = { width: speech.offsetWidth, height: speech.offsetHeight }
        speechMetrics = {
          width: viewport.width,
          height: viewport.height,
          area: { left: gutter, right: viewport.width - gutter, top, bottom },
          bubble,
          cloudOutline: mobileCloudMedia.matches ? cloudOutline(bubble.width, bubble.height) : ''
        }
        if (mobileCloudMedia.matches) mobileCloud.setAttribute('viewBox', `-11 -11 ${bubble.width + 22} ${bubble.height + 22}`)
      }
      const { width, height, area, bubble } = speechMetrics
      const bounds = anchor.bounds
      const model = bounds && { left: bounds.left * width, right: bounds.right * width, top: bounds.top * height, bottom: bounds.bottom * height }
      speechPosition = placeSceneSpeech({ x: anchor.x * width, y: anchor.y * height }, area, bubble, speechPosition?.side, selected === 'lunar', model)
      if (!speechPosition) { delete speech.dataset.side; return }
      const { x, y, side, tail } = speechPosition
      if (speech.dataset.side !== side) speech.dataset.side = side
      speech.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`
      speech.style.setProperty('--cloud-tail', `${tail.toFixed(1)}px`)
      if (mobileCloudMedia.matches) {
        const outline = speechMetrics.cloudOutline + cloudTail(side, tail, bubble.width, bubble.height)
        if (mobileCloudShape.getAttribute('d') !== outline) mobileCloudShape.setAttribute('d', outline)
      }
    }
    mobileCloudMedia.addEventListener('change', () => queueSpeechPosition(true))
    const speechSize = new ResizeObserver(() => {
      queueSpeechPosition(true)
      syncLunarExplorationPlacement()
    })
    for (const element of [world, speech, toolbar, composer, latestArea]) if (element) speechSize.observe(element)
    function syncKeyboard() {
      if (!fullscreen()) return
      const viewport = window.visualViewport
      const offset = viewport && viewport.scale === 1 ? Math.max(0, document.documentElement.clientHeight - viewport.height - viewport.offsetTop) : 0
      page!.style.setProperty('--scene-keyboard', `${offset}px`)
      queueSpeechPosition(true)
      syncLunarExplorationPlacement()
    }
    const immersiveButton = plusPanel.querySelector<HTMLButtonElement>('[data-scene-immersive]')!
    const root = document.documentElement
    const theme = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')
    let previousColor: string | undefined
    let ownsFullscreen = false
    let autoFullscreenUsed = false
    const exitViewport = document.createElement('button')
    exitViewport.type = 'button'
    exitViewport.className = 'scene-exit-viewport'
    exitViewport.textContent = '退出全屏'
    stage.append(exitViewport)
    exitViewport.addEventListener('click', () => {
      leaveImmersive()
      composerPlus?.focus({ preventScroll: true })
    })
    function enterImmersive(manual = false) {
      function useViewport() {
        if (!manual || !visible() || !fullscreen()) return
        if (!plusPanel.hidden) composerPlus?.click()
        page!.setAttribute('data-scene-immersive', '')
        exitViewport.focus({ preventScroll: true })
      }
      if (document.fullscreenElement) return
      if (!document.fullscreenEnabled || (navigator.userActivation && !navigator.userActivation.isActive)) {
        useViewport()
        return
      }
      autoFullscreenUsed = true
      void root.requestFullscreen({ navigationUI: 'hide' }).then(() => {
        ownsFullscreen = true
        if (!visible()) leaveImmersive()
      }).catch(useViewport)
    }
    function leaveImmersive() {
      page!.removeAttribute('data-scene-immersive')
      if (ownsFullscreen && document.fullscreenElement === root) void document.exitFullscreen().catch(() => {})
      ownsFullscreen = false
    }
    immersiveButton.hidden = !matchMedia('(pointer: coarse)').matches
    immersiveButton.addEventListener('click', () => {
      if (ownsFullscreen) leaveImmersive()
      else enterImmersive(true)
    })
    document.addEventListener('fullscreenchange', () => {
      if (!document.fullscreenElement) ownsFullscreen = false
      immersiveButton.textContent = document.fullscreenElement ? '退出全屏' : '进入全屏'
      syncKeyboard()
    })
    function setFullscreen(value: boolean) {
      page!.toggleAttribute('data-scene-fullscreen', value)
      if (value && matchMedia('(pointer: coarse)').matches) {
        if (theme && previousColor === undefined) {
          previousColor = theme.content
          theme.content = '#15171d'
        }
      } else if (!value) {
        leaveImmersive()
        if (theme && previousColor !== undefined) theme.content = previousColor
        previousColor = undefined
      }
      if (value) syncKeyboard()
      else page!.style.removeProperty('--scene-keyboard')
      queueSpeechPosition(true)
    }
    /** 场景里的电视正在播放时，把当前这段对话的演绎送进去；排好新一版时再送一次。 */
    function sendTheater() {
      if (stage.dataset.watching !== 'true') return
      command('theater', ctx.services.theater?.snapshot())
    }
    function renderTranscript(turns: TranscriptMessage[]) {
      if (turns.length === renderedTranscript.length && turns.every((turn, index) => {
        const previous = renderedTranscript[index]
        return previous.kind === turn.kind && previous.text === turn.text && previous.photo === turn.photo
      })) return
      const scrollTop = transcript.scrollTop
      const atEnd = scrollTop > 0 && transcript.scrollHeight - transcript.clientHeight - scrollTop <= 2
      renderedTranscript = turns
      transcript.replaceChildren(...turns.map(turn => {
        const row = document.createElement('li')
        row.dataset.speaker = turn.kind === 'user' ? 'user' : 'assistant'
        if (turn.photo) {
          const photo = document.createElement('img')
          photo.src = turn.photo
          photo.alt = '你发送的图片'
          row.append(photo)
        }
        if (turn.text) {
          const text = document.createElement('p')
          text.textContent = turn.text
          row.append(text)
        }
        return row
      }))
      transcript.scrollTop = atEnd ? transcript.scrollHeight : scrollTop
    }
    function syncSpeech() {
      if (!selected || !visible()) return
      const items: TranscriptMessage[] = []
      const turns: TranscriptMessage[] = []
      for (const element of messages!.children) {
        if (element.matches('.ai-send-error')) {
          items.push({ kind: 'error', text: element.querySelector('.ai-send-error-detail')?.textContent || '' })
        } else if (element.matches('.ai-typing-message')) {
          items.push({ kind: 'pending', text: '' })
        } else if (element.matches('.ai-user, .ai-assistant')) {
          const kind = element.matches('.ai-user') ? 'user' : element.hasAttribute('data-scene-invitation') ? 'scene-invitation' : 'assistant'
          const text = element.querySelector('.ai-message-bubble')?.textContent || ''
          const photo = element.querySelector<HTMLImageElement>('.ai-message-photo')?.src
          items.push({ kind, text: text || (photo ? '[图片]' : '') })
          if (text.trim() || photo) turns.push({ kind, text, photo })
        }
      }
      const view = sceneConversation(items, progress?.pending === true)
      const waitingForScene = stage.dataset.state !== 'ready' || Boolean(stage.dataset.companion)
      const current = latestSceneMessage(items)
      const fallbackText = view.state === 'thinking' || view.state === 'error' || (waitingForScene && view.state === 'invitation')
        ? view.text : ''
      const watching = stage.dataset.watching === 'true'
      const overviewOpen = stage.hasAttribute('data-lunar-overview')
      latestArea.hidden = watching || overviewOpen || (!current && !fallbackText)
      latestStatus.hidden = !fallbackText || (Boolean(current) && !(waitingForScene && view.state === 'error'))
      if (!latestStatus.hidden && latestStatus.textContent !== fallbackText) latestStatus.textContent = fallbackText
      const expanded = !latestArea.hidden && Boolean(current) && latestExpanded
      latestToggle.setAttribute('aria-expanded', String(expanded))
      latestToggle.hidden = expanded || !current
      if (!expanded && !latestArea.hidden && current && latest.contains(document.activeElement)) {
        latestToggle.focus({ preventScroll: true })
      }
      const opening = expanded && latest.hidden
      latest.hidden = !expanded
      chatPanel.hidden = !expanded
      if (expanded) {
        renderTranscript(turns)
        if (opening) transcript.scrollTop = transcript.scrollHeight
      }
      const previousText = speechText.textContent || ''
      const textChanged = previousText !== view.text
      if (textChanged) {
        speechText.textContent = view.text
        if (speech.dataset.state !== view.state || !view.text.startsWith(previousText)) speechText.scrollTop = 0
      }
      speech.dataset.state = view.state
      const hide = expanded || !showSpeech || watching || overviewOpen || waitingForScene || stage.dataset.workbench === 'true' || stage.dataset.sceneProfileMenu === 'true'
      const visibilityChanged = speech.hidden !== hide
      speech.hidden = hide
      queueSpeechPosition(textChanged || visibilityChanged)
    }
    /** 告诉场景里的伙伴聊天进行到哪一步：打字 → 在听，等回复 → 在想；回复出来由 'reply' 触发“在说”。 */
    let lastMood = ''
    function syncChatMood() {
      if (stage.dataset.state !== 'ready') return
      const pending = progress?.pending === true
      const mood = pending ? 'think' : input!.value.trim() && document.activeElement === input ? 'listen' : 'idle'
      if (mood !== lastMood) { lastMood = mood; command('chat', mood) }
    }
    function syncChatProgress() {
      const current = ctx.services.chat?.practiceContext()
      if (!current) return
      const next = { sessionId: current.conversationId, pending: current.pending, assistantCount: current.messages.filter(turn => turn.role === 'assistant').length }
      if (progress && progress.sessionId !== next.sessionId) latestExpanded = false
      if (hasSceneReply(progress, next) && visible() && stage.dataset.state === 'ready') {
        showSpeech = true
        command('reply')
      }
      progress = next
      syncChatMood()
      syncChatPriority()
      queueChatPaint()
      if (stage.dataset.watching === 'true') ctx.services.theater?.ensureEpisode()
    }
    function queueChatPaint() {
      if (!visible() || chatPaint) return
      chatPaint = requestAnimationFrame(() => { chatPaint = 0; syncSpeech() })
    }
    function syncChatPriority(force = false) {
      const next = visible() && (interactionTimer !== undefined || progress?.pending === true)
      if (force || chatPriority !== next) {
        chatPriority = next
        command('chat-priority', next)
        syncLoadTimeout()
      }
    }
    function prioritizeInteraction() {
      if (!visible()) return
      clearTimeout(interactionTimer)
      interactionTimer = setTimeout(() => {
        interactionTimer = undefined
        syncChatPriority()
      }, 450)
      syncChatPriority()
    }
    function closePicker(focus = false) {
      picker.hidden = true; switchScene.setAttribute('aria-expanded', 'false')
      if (focus) composerPlus?.focus({ preventScroll: true })
    }
    function dismissMenu(focus = false) {
      if (!picker.hidden) closePicker(focus)
      else return false
      return true
    }
    const parked = new Map<SceneId, {
      frame: HTMLIFrameElement
      listener: AbortController
      state: string
      attributes: Map<string,string>
      point: typeof anchor
      initializing: boolean
    }>()
    const flags = ['data-companion','data-watching','data-workbench','data-scene-profile-menu','data-lunar-overview','data-lunar-exploring']
    function discard(id: SceneId) {
      const saved = parked.get(id)
      saved?.listener.abort(); saved?.frame.remove(); parked.delete(id)
    }
    function release(keep = false) {
      forest.close()
      lastCharacterTap = -Infinity
      showSpeech = true
      calendar.close()
      scrapbook.close()
      if (profileObserver) { profileObserver.disconnect(); profileObserver = undefined; page!.inert = false }
      diaryObserver?.disconnect(); diaryObserver = undefined
      const journal = document.getElementById('history-modal')
      journal?.removeAttribute('data-scene-diary')
      journal?.removeAttribute('data-lunar-diary')
      cancelResumeCheck()
      if (pendingResume) { stage.dataset.state = 'ready'; pendingResume = 0 }
      if (keep && selected && frame?.isConnected && loading) {
        command('active', false)
        frame.inert = true; frame.style.visibility = 'hidden'
        const attributes = new Map<string,string>()
        for (const key of flags) if (stage.hasAttribute(key)) attributes.set(key, stage.getAttribute(key)!)
        parked.set(selected, { frame, listener: loading, state: stage.dataset.state || 'loading', attributes, point: anchor, initializing: awaitingFirstFrame })
      } else {
        command('dispose'); loading?.abort(); frame?.remove()
      }
      clearTimeout(timeout); frame = undefined; loading = undefined
      awaitingFirstFrame = false
      cancelAnimationFrame(loadFrame); loadFrame = 0
      cancelAnimationFrame(chatPaint); chatPaint = 0
      speech.hidden = latestArea.hidden = true
      latestExpanded = false
      cancelAnimationFrame(speechFrame); speechFrame = 0
      anchor = speechPosition = speechMetrics = undefined
      delete speech.dataset.side
      delete stage.dataset.watching
      delete stage.dataset.companion
      delete stage.dataset.workbench
      delete stage.dataset.sceneProfileMenu
      stage.removeAttribute('data-lunar-overview')
      stage.removeAttribute('data-lunar-exploring')
    }
    function hideScene() {
      forest.close()
      dismissMenu()
      calendar.close()
      scrapbook.close()
      stage.hidden = true
      speech.hidden = latestArea.hidden = true
      setFullscreen(false)
      button.hidden = false
      syncSceneActivity()
    }
    function minimizeScene() {
      hideScene()
      homeNav!.click()
      homeNav!.focus({ preventScroll: true })
    }
    function openForestActivity(activity: unknown) {
      if (selected !== 'forest' || !sceneActive() || calendar.isOpen || scrapbook.isOpen) return
      if (activity !== 'chime' && activity !== 'compass') return
      dismissMenu()
      if (!plusPanel.hidden) {
        composerPlus?.click()
        composerPlus?.focus({ preventScroll: true })
      }
      forest.open(activity)
    }
    function openSceneCalendar() {
      if (!visible()) return
      dismissMenu()
      const origin = frame
      calendar.open(() => {
        if (frame === origin) command('leave-screen')
      })
    }
    ctx.events.on('journal.openArchive', () => scrapbook.open(() => {}))
    function openSceneProfile(entry: unknown): void {
      if (!visible() || profileObserver || typeof entry !== 'string' || !Object.hasOwn(SCENE_PROFILE_ENTRIES, entry)) return
      const { trigger, panel, open } = SCENE_PROFILE_ENTRIES[entry as SceneProfileEntry]
      const control = document.querySelector<HTMLButtonElement>(trigger)
      const modal = document.querySelector<HTMLElement>(panel)
      if (!control || !modal || modal.matches(open)) return
      control.click()
      if (!modal.matches(open)) return
      const wasInert = page!.inert
      page!.inert = true
      if (!modal.contains(document.activeElement)) modal.querySelector<HTMLElement>('button')?.focus({ preventScroll: true })
      profileObserver = new MutationObserver(() => {
        if (modal.matches(open)) return
        profileObserver?.disconnect(); profileObserver = undefined
        page!.inert = wasInert
        syncSceneActivity()
        frame?.focus({ preventScroll: true })
      })
      profileObserver.observe(modal, { attributes: true, attributeFilter: ['open', 'class'] })
      syncSceneActivity()
    }
    function failed() {
      release()
      stage.dataset.state = 'error'; status.hidden = false; retry.hidden = false
      status.querySelector('span')!.textContent = '暂时无法显示 3D，仍可继续聊天。'
      syncSpeech()
    }
    const sceneActive = () => visible() && !forest.isOpen && !profileObserver && !page.classList.contains('ai-drawer-visible')
    function syncLoadTimeout() {
      if (stage.dataset.state !== 'loading' || !frame?.isConnected) return
      clearTimeout(timeout)
      if (sceneActive()) {
        timeout = setTimeout(failed, awaitingFirstFrame ? 12000 : 90000)
      }
    }
    function syncSceneActivity() {
      const active = sceneActive()
      if (!active) { cancelResumeCheck(); command('active', false) }
      syncChatPriority()
      if (active) { command('active', true); checkResumedFrame() }
      syncLoadTimeout()
      if (active && frame && !frame.isConnected && !loadFrame) {
        loadFrame = requestAnimationFrame(() => {
          loadFrame = requestAnimationFrame(() => {
            loadFrame = 0
            if (sceneActive() && frame && !frame.isConnected) {
              world.prepend(frame)
              syncSceneActivity()
            }
          })
        })
      }
    }
    function choose(id: SceneId, duringStartup = false) {
      const scene = SCENES.find(item => item.id === id)!
      dismissMenu(); release(true); selected = id; stage.hidden = false
      button.hidden = true
      stage.dataset.scene = id; stage.dataset.state = 'loading'
      if (id === 'lunar') stage.dataset.companion = 'loading'
      setFullscreen(true)
      stage.querySelector('.ai-scene-name')!.textContent = scene.name
      speech.setAttribute('aria-label', `${scene.character} · Nuo 的当前回复`)
      status.hidden = false; retry.hidden = true; status.querySelector('span')!.textContent = SCENE_LOADING_TEXT
      choices.forEach(choice => choice.setAttribute('aria-pressed', String(choice.dataset.scene === id)))
      syncSpeech()
      const saved = parked.get(id)
      if (saved) {
        parked.delete(id); frame = saved.frame; loading = saved.listener
        frame.inert = false; frame.style.visibility = ''
        for (const key of flags) stage.removeAttribute(key)
        for (const [key,value] of saved.attributes) stage.setAttribute(key,value)
        stage.dataset.state = saved.state; awaitingFirstFrame = saved.initializing
        if (id === 'lunar' && saved.state === 'ready') {
          pendingResume = ++resumeSerial
          stage.dataset.state = 'resuming'
        }
        status.hidden = stage.dataset.state === 'ready'; anchor = saved.point
        lastLunarPlacement = ''; lastMood = ''
        syncSceneActivity(); syncChatPriority(true); syncLunarExplorationPlacement(); syncSpeech(); syncChatMood()
        if (stage.dataset.watching === 'true') sendTheater()
        return
      }
      const lifetime = new AbortController(); loading = lifetime
      const next = document.createElement('iframe'); frame = next
      next.title = `${scene.name} 3D 场景`; next.className = 'ai-scene-frame'
      next.addEventListener('load', () => {
        next.contentDocument?.addEventListener('click', event => {
          if (event.isTrusted && frame === next && sceneActive() && fullscreen() && !autoFullscreenUsed
            && matchMedia('(pointer: coarse)').matches) enterImmersive()
        }, { capture: true, passive: true, signal: lifetime.signal })
      }, { signal: lifetime.signal })
      next.src = `${import.meta.env.BASE_URL}scene-runtime/viewer.html?scene=${id}`
      window.addEventListener('message', event => {
        if (event.origin !== location.origin || event.source !== next.contentWindow) return
        if (frame !== next) {
          const saved = parked.get(id)
          if (saved?.frame !== next) return
          switch (event.data?.type) {
            case 'xinqing-3d:ready': saved.state = 'ready'; saved.initializing = false; break
            case 'xinqing-3d:initialized': saved.initializing = true; break
            case 'xinqing-3d:companion':
              if (event.data.available) saved.attributes.delete('data-companion')
              else saved.attributes.set('data-companion','unavailable')
              break
            case 'xinqing-3d:error': discard(id); break
          }
          return
        }
        if (event.data?.type === 'xinqing-3d:mounted') {
          stage.removeAttribute('data-lunar-exploring')
          if (stage.hasAttribute('data-lunar-overview')) {
            stage.removeAttribute('data-lunar-overview')
            syncSpeech()
          }
          lastLunarPlacement = ''
          syncLunarExplorationPlacement()
          syncChatPriority(true)
          syncSceneActivity()
        }
        if (event.data?.type === 'xinqing-3d:initialized') {
          awaitingFirstFrame = true
          syncSceneActivity()
        }
        const confirmed = event.data?.type === 'xinqing-3d:frame-confirmed' && pendingResume !== 0 && event.data.token === pendingResume
        if (confirmed || (event.data?.type === 'xinqing-3d:ready' && !pendingResume)) {
          cancelResumeCheck(); pendingResume = 0
          awaitingFirstFrame = false
          clearTimeout(timeout); stage.dataset.state = 'ready'; status.hidden = true
          command('active', sceneActive()); syncSpeech()
          syncLunarExplorationPlacement()
          lastMood = ''; syncChatMood()
          if (speech.dataset.state === 'invitation') command('reply')
        }
        if (event.data?.type === 'xinqing-3d:companion') {
          if (event.data.available) delete stage.dataset.companion
          else stage.dataset.companion = 'unavailable'
          lastMood = ''; syncChatMood(); syncSpeech()
        }
        if (event.data?.type === 'xinqing-3d:error') { clearTimeout(timeout); failed() }
        if (event.data?.type === 'xinqing-3d:close') dismissMenu(true)
        if (event.data?.type === 'xinqing-3d:activate') {
          const now = performance.now()
          if (now - lastCharacterTap <= 700) {
            showSpeech = false
            syncSpeech()
          }
          lastCharacterTap = now
        }
        if (event.data?.type === 'xinqing-3d:open-calendar') openSceneCalendar()
        if (id === 'forest' && event.data?.type === 'xinqing-3d:forest-activity') openForestActivity(event.data.activity)
        if ((id === 'ocean' || id === 'lunar' || id === 'forest') && event.data?.type === 'xinqing-3d:scene-profile-menu') {
          stage.dataset.sceneProfileMenu = String(event.data.open === true)
          syncSpeech()
        }
        if ((id === 'ocean' || id === 'lunar' || id === 'forest') && event.data?.type === 'xinqing-3d:open-scene-profile') openSceneProfile(event.data.entry)
        if (id === 'lunar' && event.data?.type === 'xinqing-3d:workbench') {
          stage.dataset.workbench = String(event.data.focused === true)
          syncSpeech()
        }
        if (id === 'lunar' && event.data?.type === 'xinqing-3d:lunar-overview') {
          const open = event.data.open === true
          stage.toggleAttribute('data-lunar-overview', open)
          if (open) dismissMenu()
          syncSpeech()
        }
        if (id === 'lunar' && event.data?.type === 'xinqing-3d:lunar-exploring') {
          const open = event.data.open === true
          stage.toggleAttribute('data-lunar-exploring', open)
          syncLunarExplorationPlacement()
        }
        if (id === 'lunar' && event.data?.type === 'xinqing-3d:lunar-actions-open') {
          latestExpanded = false
          syncSpeech()
        }
        const fromScrapbook = id === 'lunar' && event.data?.type === 'xinqing-3d:open-scrapbook'
        if (fromScrapbook || (event.data?.type === 'xinqing-3d:open-diary' && (id === 'lunar' || id === 'ocean' || id === 'forest'))) {
          const returnToScene = fromScrapbook ? 'leave-screen' : 'close-diary'
          const journal = document.getElementById('history-modal')
          if (diaryObserver) return
          if (!visible() || !journal || journal.classList.contains('history-modal-visible')) { command(returnToScene); return }
          dismissMenu()
          if (id === 'lunar') journal.dataset.lunarDiary = ''
          else journal.dataset.sceneDiary = id
          let opened = false
          diaryObserver = new MutationObserver(() => {
            if (journal.classList.contains('history-modal-visible')) { opened = true; return }
            if (!opened) return
            diaryObserver?.disconnect(); diaryObserver = undefined
            delete journal.dataset.sceneDiary
            delete journal.dataset.lunarDiary
            command(returnToScene)
          })
          diaryObserver.observe(journal, { attributes: true, attributeFilter: ['class'] })
          ctx.events.emit('journal.openDay', { day: todayKey() })
        }
        if (event.data?.type === 'xinqing-3d:screen') {
          if (event.data.state === 'watching') {
            stage.dataset.watching = 'true'
            if ((selected === 'ocean' && event.data.id === 'ocean-crystal')
              || (selected === 'forest' && event.data.id === 'forest-shadow-stage')
              || (selected === 'lunar' && event.data.id === 'lunar-tv')) ctx.services.theater?.ensureEpisode()
            sendTheater()
          } else delete stage.dataset.watching
          syncSpeech()
        }
        if (event.data?.type === 'xinqing-3d:anchor') {
          const point = sceneAnchor(event.data)
          if (point && (point.visible !== anchor?.visible || point.x !== anchor.x || point.y !== anchor.y ||
            point.bounds?.left !== anchor.bounds?.left || point.bounds?.right !== anchor.bounds?.right ||
            point.bounds?.top !== anchor.bounds?.top || point.bounds?.bottom !== anchor.bounds?.bottom)) {
            anchor = point
            queueSpeechPosition()
          }
        }
      }, { signal: lifetime.signal })
      next.addEventListener('error', () => frame === next ? failed() : discard(id), { signal: lifetime.signal })
      if (duringStartup && sceneActive()) world.prepend(next)
      syncSceneActivity()
    }
    function openDefaultScene(duringStartup = false) {
      if (!selected) choose(DEFAULT_SCENE, duringStartup)
      else {
        stage.hidden = false
        button.hidden = true
        setFullscreen(true)
        syncSpeech()
        syncSceneActivity()
      }
    }
    const unsubscribeEntry = ctx.events.on('app.entered', () => {
      aiNav.click()
      openDefaultScene(true)
    })
    button.addEventListener('click', () => openDefaultScene())
    switchScene.addEventListener('click', () => {
      if (!picker.hidden) { closePicker(true); return }
      if (!plusPanel.hidden) composerPlus?.click()
      picker.hidden = false
      switchScene.setAttribute('aria-expanded', 'true')
      const activeChoice = choices.find(choice => choice.dataset.scene === selected) ?? choices[0]
      activeChoice?.focus()
    })
    picker.querySelector('.ai-3d-picker-heading button')!.addEventListener('click', () => closePicker(true))
    choices.forEach(choice => choice.addEventListener('click', () => {
      const id = choice.dataset.scene as SceneId
      if (id === selected) closePicker(true)
      else choose(id)
    }))
    stage.querySelector('[data-scene-minimize]')!.addEventListener('click', minimizeScene)
    stage.querySelector('[data-scene-history]')!.addEventListener('click', () => dismissMenu())
    stage.querySelector('[data-scene-help]')!.addEventListener('click', () => header.querySelector<HTMLButtonElement>('.crisis-button')?.click())
    let drag: { id: number; x: number; y: number; left: number; top: number; moved: boolean } | undefined
    let suppressDragClick = false
    const cloudShape = latestToggle.querySelector('path')!
    const cloudDot = latestToggle.querySelector('circle')!
    const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)')
    // Corresponding cubic segments run around both silhouettes from the top.
    const leftCloud = [45,7,55,1,66,8,67,18,76,20,80,31,73,38,81,49,73,57,63,58,60,67,48,67,42,61,34,68,24,65,20,60,10,61,6,54,8,49,-1,44,0,31,9,25,6,16,15,7,25,10,29,2,38,1,45,7]
    const rightCloud = Array.from({length: leftCloud.length}, (_, i) =>
      i % 2 ? leftCloud[leftCloud.length - i] : 80 - leftCloud[leftCloud.length - 2 - i])
    function shapeCloud(progress: number, pull = 0) {
      const points = leftCloud.map((v, i) => {
        const value = v + (rightCloud[i] - v) * progress
        return i % 2 ? value : value + pull * Math.sin(Math.PI * leftCloud[i + 1] / 70)
      })
      cloudShape.setAttribute('d', 'M' + points.slice(0, 2).join(' ') + 'C' + points.slice(2).join(' ') + 'Z')
      cloudDot.setAttribute('cx', String(7 + 66 * progress))
      cloudDot.setAttribute('cy', String(63 + 2 * Math.sin(Math.PI * progress)))
    }
    shapeCloud(1)
    let settling: Animation | undefined
    let shapeFrame = 0
    let cloudProgress = 1, cloudPull = 0, previousX = 0
    latestToggle.addEventListener('pointerdown', event => {
      if (!event.isPrimary || event.button !== 0) return
      const rect = latestToggle.getBoundingClientRect()
      if (settling?.playState === 'running') {
        latestToggle.style.left = rect.left + 'px'
        settling.cancel()
      }
      cancelAnimationFrame(shapeFrame)
      previousX = event.clientX
      drag = { id: event.pointerId, x: event.clientX, y: event.clientY, left: rect.left, top: rect.top, moved: false }
      suppressDragClick = false
      latestToggle.setPointerCapture(event.pointerId)
    })
    latestToggle.addEventListener('pointermove', event => {
      if (!drag || drag.id !== event.pointerId) return
      const dx = event.clientX - drag.x, dy = event.clientY - drag.y
      if (!drag.moved && Math.hypot(dx, dy) < 6) return
      drag.moved = true
      const maxLeft = document.documentElement.clientWidth - latestToggle.offsetWidth
      const left = Math.max(0, Math.min(maxLeft, drag.left + dx))
      latestToggle.style.left = left + 'px'
      cloudProgress = left / Math.max(1, maxLeft)
      cloudPull = reducedMotion.matches ? 0 : Math.max(-4, Math.min(4, (event.clientX - previousX) * .35))
      previousX = event.clientX
      shapeCloud(cloudProgress, cloudPull)
      latestToggle.style.setProperty('--tab-y', (drag.top + dy) + 'px')
    })
    function dock(event: PointerEvent) {
      if (!drag || drag.id !== event.pointerId) return
      if (drag.moved) {
        const rect = latestToggle.getBoundingClientRect()
        latestToggle.dataset.edge = rect.left + rect.width / 2 < document.documentElement.clientWidth / 2 ? 'left' : 'right'
        latestToggle.style.setProperty('--tab-y', rect.top + 'px')
        latestToggle.style.removeProperty('left')
        const atRight = latestToggle.dataset.edge === 'right'
        const target = atRight ? 1 : 0
        const distance = rect.left - (atRight ? document.documentElement.clientWidth - rect.width : 0)
        if (!reducedMotion.matches) {
          settling = latestToggle.animate([
            { transform: `translateX(${distance}px)` },
            { transform: 'translateX(0)', offset: .72 },
            { transform: `translateX(${atRight ? -2 : 2}px)`, offset: .84 },
            { transform: 'translateX(0)' }
          ], { duration: 300, easing: 'ease-out' })
          const start = performance.now(), from = cloudProgress, pull = cloudPull
          const settleShape = (now: number) => {
            const remaining = Math.pow(1 - Math.min(1, (now - start) / 240), 2)
            cloudProgress = target + (from - target) * remaining
            shapeCloud(cloudProgress, pull * remaining)
            if (remaining > 0) shapeFrame = requestAnimationFrame(settleShape)
          }
          shapeFrame = requestAnimationFrame(settleShape)
        } else shapeCloud(target)
        suppressDragClick = true
      } else {
        latestToggle.style.removeProperty('left')
        shapeCloud(latestToggle.dataset.edge === 'right' ? 1 : 0)
      }
      drag = undefined
    }
    latestToggle.addEventListener('pointerup', dock)
    latestToggle.addEventListener('lostpointercapture', dock)
    latestToggle.addEventListener('pointercancel', dock)
    latestToggle.addEventListener('click', event => {
      if (suppressDragClick && event.detail !== 0) return
      latestExpanded = true
      if (stage.hasAttribute('data-lunar-exploring')) command('collapse-lunar-actions')
      syncSpeech()
      if (!latest.hidden && event.detail === 0) transcript.focus({ preventScroll: true })
    })
    latest.querySelector('.ai-scene-transcript-close')!.addEventListener('click', () => {
      latestExpanded = false
      syncSpeech()
    })
    retry.addEventListener('click', () => { if (selected) choose(selected) })
    document.addEventListener('pointerdown', event => {
      if (!(event.target instanceof Node) || toolbar.contains(event.target)) return
      dismissMenu()
    })
    document.addEventListener('keydown', event => {
      if (event.key !== 'Escape' || forest.isOpen || calendar.isOpen || scrapbook.isOpen) return
      if (dismissMenu(true)) { event.preventDefault(); return }
      if (visible() && !latestArea.hidden && !latest.hidden) {
        event.preventDefault()
        latestExpanded = false
        syncSpeech()
        return
      }
      if (stage.dataset.watching === 'true' && event.target instanceof Node && stage.contains(event.target)) {
        event.preventDefault()
        command('leave-screen')
      }
    })
    const sync = () => {
      if (!page.classList.contains('ai-page-visible')) forest.close()
      if (!visible()) {
        dismissMenu()
      } else {
        syncKeyboard()
        syncSpeech()
      }
      syncSceneActivity()
    }
    const observer = new MutationObserver(sync)
    observer.observe(page, { attributes: true, attributeFilter: ['class'] })
    document.addEventListener('visibilitychange', sync)
    window.visualViewport?.addEventListener('resize', syncKeyboard)
    window.visualViewport?.addEventListener('scroll', syncKeyboard)
    const chatObserver = new MutationObserver(queueChatPaint)
    chatObserver.observe(messages, { childList: true, subtree: true, characterData: true })
    const unsubscribe = ctx.events.on('chat.contextChanged', syncChatProgress)
    const unsubscribeTheater = ctx.events.on('theater.updated', sendTheater)
    input.addEventListener('input', syncChatMood)
    input.addEventListener('focus', syncChatMood)
    input.addEventListener('blur', syncChatMood)
    page.addEventListener('pointerdown', prioritizeInteraction, { passive: true })
    input.addEventListener('input', prioritizeInteraction)
    transcript.addEventListener('scroll', prioritizeInteraction, { passive: true })
    speechText.addEventListener('scroll', prioritizeInteraction, { passive: true })
    syncChatProgress()
    sync()
    window.addEventListener('pagehide', event => { if (event.persisted) command('active', false); else { release(); for (const id of parked.keys()) discard(id); clearTimeout(interactionTimer); observer.disconnect(); chatObserver.disconnect(); speechSize.disconnect(); unsubscribe(); unsubscribeTheater(); unsubscribeEntry(); window.visualViewport?.removeEventListener('resize', syncKeyboard); window.visualViewport?.removeEventListener('scroll', syncKeyboard) } })
    window.addEventListener('pageshow', sync)
  }
}

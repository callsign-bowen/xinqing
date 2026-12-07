import type { Feature } from '../../kernel/types'
import { todayKey } from '../checkin/records.mjs'
import { SCENES, type SceneId } from './catalog'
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
    const emotionsHeader = document.querySelector('#page-report .report-header')
    const scenePageBack = document.createElement('button')
    scenePageBack.type = 'button'
    scenePageBack.className = 'scene-page-back'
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
          <button type="button" class="ai-scene-switch" aria-expanded="false" aria-haspopup="dialog" aria-controls="ai-3d-picker">其他场景</button>
          <button type="button" class="ai-scene-tools-toggle" aria-label="场景操作" aria-expanded="false" aria-controls="ai-scene-tools"></button>
          <button type="button" data-scene-minimize>缩小</button>
        </div>
        <div class="ai-scene-toolbar-actions" id="ai-scene-tools" role="group" aria-label="场景操作" hidden>
          <button type="button" data-scene-reset disabled>归位</button>
          <button type="button" data-scene-greet disabled>打招呼</button>
          <button type="button" data-scene-chat>聊聊</button>
          <button type="button" data-scene-speech-toggle aria-pressed="true">收起回复</button>
          <button type="button" data-scene-help>需要帮助</button>
        </div>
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
          <button type="button" class="ai-scene-latest-toggle" aria-controls="ai-scene-latest" aria-expanded="false" aria-label="展开最近一条对话" hidden></button>
          <section id="ai-scene-latest" class="ai-scene-latest" aria-label="最近一条对话" aria-live="polite" tabindex="0" hidden><strong class="ai-scene-latest-speaker"></strong><span class="ai-scene-latest-text"></span></section>
        </div>
        <div class="ai-scene-loading" role="status"><span>${SCENE_LOADING_TEXT}</span><button type="button" data-scene-retry hidden>重试</button></div>
      </div>`
    header.after(stage)
    const world = stage.querySelector<HTMLElement>('.ai-scene-viewport')!
    const toolbar = stage.querySelector<HTMLElement>('.ai-scene-window-bar')!
    const switchScene = toolbar.querySelector<HTMLButtonElement>('.ai-scene-switch')!
    const toolsToggle = toolbar.querySelector<HTMLButtonElement>('.ai-scene-tools-toggle')!
    const sceneTools = toolbar.querySelector<HTMLElement>('#ai-scene-tools')!
    toolbar.append(picker)
    const choices = [...picker.querySelectorAll<HTMLButtonElement>('[data-scene]')]
    const composer = page.querySelector<HTMLElement>('.ai-input-area')
    const composerPlus = composer?.querySelector<HTMLElement>('.ai-plus')
    const status = stage.querySelector<HTMLElement>('.ai-scene-loading')!
    const retry = stage.querySelector<HTMLButtonElement>('[data-scene-retry]')!
    const controls = stage.querySelectorAll<HTMLButtonElement>('[data-scene-reset],[data-scene-greet]')
    const speech = stage.querySelector<HTMLElement>('.ai-scene-speech')!
    const speechText = stage.querySelector<HTMLElement>('.ai-scene-speech-text')!
    const mobileCloud = speech.querySelector<SVGSVGElement>('.ai-scene-cloud-mobile')!
    const mobileCloudShape = mobileCloud.querySelector('path')!
    const mobileCloudMedia = matchMedia('(pointer: coarse), (max-width: 700px)')
    const speechToggle = stage.querySelector<HTMLButtonElement>('[data-scene-speech-toggle]')!
    const latestArea = stage.querySelector<HTMLElement>('.ai-scene-latest-area')!
    const latestToggle = latestArea.querySelector<HTMLButtonElement>('.ai-scene-latest-toggle')!
    const latest = latestArea.querySelector<HTMLElement>('.ai-scene-latest')!
    const latestSpeaker = latest.querySelector<HTMLElement>('.ai-scene-latest-speaker')!
    const latestText = latest.querySelector<HTMLElement>('.ai-scene-latest-text')!
    composer?.before(latestArea)
    let showSpeech = true
    let latestExpanded = false
    let progress: SceneChatProgress | undefined
    let frame: HTMLIFrameElement | undefined
    let loading: AbortController | undefined
    let diaryObserver: MutationObserver | undefined
    let profileObserver: MutationObserver | undefined
    let timeout: ReturnType<typeof setTimeout> | undefined
    let awaitingFirstFrame = false
    let loadFrame = 0
    let chatPaint = 0
    let interactionTimer: ReturnType<typeof setTimeout> | undefined
    let chatPriority = false
    let selected: SceneId | undefined
    let latestElement: Element | undefined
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
      if (selected !== 'lunar' || !fullscreen() || !frame?.isConnected) return
      const area = world.getBoundingClientRect()
      if (!area.width || !area.height) return
      const inputBounds = composer?.getBoundingClientRect()
      const plusBounds = composerPlus?.getBoundingClientRect()
      const toolbarBounds = toolbar.getBoundingClientRect()
      const latestBounds = latest.hidden ? undefined : latest.getBoundingClientRect()
      const exploring = stage.hasAttribute('data-lunar-exploring')
      const inputTop = inputBounds?.height
        ? Math.min(inputBounds.top, !exploring && latestBounds?.height ? latestBounds.top : inputBounds.top) : area.bottom
      const placement = {
        bottom: Math.max(exploring ? 4 : 12, Math.round(area.bottom - inputTop + (exploring ? 4 : 8))),
        right: plusBounds?.width ? Math.max(12, Math.round(area.right - plusBounds.right)) : 12,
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
        const bottomControl = !latestArea.hidden ? latestArea : fullscreen() ? composer : undefined
        const bottomRect = bottomControl?.getBoundingClientRect()
        const top = fullscreen() ? Math.max(12, toolbar.getBoundingClientRect().bottom - viewport.top + 12) : 10
        const bottom = bottomRect?.height
          ? Math.min(viewport.height - 10, bottomRect.top - viewport.top - 10) : viewport.height - 10
        const room = bottom - top
        // A narrow full-screen view may need to place the cloud above or below the head.
        const narrow = fullscreen() && viewport.width < 750
        const textLimit = narrow ? 162 : fullscreen() ? 216 : 112
        const textRoom = narrow ? room / 2 - 70 : room - 52
        const lineHeight = Number.parseFloat(getComputedStyle(speechText).lineHeight)
        const lines = Math.max(1, Math.floor(Math.min(textLimit, textRoom) / lineHeight))
        const maxText = lines * lineHeight
        speech.style.setProperty('--cloud-text-height', `${maxText}px`)
        const bubble = { width: speech.offsetWidth, height: speech.offsetHeight }
        speechMetrics = {
          width: viewport.width,
          height: viewport.height,
          area: { left: 14, right: viewport.width - 14, top, bottom },
          bubble,
          cloudOutline: mobileCloudMedia.matches ? cloudOutline(bubble.width, bubble.height) : ''
        }
        if (mobileCloudMedia.matches) mobileCloud.setAttribute('viewBox', `-11 -11 ${bubble.width + 22} ${bubble.height + 22}`)
      }
      const { width, height, area, bubble } = speechMetrics
      speechPosition = placeSceneSpeech({ x: anchor.x * width, y: anchor.y * height }, area, bubble, speechPosition?.side)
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
    function setFullscreen(value: boolean) {
      page!.toggleAttribute('data-scene-fullscreen', value)
      if (value) syncKeyboard()
      else page!.style.removeProperty('--scene-keyboard')
      queueSpeechPosition(true)
    }
    /** 场景里的电视正在播放时，把当前这段对话的演绎送进去；排好新一版时再送一次。 */
    function sendTheater() {
      if (stage.dataset.watching !== 'true') return
      command('theater', ctx.services.theater?.snapshot())
    }
    function focusChat() {
      if (!visible() || stage.hasAttribute('data-lunar-overview')) return
      if (fullscreen() && stage.dataset.watching === 'true') {
        delete stage.dataset.watching
        command('leave-screen')
        syncSpeech()
      }
      input!.focus({ preventScroll: true })
    }
    function syncSpeech() {
      if (!selected || !visible()) return
      const items: (SceneMessage & { element: Element })[] = []
      for (let element = messages!.lastElementChild; element; element = element.previousElementSibling) {
        if (element.matches('.ai-send-error')) {
          items.unshift({ kind: 'error', text: element.querySelector('.ai-send-error-detail')?.textContent || '', element })
        } else if (element.matches('.ai-typing-message')) {
          items.unshift({ kind: 'pending', text: '', element })
        } else if (element.matches('.ai-user, .ai-assistant')) {
          const kind = element.matches('.ai-user') ? 'user' : element.hasAttribute('data-scene-invitation') ? 'scene-invitation' : 'assistant'
          const text = element.querySelector('.ai-message-bubble')?.textContent ||
            (kind === 'user' && element.querySelector('.ai-message-photo') ? '[图片]' : '')
          items.unshift({ kind, text, element })
          if (kind !== 'scene-invitation' && text.trim()) break
        }
      }
      const view = sceneConversation(items, progress?.pending === true)
      const waitingForScene = stage.dataset.state !== 'ready' || Boolean(stage.dataset.companion)
      const current = latestSceneMessage(items)
      const fallbackText = view.state === 'thinking' || view.state === 'error' || (waitingForScene && view.state === 'invitation')
        ? view.text : ''
      const currentText = fallbackText || current?.text || ''
      const watching = stage.dataset.watching === 'true'
      const overviewOpen = stage.hasAttribute('data-lunar-overview')
      latestArea.hidden = watching || overviewOpen || !currentText
      latestToggle.hidden = waitingForScene
      const expanded = !latestArea.hidden && (waitingForScene || latestExpanded)
      latestToggle.setAttribute('aria-expanded', String(expanded))
      latestToggle.setAttribute('aria-label', expanded ? '收起最近一条对话' : '展开最近一条对话')
      if (!expanded && !latestArea.hidden && latest.contains(document.activeElement)) {
        latestToggle.focus({ preventScroll: true })
      }
      latest.hidden = !expanded
      if (currentText) {
        const previous = latestText.textContent || ''
        const speaker = !fallbackText && current?.kind === 'user' ? '你' : 'Nuo'
        if (latestSpeaker.textContent !== speaker) latestSpeaker.textContent = speaker
        if (previous !== currentText) latestText.textContent = currentText
        if (latestElement !== current?.element || !currentText.startsWith(previous)) latest.scrollTop = 0
      }
      latestElement = current?.element
      const previousText = speechText.textContent || ''
      const textChanged = previousText !== view.text
      if (textChanged) {
        speechText.textContent = view.text
        if (speech.dataset.state !== view.state || !view.text.startsWith(previousText)) speechText.scrollTop = 0
      }
      speech.dataset.state = view.state
      const hide = !showSpeech || watching || overviewOpen || waitingForScene || stage.dataset.workbench === 'true' || stage.dataset.sceneProfileMenu === 'true'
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
      if (hasSceneReply(progress, next) && visible() && stage.dataset.state === 'ready') command('reply')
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
      if (focus) switchScene.focus({ preventScroll: true })
    }
    function closeTools(focus = false) {
      sceneTools.hidden = true; toolsToggle.setAttribute('aria-expanded', 'false')
      if (focus) toolsToggle.focus({ preventScroll: true })
    }
    function dismissMenu(focus = false) {
      if (!picker.hidden) closePicker(focus)
      else if (!sceneTools.hidden) closeTools(focus)
      else return false
      return true
    }
    function release() {
      if (profileObserver) { profileObserver.disconnect(); profileObserver = undefined; page!.inert = false }
      diaryObserver?.disconnect(); diaryObserver = undefined
      const journal = document.getElementById('history-modal')
      journal?.removeAttribute('data-scene-diary')
      journal?.removeAttribute('data-lunar-diary')
      command('dispose'); loading?.abort(); clearTimeout(timeout); frame?.remove(); frame = undefined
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
      latestArea.classList.remove('ai-scene-latest-exploring')
    }
    function hideScene() {
      dismissMenu()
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
    function openSceneEmotions() {
      const target = document.querySelector<HTMLButtonElement>('.bottom-nav [data-nav="情绪"]')
      if (!emotionsHeader || !target || !visible()) return
      hideScene()
      scenePageBack.textContent = selected === 'ocean' ? '← 返回海底' : '← 返回月面'
      emotionsHeader.prepend(scenePageBack)
      target.click()
      window.scrollTo(0, 0)
      scenePageBack.focus({ preventScroll: true })
    }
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
      controls.forEach(control => { control.disabled = true })
      syncSpeech()
    }
    const sceneActive = () => visible() && !profileObserver && !page.classList.contains('ai-drawer-visible')
    function syncLoadTimeout() {
      if (stage.dataset.state !== 'loading' || !frame?.isConnected) return
      clearTimeout(timeout)
      if (sceneActive()) {
        timeout = setTimeout(failed, awaitingFirstFrame ? 12000 : 90000)
      }
    }
    function syncSceneActivity() {
      const active = sceneActive()
      if (!active) command('active', false)
      syncChatPriority()
      if (active) command('active', true)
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
      dismissMenu(); release(); selected = id; stage.hidden = false
      button.hidden = true
      stage.dataset.scene = id; stage.dataset.state = 'loading'
      if (id === 'lunar') stage.dataset.companion = 'loading'
      setFullscreen(true)
      stage.querySelector('.ai-scene-name')!.textContent = scene.name
      speech.setAttribute('aria-label', `${scene.character} · Nuo 的当前回复`)
      status.hidden = false; retry.hidden = true; status.querySelector('span')!.textContent = SCENE_LOADING_TEXT
      controls.forEach(control => { control.disabled = true })
      choices.forEach(choice => choice.setAttribute('aria-pressed', String(choice.dataset.scene === id)))
      syncSpeech()
      const lifetime = new AbortController(); loading = lifetime
      const next = document.createElement('iframe'); frame = next
      next.title = `${scene.name} 3D 场景`; next.className = 'ai-scene-frame'
      next.src = `${import.meta.env.BASE_URL}scene-runtime/viewer.html?scene=${id}`
      window.addEventListener('message', event => {
        if (event.origin !== location.origin || event.source !== next.contentWindow) return
        if (event.data?.type === 'xinqing-3d:mounted') {
          stage.removeAttribute('data-lunar-exploring')
          latestArea.classList.remove('ai-scene-latest-exploring')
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
        if (event.data?.type === 'xinqing-3d:ready') {
          awaitingFirstFrame = false
          clearTimeout(timeout); stage.dataset.state = 'ready'; status.hidden = true
          controls.forEach(control => { control.disabled = false }); command('active', sceneActive()); syncSpeech()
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
        if (event.data?.type === 'xinqing-3d:activate' && ctx.services.chat?.practiceContext().companion?.phase !== 'unknown') focusChat()
        if (id === 'lunar' && event.data?.type === 'xinqing-3d:open-emotions') openSceneEmotions()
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
          latestArea.classList.toggle('ai-scene-latest-exploring', open)
          syncLunarExplorationPlacement()
        }
        if (id === 'lunar' && event.data?.type === 'xinqing-3d:lunar-actions-open') {
          latestExpanded = false
          syncSpeech()
        }
        if (event.data?.type === 'xinqing-3d:open-diary' && (id === 'lunar' || id === 'ocean' || id === 'forest')) {
          const journal = document.getElementById('history-modal')
          if (diaryObserver) return
          if (!visible() || !journal || journal.classList.contains('history-modal-visible')) { command('close-diary'); return }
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
            command('close-diary')
          })
          diaryObserver.observe(journal, { attributes: true, attributeFilter: ['class'] })
          ctx.events.emit('journal.openDay', { day: todayKey() })
        }
        if (event.data?.type === 'xinqing-3d:screen') {
          if (event.data.state === 'watching') {
            stage.dataset.watching = 'true'
            if ((selected === 'ocean' && event.data.id === 'ocean-crystal')
              || (selected === 'forest' && event.data.id === 'forest-shadow-stage')
              || (selected === 'window' && event.data.id === 'window-lcd')
              || (selected === 'lunar' && event.data.id === 'lunar-tv')) ctx.services.theater?.ensureEpisode()
            sendTheater()
          } else delete stage.dataset.watching
          syncSpeech()
        }
        if (event.data?.type === 'xinqing-3d:anchor') {
          const point = sceneAnchor(event.data)
          if (point && (point.visible !== anchor?.visible || point.x !== anchor.x || point.y !== anchor.y)) {
            anchor = point
            queueSpeechPosition()
          }
        }
      }, { signal: lifetime.signal })
      next.addEventListener('error', failed, { signal: lifetime.signal })
      if (duringStartup && sceneActive()) world.prepend(next)
      syncSceneActivity()
    }
    function openDefaultScene(duringStartup = false) {
      scenePageBack.remove()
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
    scenePageBack.addEventListener('click', () => {
      aiNav.click()
      openDefaultScene()
      stage.querySelector<HTMLButtonElement>('[data-scene-minimize]')?.focus({ preventScroll: true })
    })
    switchScene.addEventListener('click', () => {
      if (!picker.hidden) { closePicker(true); return }
      closeTools()
      picker.hidden = false
      switchScene.setAttribute('aria-expanded', 'true')
      const activeChoice = choices.find(choice => choice.dataset.scene === selected) ?? choices[0]
      activeChoice?.focus()
    })
    toolsToggle.addEventListener('click', () => {
      if (!sceneTools.hidden) { closeTools(true); return }
      closePicker()
      sceneTools.hidden = false
      toolsToggle.setAttribute('aria-expanded', 'true')
    })
    sceneTools.addEventListener('click', event => {
      if (!sceneTools.hidden && event.target instanceof Element && event.target.closest('button')) {
        closeTools(sceneTools.contains(document.activeElement))
      }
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
    stage.querySelector('[data-scene-reset]')!.addEventListener('click', () => command('reset'))
    stage.querySelector('[data-scene-greet]')!.addEventListener('click', () => command('greet'))
    stage.querySelector('[data-scene-chat]')!.addEventListener('click', focusChat)
    speechToggle.addEventListener('click', () => {
      showSpeech = !showSpeech
      speechToggle.textContent = showSpeech ? '收起回复' : '显示回复'
      speechToggle.setAttribute('aria-pressed', String(showSpeech)); syncSpeech()
    })
    latestToggle.addEventListener('click', () => {
      latestExpanded = !latestExpanded
      if (latestExpanded && stage.hasAttribute('data-lunar-exploring')) command('collapse-lunar-actions')
      syncSpeech()
    })
    retry.addEventListener('click', () => { if (selected) choose(selected) })
    document.addEventListener('pointerdown', event => {
      if (!(event.target instanceof Node) || toolbar.contains(event.target)) return
      dismissMenu()
    })
    document.addEventListener('keydown', event => {
      if (event.key !== 'Escape') return
      if (dismissMenu(true)) { event.preventDefault(); return }
      if (stage.dataset.watching === 'true' && event.target instanceof Node && stage.contains(event.target)) {
        event.preventDefault()
        command('leave-screen')
      }
    })
    const sync = () => {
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
    latest.addEventListener('scroll', prioritizeInteraction, { passive: true })
    speechText.addEventListener('scroll', prioritizeInteraction, { passive: true })
    syncChatProgress()
    sync()
    window.addEventListener('pagehide', event => { if (event.persisted) command('active', false); else { release(); clearTimeout(interactionTimer); observer.disconnect(); chatObserver.disconnect(); speechSize.disconnect(); unsubscribe(); unsubscribeTheater(); unsubscribeEntry(); window.visualViewport?.removeEventListener('resize', syncKeyboard); window.visualViewport?.removeEventListener('scroll', syncKeyboard) } })
    window.addEventListener('pageshow', sync)
  }
}

import type { AmbientSceneKind, WindowViewport } from './web/ambientWindowViewport'
import type { LunarOverviewMode, OverviewPoint } from './web/lunarBaseOverview'
import type { LunarHubRoomName } from './web/lunarHubInteraction'
import { createLunarWorkerViewport } from './web/lunarWorkerViewport'
import { createScreenTheater } from './web/screenTheater'
import type { TheaterEpisode } from '../web/features/theater/stage'
import { createApi } from '../web/kernel/api'
import './web/sceneDogChat.css'
import type { SceneProfileEntry } from './web/sceneProfileEntries'
import { createLunarRocketProjection } from './web/lunarRocketProjection'
import { createLunarFootprints } from './web/lunarFootprints'

const host = document.querySelector<HTMLElement>('#scene')!
const requested = new URLSearchParams(location.search).get('scene')
const kinds = ['forest', 'ocean', 'lunar']
const kind = kinds.includes(requested || '') ? requested as AmbientSceneKind : 'lunar'
const embeddedLunar = kind === 'lunar' && window.parent !== window
if (window.parent !== window) host.classList.add('lunar-exploration-embedded')
const backgroundLunar = kind === 'lunar' && matchMedia('(pointer: coarse), (max-width: 768px)').matches
const lifetime = new AbortController()
let viewport: WindowViewport | undefined
let rocketProjection: ReturnType<typeof createLunarRocketProjection> | undefined
let lunarFootprints: ReturnType<typeof createLunarFootprints> | undefined
let exploring = false
let basePhase = 'outside'
let overviewMode: LunarOverviewMode | null = null
let active = window.parent === window
let chatPriority = false
const workWaiters = new Set<() => void>()
function waitForSceneWork(signal: AbortSignal, optional = false): Promise<void> {
  signal.throwIfAborted()
  if (active && (!optional || !chatPriority)) return Promise.resolve()
  return new Promise((resolve, reject) => {
    function cleanup() {
      workWaiters.delete(check)
      signal.removeEventListener('abort', cancel)
    }
    function cancel() { cleanup(); reject(signal.reason) }
    function check() {
      if (!active || (optional && chatPriority)) return
      cleanup()
      resolve()
    }
    workWaiters.add(check)
    signal.addEventListener('abort', cancel, { once: true })
  })
}
const send = (type: string, detail: Record<string, unknown> = {}) => parent.postMessage({ type: `xinqing-3d:${type}`, ...detail }, location.origin)
// 点场景里的电视等物件：镜头飞过去，在屏幕上播放这段对话的演绎。演绎内容由外层页面送进来。
const screenTheater = createScreenTheater(host, { onLeave: () => viewport?.leaveScreen?.(), alternatives: createApi().theater.alternatives })
window.addEventListener('message', event => {
  if (event.origin !== location.origin || event.source !== parent || event.data?.type !== 'xinqing-3d:command') return
  const { command, value } = event.data
  if (command === 'active') {
    const wasActive = active
    active = value === true
    if (active) viewport?.resume()
    else { viewport?.pause(); screenTheater.pause(); rocketProjection?.close() }
    if (!active) lunarFootprints?.closeCard()
    if (active && !wasActive) void lunarFootprints?.refreshGround()
    lunarFootprints?.updateAvailability()
    workWaiters.forEach(check => check())
  }
  if (command === 'confirm-frame' && active && Number.isSafeInteger(value)) viewport?.confirmFrame?.(value)
  if (command === 'chat-priority') {
    chatPriority = value === true
    viewport?.setChatPriority?.(chatPriority)
    workWaiters.forEach(check => check())
  }
  if (command === 'lunar-exploration-placement' && window.parent !== window) {
    const placement = value as { bottom?: number; right?: number; hintTop?: number; hintLeft?: number } | undefined
    for (const [key, variable] of [
      ['bottom', '--lunar-exploration-bottom'], ['right', '--lunar-exploration-right'],
      ['hintTop', '--lunar-exploration-hint-top'], ['hintLeft', '--lunar-exploration-hint-left'],
    ] as const) {
      const coordinate = placement?.[key]
      if (typeof coordinate === 'number' && Number.isFinite(coordinate) && coordinate >= 0) {
        host.style.setProperty(variable, `${coordinate}px`)
      }
    }
  }
  if (command === 'theater' && screenTheater.isOpen()) {
    const payload = value as { conversationId?: string; episodes?: TheaterEpisode[]; status?: string } | undefined
    const conversationId = typeof payload?.conversationId === 'string' ? payload.conversationId : ''
    screenTheater.setEpisodes(conversationId, Array.isArray(payload?.episodes) ? payload.episodes : [], typeof payload?.status === 'string' ? payload.status : '')
  }
  if (command === 'leave-screen') viewport?.leaveScreen?.()
  if (command === 'close-diary') viewport?.closeWorkbenchDiary?.()
  if (command === 'chat' && (value === 'idle' || value === 'listen' || value === 'think' || value === 'talk')) viewport?.setChatMood?.(value)
  if (command === 'reset') { rocketProjection?.close(); viewport?.resetView() }
  if (command === 'greet') viewport?.greet()
  if (command === 'reply') viewport?.reactToReply()
  if (command === 'dispose') { screenTheater.close(); lifetime.abort(); viewport?.dispose() }
})
host.addEventListener('ambient-viewport-error', () => send('error'))
host.addEventListener('ambient-frame-confirmed', event => send('frame-confirmed', (event as CustomEvent).detail))
host.addEventListener('ambient-worker-initialized', () => send('initialized'))
host.addEventListener('ambient-worker-close', () => send('close'))
host.addEventListener('ambient-assets-ready', () => { host.dataset.assetsReady = 'true' }, { once: true })
host.addEventListener('ambient-first-frame', () => send('ready'), { once: true })
host.addEventListener('ambient-companion-ready', () => send('companion', { available: true }), { once: true })
host.addEventListener('ambient-companion-error', () => send('companion', { available: false }), { once: true })
host.addEventListener('ambient-screens', event => send('screens', { labels: (event as CustomEvent<{ labels: string[] }>).detail.labels }))
host.addEventListener('ambient-screen-watch', event => {
  const { id, label, rect, shape, style } = (event as CustomEvent).detail
  screenTheater.open(rect, label, shape, style)
  send('screen', { state: 'watching', id, label })
})
host.addEventListener('ambient-screen-rect', event => screenTheater.setRect((event as CustomEvent).detail.rect))
host.addEventListener('ambient-screen-leave', () => { screenTheater.close(); send('screen', { state: 'idle' }) })
host.addEventListener('ambient-character-activate', () => send('activate'))
host.addEventListener('ambient-character-poke', () => send('activate'))
host.addEventListener('ambient-workbench-diary', () => send('open-diary'))
host.addEventListener('ambient-open-calendar', () => send('open-calendar'))
host.addEventListener('ambient-forest-activity', async event => {
  const activity = (event as CustomEvent).detail
  if (!active || kind !== 'forest' || (activity !== 'chime' && activity !== 'compass')) return
  if (window.parent !== window) { send('forest-activity', { activity }); return }
  // The standalone scene preview has no app shell to host the dialog.
  const { createForestActivities } = await import('../web/features/scene-window/forest-activities')
  if (lifetime.signal.aborted || document.querySelector('.forest-activity[open]')) return
  const panel = createForestActivities(() => panel.isOpen ? viewport?.pause() : viewport?.resume())
  panel.open(activity)
})
host.addEventListener('ambient-scene-profile-entry', event => send('open-scene-profile', { entry: (event as CustomEvent).detail }))
host.addEventListener('ambient-scene-profile-menu', event => send('scene-profile-menu', { open: (event as CustomEvent).detail === true }))
host.addEventListener('ambient-ocean-home-entry', event => {
  if (active && kind === 'ocean') send('open-scene-profile', { entry: (event as CustomEvent<SceneProfileEntry>).detail })
})
host.addEventListener('ambient-ocean-home-bubbles', event => {
  if (kind === 'ocean') send('scene-profile-menu', { open: (event as CustomEvent<boolean>).detail === true })
})
let following = false, available = false, focused = false, watching = false
const controls = document.createElement('div')
controls.className = 'lunar-explore lunar-exploration-menu'
const actions = document.createElement('div')
actions.className = 'lunar-explore-actions'
function action(label: string, run: () => void) {
  const button = document.createElement('button')
  button.type = 'button'
  button.textContent = label
  button.onclick = () => { if (active) run() }
  return button
}
function changeExploration(enabled: boolean) {
  if (kind === 'lunar') viewport?.setExploring?.(enabled)
  else {
    viewport?.setFollowing?.(false)
    host.dispatchEvent(new CustomEvent('ambient-exploration', { detail: enabled }))
  }
}
const enter = action('探索', () => changeExploration(true))
const exit = action('退出探索', () => changeExploration(false))
const follow = action('跟随摄像头', () => {
  following = !following
  viewport?.setFollowing?.(following)
  updateControls()
})
lunarFootprints = createLunarFootprints(host, () => viewport,
  () => active && available && !watching && !focused && (basePhase === 'outside' || basePhase === 'inside'),
  lifetime.signal, () => exploring || basePhase === 'inside', kind)
actions.append(exit, follow, lunarFootprints.trigger)
controls.append(enter, actions)
host.append(controls)
function updateControls() {
  controls.hidden = !available || focused || watching || basePhase !== 'outside'
  enter.hidden = exploring
  actions.hidden = !exploring
  follow.setAttribute('aria-pressed', String(following))
  const parent = basePhase === 'inside' ? host : actions
  if (lunarFootprints && lunarFootprints.trigger.parentElement !== parent) parent.append(lunarFootprints.trigger)
  lunarFootprints?.updateAvailability()
}
host.addEventListener(kind === 'lunar' ? 'ambient-companion-ready' : 'ambient-kitten-anchor', () => {
  available = true
  updateControls()
  void lunarFootprints?.refreshGround()
}, { once: true })
host.addEventListener('ambient-viewport-error', () => { available = false; updateControls() })
host.addEventListener('ambient-exploration', event => {
  exploring = (event as CustomEvent<boolean>).detail
  following = false
  if (embeddedLunar) send('lunar-exploring', { open: exploring })
  updateControls()
})
for (const name of ['ambient-screen-enter', 'ambient-screen-watch'])
  host.addEventListener(name, () => { watching = true; updateControls() })
host.addEventListener('ambient-screen-leave', () => { watching = false; updateControls() })
host.addEventListener('ambient-workbench-focus', event => { focused = (event as CustomEvent<boolean>).detail; updateControls() })
host.addEventListener('ambient-base-controls', updateControls)
updateControls()
if (kind === 'lunar') {
  const entrance = document.createElement('button')
  entrance.type = 'button'
  entrance.className = 'lunar-base-door'
  entrance.setAttribute('aria-label', '打开基地舱门')
  entrance.hidden = true
  entrance.addEventListener('click', () => {
    if (active) viewport?.enterLunarBase?.()
  })
  const interior = document.createElement('div')
  interior.className = window.parent === window ? 'lunar-explore lunar-base-interior' : 'lunar-explore lunar-explore-embedded lunar-base-interior'
  interior.hidden = true
  const leave = document.createElement('button')
  leave.type = 'button'
  leave.textContent = '返回月面'
  leave.addEventListener('click', () => {
    if (active) viewport?.exitLunarBase?.()
    host.focus({ preventScroll: true })
  })
  interior.append(leave)
  const overview = document.createElement('div')
  overview.className = 'lunar-explore lunar-overview'
  overview.hidden = true
  const overviewToggle = document.createElement('button')
  overviewToggle.type = 'button'
  overviewToggle.className = 'lunar-overview-toggle'
  overviewToggle.setAttribute('aria-controls', 'lunar-overview-actions')
  const closeOverview = document.createElement('button')
  closeOverview.type = 'button'
  closeOverview.textContent = '返回大厅'
  closeOverview.addEventListener('click', () => {
    viewport?.setLunarOverview?.(null)
    host.focus({ preventScroll: true })
  })
  const zoomControls = [-.19, .19].map((amount, index) => {
    const button = document.createElement('button')
    button.type = 'button'
    button.textContent = index === 0 ? '＋' : '－'
    button.setAttribute('aria-label', index === 0 ? '放大地图' : '缩小地图')
    button.addEventListener('click', () => viewport?.zoomLunarOverview?.(amount))
    return button
  })
  const overviewActions = document.createElement('div')
  overviewActions.id = 'lunar-overview-actions'
  overviewActions.className = 'lunar-overview-row'
  overviewActions.append(...zoomControls, closeOverview)
  function expandOverviewControls(expanded: boolean) {
    overviewActions.hidden = !expanded
    overviewToggle.setAttribute('aria-expanded', String(expanded))
    overviewToggle.setAttribute('aria-label', expanded ? '收起地图操作' : '展开地图操作')
  }
  overviewToggle.addEventListener('click', () => expandOverviewControls(overviewActions.hidden))
  expandOverviewControls(true)
  overview.append(overviewToggle, overviewActions)
  const landmarks = ['营地', '基地'].map(text => {
    const label = document.createElement('span')
    label.className = 'lunar-map-landmark'
    label.hidden = true
    label.textContent = text
    return label
  })
  host.addEventListener('ambient-map-landmarks', event => {
    const points = (event as CustomEvent<(OverviewPoint | null)[] | null>).detail
    const nearby = points?.[0] && points[1] && Math.hypot(points[0].x - points[1].x, points[0].y - points[1].y) < 63
    landmarks.forEach((label, index) => {
      const point = points?.[index]
      label.hidden = !point || overviewMode !== 'surface'
      if (!point) return
      label.style.left = `${Math.max(34, Math.min(host.clientWidth - 34, point.x))}px`
      label.style.top = `${Math.max(25, point.y - (nearby && index === 1 ? 44 : 20))}px`
    })
  })
  host.addEventListener('ambient-base-overview', event => {
    const wasOpen = overviewMode !== null
    overviewMode = (event as CustomEvent<LunarOverviewMode | null>).detail
    const open = overviewMode !== null
    overview.hidden = !open
    interior.hidden = basePhase !== 'inside' || open
    if (open && !wasOpen) expandOverviewControls(true)
    if (overviewMode !== 'surface') landmarks.forEach(label => { label.hidden = true })
    if (open !== wasOpen && window.parent !== window) send('lunar-overview', { open })
    host.focus({ preventScroll: true })
  })
  function overviewPoint(clientX: number, clientY: number): OverviewPoint {
    const rect = host.getBoundingClientRect()
    return { x: (clientX - rect.left) / Math.max(1, rect.width) * 2 - 1,
      y: 1 - (clientY - rect.top) / Math.max(1, rect.height) * 2 }
  }
  host.addEventListener('wheel', event => {
    if (!overviewMode) return
    event.preventDefault()
    const unit = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? 15 : event.deltaMode === WheelEvent.DOM_DELTA_PAGE ? 160 : 1
    viewport?.zoomLunarOverview?.(Math.max(-.29, Math.min(.29, event.deltaY * unit * .0014)),
      overviewPoint(event.clientX, event.clientY))
  }, { passive: false })
  let previousPinch: { distance: number; point: OverviewPoint } | undefined
  function pinch(event: TouchEvent) {
    if (!overviewMode || event.touches.length < 2) { previousPinch = undefined; return }
    const [a, b] = [event.touches[0], event.touches[1]]
    const distance = Math.max(1, Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY))
    const point = overviewPoint((a.clientX + b.clientX) * .5, (a.clientY + b.clientY) * .5)
    event.preventDefault()
    viewport?.zoomLunarOverview?.(previousPinch ? Math.log(previousPinch.distance / distance) : 0,
      previousPinch?.point ?? point, point)
    previousPinch = { distance, point }
  }
  host.addEventListener('touchstart', pinch, { passive: false })
  host.addEventListener('touchmove', pinch, { passive: false })
  host.addEventListener('touchend', pinch, { passive: false })
  host.addEventListener('touchcancel', () => { previousPinch = undefined })
  const status = document.createElement('div')
  status.className = 'lunar-base-status'
  status.setAttribute('role', 'status')
  status.hidden = true
  const roomNotice = document.createElement('div')
  roomNotice.className = 'lunar-base-status lunar-room-notice'
  roomNotice.setAttribute('role', 'status')
  roomNotice.hidden = true
  let roomNoticeTimer: ReturnType<typeof setTimeout> | undefined
  function hideRoomNotice() {
    clearTimeout(roomNoticeTimer)
    roomNoticeTimer = undefined
    roomNotice.hidden = true
  }
  host.addEventListener('ambient-hub-room-locked', event => {
    if (basePhase !== 'inside' || overviewMode !== null) return
    const room = (event as CustomEvent<LunarHubRoomName>).detail
    clearTimeout(roomNoticeTimer)
    roomNotice.textContent = `${room} · 功能正在开发`
    roomNotice.hidden = false
    roomNoticeTimer = setTimeout(hideRoomNotice, 2800)
  })
  host.addEventListener('ambient-base-overview', hideRoomNotice)
  lifetime.signal.addEventListener('abort', hideRoomNotice, { once: true })
  const shade = document.createElement('div')
  shade.className = 'lunar-base-shade'
  shade.setAttribute('aria-hidden', 'true')
  host.append(entrance, interior, ...landmarks, overview, status, roomNotice, shade)
  host.addEventListener('ambient-base-anchor', event => {
    const point = (event as CustomEvent<OverviewPoint | null>).detail
    entrance.hidden = !point || basePhase !== 'outside'
    if (!point) return
    entrance.style.left = `${point.x}px`
    entrance.style.top = `${point.y}px`
  })
  host.addEventListener('ambient-base-state', event => {
    const detail = (event as CustomEvent<{ phase: string; shade: number }>).detail
    const changed = detail.phase !== basePhase
    basePhase = detail.phase
    shade.style.opacity = String(detail.shade)
    if (basePhase !== 'outside') entrance.hidden = true
    interior.hidden = basePhase !== 'inside' || overviewMode !== null
    if (changed) {
      hideRoomNotice()
      if (basePhase === 'inside') host.focus({ preventScroll: true })
      status.hidden = basePhase !== 'loading'
      status.textContent = basePhase === 'loading' ? '中央枢纽加载中…' : ''
      host.dispatchEvent(new Event('ambient-base-controls'))
    }
  })
  host.addEventListener('ambient-base-error', () => {
    status.textContent = '中央枢纽加载失败，点击基地入口重试'
    status.hidden = false
  })

}
if (kind === 'lunar') {
  const projection = createLunarRocketProjection(host, entry => send('open-scene-profile', { entry }), open => {
    viewport?.setRocketProjection?.(open)
    send('scene-profile-menu', { open })
  })
  rocketProjection = projection
  lifetime.signal.addEventListener('abort', projection.dispose, { once: true })
  host.addEventListener('ambient-rocket-toggle', () => { if (active) projection.toggle() })
  host.addEventListener('ambient-rocket-dismiss', () => projection.close())
  host.addEventListener('ambient-rocket-anchor', event => {
    projection.position((event as CustomEvent<Parameters<typeof projection.position>[0]>).detail)
  })
  const workbenchItems = { calendar: '日历', diary: '手账日记' } as const
  const workbenchButtons = (Object.keys(workbenchItems) as (keyof typeof workbenchItems)[]).map(item => {
    const button = document.createElement('button')
    button.type = 'button'
    button.className = `lunar-prop-entry lunar-prop-${item}`
    const label = document.createElement('span')
    label.textContent = workbenchItems[item]
    button.append(label)
    button.hidden = true
    button.addEventListener('click', () => {
      if (!active) return
      host.focus({ preventScroll: true })
      viewport?.focusWorkbench?.(item)
    })
    host.append(button)
    return button
  })
  host.addEventListener('ambient-workbench-anchors', event => {
    const points = (event as CustomEvent<({ x: number; y: number } | null)[]>).detail
    const visible = workbenchButtons.flatMap((button, index) => {
      const point = points[index]
      button.hidden = !point
      return point ? [{ ...point, index }] : []
    }).sort((a, b) => a.x - b.x)
    const gap = Math.min(76, (host.clientWidth - 68) / 2)
    const labelBottom = Math.min(...visible.map(point => point.y)) - 12
    visible.reduce((previous, point, index) => {
      const button = workbenchButtons[point.index]
      const right = host.clientWidth - 34 - gap * (visible.length - index - 1)
      const x = Math.min(right, Math.max(previous + gap, point.x))
      button.style.left = `${x}px`
      button.style.top = `${Math.max(44, labelBottom)}px`
      return x
    }, 34 - gap)
  })
}
if (kind === 'lunar') {
  host.addEventListener('ambient-workbench-focus', event => {
    send('workbench', { focused: (event as CustomEvent<boolean>).detail === true })
  })
}
host.addEventListener('ambient-kitten-anchor', event => {
  const point = (event as CustomEvent<{ x: number; y: number; visible: boolean; bounds?: unknown }>).detail
  if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y)) return
  send('anchor', { x: point.x / Math.max(1, host.clientWidth), y: point.y / Math.max(1, host.clientHeight), visible: point.visible === true, bounds: point.bounds })
})
document.addEventListener('keydown', event => {
  if (event.key !== 'Escape') return
  if (overviewMode) {
    event.preventDefault()
    viewport?.setLunarOverview?.(null)
    return
  }
  if (basePhase !== 'outside') {
    event.preventDefault()
    if (basePhase === 'inside') viewport?.exitLunarBase?.()
    return
  }
  if (exploring && !focused && !watching) {
    event.preventDefault()
    changeExploration(false)
    return
  }
  rocketProjection?.close()
  // Esc leaves the prop or dismisses the outer menu.
  if (!viewport?.leaveScreen?.()) send('close')
})
window.addEventListener('pagehide', event => {
  if (event.persisted) viewport?.pause()
  else { lifetime.abort(); viewport?.dispose() }
})
send('mounted')
async function start() {
  try {
    const result = backgroundLunar
      ? createLunarWorkerViewport(host, lifetime.signal)
      : await (await import('./web/ambientWindowViewport')).createSceneViewport(host, host, kind, lifetime.signal, waitForSceneWork)
    if (lifetime.signal.aborted) { result.dispose(); return }
    viewport = result
    result.setChatPriority?.(chatPriority)
    if (active) result.resume(); else result.pause()
    if (!backgroundLunar) send(kind === 'lunar' ? 'initialized' : 'ready')
  } catch { if (!lifetime.signal.aborted) send('error') }
}
void start()

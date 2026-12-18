import { createWorkerLunarViewport, type SceneSurface, type WindowViewport } from './ambientWindowViewport'
import type { ChatMood } from './companionMotion'
import type { LunarCommand, LunarEvent, LunarSize } from './lunarWorkerProtocol'

const scope = globalThis as typeof globalThis & { postMessage(event: LunarEvent): void }
let size: LunarSize = { width: 1, height: 1, ratio: 1, reducedMotion: false }
let viewport: WindowViewport | undefined
let initializing = false
let active = false
let mood: ChatMood = 'idle'
const waiters = new Set<() => void>()
const lifetime = new AbortController()

class LunarSurface extends EventTarget implements SceneSurface {
  get clientWidth() { return size.width }
  get clientHeight() { return size.height }
  dataset: Record<string, string | undefined> = {}
  style = { touchAction: '', cursor: '' }
  getBoundingClientRect() { return { left: 0, top: 0, width: size.width, height: size.height } }
  getAttribute() { return null }
  setAttribute() {}
  removeAttribute() {}
  setPointerCapture() {}
  hasPointerCapture() { return false }
  releasePointerCapture() {}
  focus() {}
}
const surface = new LunarSurface()

function waitForActive(signal: AbortSignal): Promise<void> {
  signal.throwIfAborted()
  if (active) return Promise.resolve()
  return new Promise((resolve, reject) => {
    const resume = () => { signal.removeEventListener('abort', cancel); resolve() }
    const cancel = () => { waiters.delete(resume); reject(signal.reason) }
    waiters.add(resume)
    signal.addEventListener('abort', cancel, { once: true })
  })
}

const sceneEvents = [
  'ambient-frame-confirmed', 'ambient-assets-ready', 'ambient-first-frame', 'ambient-companion-ready', 'ambient-companion-error',
  'ambient-screens', 'ambient-screen-enter', 'ambient-screen-watch', 'ambient-screen-rect', 'ambient-screen-leave',
  'ambient-character-activate', 'ambient-character-poke', 'ambient-workbench-diary', 'ambient-workbench-focus',
  'ambient-rocket-anchor', 'ambient-rocket-toggle', 'ambient-rocket-dismiss', 'ambient-open-calendar', 'ambient-workbench-anchors',
  'ambient-exploration', 'ambient-exploration-blocked', 'ambient-exploration-moving',
  'ambient-base-anchor', 'ambient-base-state', 'ambient-base-error', 'ambient-base-overview', 'ambient-map-landmarks',
  'ambient-hub-room-locked',
  'ambient-footprint-position', 'ambient-footprint-projection', 'ambient-ground-footprint',
]
for (const type of sceneEvents) {
  surface.addEventListener(type, event => {
    const detail = event instanceof CustomEvent ? event.detail : undefined
    scope.postMessage({ type, detail })
  })
}
surface.addEventListener('ambient-viewport-error', () => scope.postMessage({ type: 'ambient-viewport-error' }))

scope.addEventListener('message', ({ data }: MessageEvent<LunarCommand>) => {
  switch (data.type) {
    case 'init': {
      if (initializing) return
      initializing = true; size = data.size
      void createWorkerLunarViewport(surface, {
        canvas: data.canvas, devicePixelRatio: () => size.ratio,
        reducedMotion: { get matches() { return size.reducedMotion } },
      }, lifetime.signal, waitForActive).then(result => {
        viewport = result
        scope.postMessage({ type: 'ambient-worker-initialized' })
        if (active) result.resume()
        result.setChatMood?.(mood)
      }).catch(error => {
        if (import.meta.env.DEV) console.warn('Lunar worker did not start:', error)
        scope.postMessage({ type: 'ambient-viewport-error' })
      })
      break
    }
    case 'active':
      if (active === data.active) break
      active = data.active
      if (active) {
        for (const resume of waiters) resume()
        waiters.clear()
        viewport?.resume()
      } else viewport?.pause()
      break
    case 'confirm-frame': viewport?.confirmFrame?.(data.token); break
    case 'resize':
      size = data.size
      surface.dispatchEvent(new Event('scene-resize'))
      break
    case 'pointer':
      surface.dispatchEvent(Object.assign(new Event(data.pointer.type, { cancelable: true }), {
        pointerId: data.pointer.pointerId, clientX: data.pointer.clientX, clientY: data.pointer.clientY,
        button: data.pointer.button, isPrimary: data.pointer.isPrimary, pointerType: data.pointer.pointerType,
      }))
      break
    case 'key':
      surface.dispatchEvent(Object.assign(new Event('keydown', { cancelable: true }), { key: data.key }))
      break
    case 'mood': mood = data.mood; viewport?.setChatMood?.(mood); break
    case 'reset': viewport?.resetView(); break
    case 'greet': viewport?.greet(); break
    case 'reply': viewport?.reactToReply(); break
    case 'leave':
      if (!viewport?.leaveScreen?.()) scope.postMessage({ type: 'ambient-worker-close' })
      break
    case 'close-diary': viewport?.closeWorkbenchDiary?.(); break
    case 'focus-workbench': if (active) viewport?.focusWorkbench?.(data.item); break
    case 'rocket-projection': viewport?.setRocketProjection?.(data.active); break
    case 'following': viewport?.setFollowing?.(data.active); break
    case 'exploration': viewport?.setExploring?.(data.active); break
    case 'approach-guide': viewport?.approachGuide?.(); break
    case 'enter-base': viewport?.enterLunarBase?.(); break
    case 'exit-base': viewport?.exitLunarBase?.(); break
    case 'base-overview': viewport?.setLunarOverview?.(data.mode); break
    case 'base-zoom': viewport?.zoomLunarOverview?.(data.amount, data.from, data.to); break
    case 'footprint-capture': viewport?.captureLunarFootprint?.(data.requestId); break
    case 'footprint-markers': viewport?.setLunarFootprintMarkers?.(data.markers); break
    case 'footprint-ground-markers': viewport?.setLunarGroundMarkers?.(data.markers); break
  }
})

surface.addEventListener('ambient-kitten-anchor', event => {
  scope.postMessage({ type: event.type, detail: (event as CustomEvent).detail })
})

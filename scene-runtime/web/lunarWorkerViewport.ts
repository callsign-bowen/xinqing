import type { WindowViewport } from './ambientWindowViewport'
import type { LunarCommand, LunarEvent } from './lunarWorkerProtocol'

export function createLunarWorkerViewport(host: HTMLElement, signal: AbortSignal): WindowViewport {
  signal.throwIfAborted()
  const canvas = document.createElement('canvas')
  if (typeof canvas.transferControlToOffscreen !== 'function' || typeof Worker !== 'function') {
    throw new Error('当前浏览器无法在后台绘制 3D 场景。')
  }
  const offscreen = canvas.transferControlToOffscreen()
  const worker = new Worker(new URL('./lunar-scene.worker.ts', import.meta.url), { type: 'module' })
  const life = new AbortController()
  const listener = { signal: life.signal }
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)')
  const dimensions = () => ({
    width: host.clientWidth, height: host.clientHeight,
    ratio: window.devicePixelRatio || 1, reducedMotion: reducedMotion.matches,
  })
  const send = (command: LunarCommand, transfer: Transferable[] = []) => {
    if (!life.signal.aborted) worker.postMessage(command, transfer)
  }
  const resize = () => send({ type: 'resize', size: dimensions() })
  const observer = new ResizeObserver(resize)
  let active = false
  const pointers = new Set<number>()

  function releasePointer() {
    for (const id of pointers) if (host.hasPointerCapture(id)) host.releasePointerCapture(id)
    pointers.clear()
  }
  function dispose() {
    if (life.signal.aborted) return
    life.abort()
    signal.removeEventListener('abort', dispose)
    releasePointer()
    observer.disconnect()
    worker.terminate()
    canvas.remove()
  }
  function fail() {
    if (life.signal.aborted) return
    dispose()
    host.dispatchEvent(new Event('ambient-viewport-error'))
  }
  worker.addEventListener('message', ({ data }: MessageEvent<LunarEvent>) => {
    if (data.type === 'ambient-viewport-error') fail()
    else host.dispatchEvent(new CustomEvent(data.type, { detail: data.detail }))
  }, listener)
  worker.addEventListener('error', fail, listener)
  worker.addEventListener('messageerror', fail, listener)
  canvas.addEventListener('webglcontextlost', fail, listener)
  signal.addEventListener('abort', dispose, { once: true })
  reducedMotion.addEventListener('change', resize, listener)

  function sendPointer(event: PointerEvent) {
    if (!active || !pointers.has(event.pointerId)) return
    const rect = host.getBoundingClientRect()
    send({ type: 'pointer', pointer: {
      type: event.type, pointerId: event.pointerId, clientX: event.clientX - rect.left, clientY: event.clientY - rect.top,
      button: event.button, isPrimary: event.isPrimary, pointerType: event.pointerType,
    } })
  }
  host.addEventListener('pointerdown', event => {
    if (!active || event.target !== host || (!event.isPrimary && (event.pointerType !== 'touch' || !pointers.size)) || event.button !== 0) return
    pointers.add(event.pointerId)
    try { host.setPointerCapture(event.pointerId) } catch { /* Drag can continue while inside the scene. */ }
    sendPointer(event)
  }, listener)
  host.addEventListener('pointermove', sendPointer, listener)
  for (const eventName of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) {
    host.addEventListener(eventName, event => {
      if (!pointers.has(event.pointerId)) return
      sendPointer(event)
      pointers.delete(event.pointerId)
      if (host.hasPointerCapture(event.pointerId)) host.releasePointerCapture(event.pointerId)
    }, listener)
  }
  host.addEventListener('keydown', event => {
    if (!active || event.target !== host || event.altKey || event.ctrlKey || event.metaKey
      || !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'Enter'].includes(event.key)) return
    event.preventDefault()
    send({ type: 'key', key: event.key })
  }, listener)
  host.tabIndex = 0
  host.setAttribute('aria-label', '月面观星三维场景，可在空白处拖动或按方向键环视')
  canvas.className = 'ambient-window-canvas'
  canvas.setAttribute('aria-hidden', 'true')
  Object.assign(canvas.style, { position: 'absolute', inset: '0', width: '100%', height: '100%', pointerEvents: 'none' })
  host.prepend(canvas)
  observer.observe(host)
  try { send({ type: 'init', canvas: offscreen, size: dimensions() }, [offscreen]) }
  catch (error) { dispose(); throw error }

  return {
    confirmFrame(token) { send({ type: 'confirm-frame', token }) },
    resume() {
      if (active) return
      active = true
      resize()
      send({ type: 'active', active: true })
    },
    pause() {
      if (!active) return
      active = false
      releasePointer()
      send({ type: 'active', active: false })
    },
    resetView: () => send({ type: 'reset' }),
    greet: () => send({ type: 'greet' }),
    reactToReply: () => send({ type: 'reply' }),
    setChatMood: mood => send({ type: 'mood', mood }),
    leaveScreen() { send({ type: 'leave' }); return true },
    closeWorkbenchDiary: () => send({ type: 'close-diary' }),
    focusWorkbench: item => send({ type: 'focus-workbench', item }),
    setRocketProjection: active => send({ type: 'rocket-projection', active }),
    setFollowing: active => send({ type: 'following', active }),
    setExploring: active => send({ type: 'exploration', active }),
    approachGuide: () => send({ type: 'approach-guide' }),
    enterLunarBase: () => send({ type: 'enter-base' }),
    exitLunarBase: () => send({ type: 'exit-base' }),
    setLunarOverview: mode => send({ type: 'base-overview', mode }),
    zoomLunarOverview: (amount, from, to) => send({ type: 'base-zoom', amount, from, to }),
    captureLunarFootprint: requestId => send({ type: 'footprint-capture', requestId }),
    setLunarFootprintMarkers: markers => send({ type: 'footprint-markers', markers }),
    setLunarGroundMarkers: markers => send({ type: 'footprint-ground-markers', markers }),
    greetDog: () => false,
    talkDog: () => false,
    dispose,
  }
}

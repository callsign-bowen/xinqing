import { sceneProfileEntries, type SceneProfileEntry } from './sceneProfileEntries'

const bubbleShapes = [
  { x: -.66, y: -1.59, size: 1.02, bend: -.27, delay: 90, duration: 750 },
  { x: .53, y: -2.52, size: .86, bend: .27, delay: 180, duration: 910 },
  { x: .39, y: -.70, size: .93, bend: -.13, delay: 0, duration: 620 },
  { x: 1.56, y: -1.49, size: .73, bend: .43, delay: 320, duration: 800 },
]

function bubbleLens(): SVGSVGElement {
  const map = document.createElement('canvas')
  map.width = map.height = 40
  const context = map.getContext('2d')!
  const field = context.createImageData(map.width, map.height)
  for (let y = 0; y < map.height; y++) {
    for (let x = 0; x < map.width; x++) {
      const dx = (x + .5) / (map.width / 2) - 1
      const dy = (y + .5) / (map.height / 2) - 1
      const radius = Math.hypot(dx, dy)
      const edge = radius < 1 ? .45 * Math.sin(radius * Math.PI * .86) ** 2 : 0
      field.data.set([128 + dx * edge * 255, 128 + dy * edge * 255, 128, 255], (y * map.width + x) * 4)
    }
  }
  context.putImageData(field, 0, 0)
  const lens = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  lens.setAttribute('width', '0'); lens.setAttribute('height', '0')
  lens.setAttribute('aria-hidden', 'true')
  lens.innerHTML = `<filter id="ocean-home-lens" x="0" y="0" width="100%" height="100%" color-interpolation-filters="sRGB">
    <feImage href="${map.toDataURL()}" x="0" y="0" width="100%" height="100%" preserveAspectRatio="none" result="lens"/>
    <feDisplacementMap in="SourceGraphic" in2="lens" scale="10" xChannelSelector="R" yChannelSelector="G"/>
  </filter>`
  return lens
}

export function createOceanHomeBubbles(surface: HTMLElement, onSelect: (entry: SceneProfileEntry) => void, onChange: (open: boolean) => void) {
  const menu = document.createElement('div')
  menu.className = 'ocean-home-bubbles'
  menu.style.setProperty('--ocean-lens', 'url(#ocean-home-lens)')
  menu.setAttribute('role', 'group')
  menu.setAttribute('aria-label', '章鱼小屋入口')
  menu.hidden = true
  const trigger = document.createElement('button')
  trigger.type = 'button'
  trigger.textContent = '打开章鱼小屋'
  trigger.className = 'ocean-home-keyboard-entry'
  trigger.hidden = true
  trigger.setAttribute('aria-expanded', 'false')
  const buttons = sceneProfileEntries.map(([entry, label, icon], index) => {
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'ocean-home-bubble'
    const { delay, duration } = bubbleShapes[index]
    button.style.setProperty('--bubble-delay', `${delay}ms`)
    button.style.setProperty('--bubble-rise-duration', `${duration}ms`)
    button.style.setProperty('--bubble-drift-delay', `${delay + duration}ms`)
    button.style.setProperty('--bubble-drift-duration', `${4.1 + index * .51}s`)
    button.innerHTML = `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${icon}"/></svg><span>${label}</span>`
    button.addEventListener('click', () => { close(); onSelect(entry) })
    menu.append(button)
    return button
  })
  surface.append(bubbleLens(), trigger, menu)
  let anchor: { x: number; y: number } | undefined
  let previous = ''

  function layout() {
    if (!anchor || menu.hidden) return
    const { clientWidth: width, clientHeight: height } = surface
    const { x, y } = anchor
    const compact = height < 340
    const scale = Math.min(106, width * .242, height * (compact ? .21 : .25))
    const topClearance = compact ? 38 : 68
    const bottomClearance = compact ? 45 : 78
    const minX = Math.min(...bubbleShapes.map(bubble => bubble.x - bubble.size / 2)) * scale
    const maxX = Math.max(...bubbleShapes.map(bubble => bubble.x + bubble.size / 2)) * scale
    const minY = Math.min(...bubbleShapes.map(bubble => bubble.y - bubble.size / 2)) * scale
    const maxY = Math.max(...bubbleShapes.map(bubble => bubble.y + bubble.size / 2)) * scale
    const center = Math.max(9 - minX, Math.min(width - 9 - maxX, x))
    const baseline = Math.max(topClearance - minY, Math.min(height - bottomClearance - maxY, y))
    buttons.forEach((button, i) => {
      const shape = bubbleShapes[i]
      const size = shape.size * scale
      const endX = center + shape.x * scale
      const endY = baseline + shape.y * scale
      button.style.left = `${endX}px`
      button.style.top = `${endY}px`
      button.style.setProperty('--bubble-size', `${size}px`)
      button.style.setProperty('--bubble-label', `${Math.max(10, Math.min(13, size * .143))}px`)
      button.style.setProperty('--bubble-icon', `${Math.max(15, Math.min(23, size * .24))}px`)
      button.style.setProperty('--bubble-from-x', `${x - endX}px`)
      button.style.setProperty('--bubble-from-y', `${y - endY}px`)
      button.style.setProperty('--bubble-bend', `${shape.bend * scale}px`)
      button.style.setProperty('--bubble-drift', `${shape.bend * 22}px`)
    })
  }

  function close(restoreFocus = false) {
    if (menu.hidden) return
    menu.hidden = true
    trigger.setAttribute('aria-expanded', 'false')
    onChange(false)
    if (restoreFocus) trigger.focus({ preventScroll: true })
  }

  function toggle(keyboard = false) {
    if (!anchor) return
    if (!menu.hidden) { close(keyboard); return }
    menu.hidden = false
    trigger.setAttribute('aria-expanded', 'true')
    layout()
    onChange(true)
    if (keyboard) buttons[0].focus({ preventScroll: true })
  }

  trigger.addEventListener('click', () => toggle(true))
  menu.addEventListener('keydown', event => {
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(true) }
  })

  return {
    toggle, close,
    position(x: number, y: number, visible: boolean) {
      const signature = visible ? `${x}:${y}:${surface.clientWidth}:${surface.clientHeight}` : ''
      if (signature === previous) return
      previous = signature
      anchor = visible ? {x, y} : undefined
      trigger.hidden = !visible
      if (!visible) { close(); return }
      trigger.style.left = `${x}px`
      trigger.style.top = `${y}px`
      layout()
    },
  }
}

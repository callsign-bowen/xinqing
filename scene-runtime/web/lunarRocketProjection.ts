import { sceneProfileEntries, type SceneProfileEntry } from './sceneProfileEntries'
import './lunarRocketProjection.css'

interface RocketAnchor { visible: boolean; x: number; y: number; windowX: number; windowY: number }

export function createLunarRocketProjection(
  host: HTMLElement,
  onSelect: (entry: SceneProfileEntry) => void,
  onChange: (open: boolean) => void,
) {
  const trigger = document.createElement('button')
  trigger.type = 'button'
  trigger.className = 'lunar-rocket-trigger'
  trigger.innerHTML = '<span>全息投影</span>'
  trigger.hidden = true
  trigger.setAttribute('aria-expanded', 'false')
  const projection = document.createElement('div')
  projection.className = 'lunar-rocket-projection'
  projection.hidden = true
  projection.innerHTML = '<div class="lunar-rocket-beam" aria-hidden="true"></div><div class="lunar-rocket-light" aria-hidden="true"></div><div class="lunar-rocket-options" id="lunar-rocket-options" role="group" aria-label="火箭全息投影"></div>'
  const options = projection.querySelector<HTMLElement>('.lunar-rocket-options')!
  trigger.setAttribute('aria-controls', options.id)
  let anchor: RocketAnchor | undefined
  const order: SceneProfileEntry[] = ['account', 'mascot', 'about', 'feedback']
  const buttons = order.map((key, index) => {
    const [entry, label, path] = sceneProfileEntries.find(([entry]) => entry === key)!
    const button = document.createElement('button')
    button.type = 'button'
    button.innerHTML = `<svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${path}"/></svg><span>${entry === 'about' ? '关于我' : label}</span>`
    button.style.setProperty('--option-delay', `${195 + index * 95}ms`)
    button.addEventListener('click', () => { close(); onSelect(entry) })
    options.append(button)
    return button
  })
  host.append(trigger, projection)

  function layout() {
    if (!anchor) return
    trigger.style.left = `${anchor.x}px`
    trigger.style.top = `${anchor.y}px`
    if (projection.hidden) return
    const width = Math.min(330, host.clientWidth - 30)
    const x = Math.max(15, Math.min(host.clientWidth - width - 15, anchor.windowX - width * .5))
    const y = Math.max(69, Math.min(host.clientHeight - 203, anchor.windowY - 167))
    options.style.width = `${width}px`
    options.style.left = `${x}px`
    options.style.top = `${y}px`
    projection.style.setProperty('--lens-x', `${anchor.windowX}px`)
    projection.style.setProperty('--lens-y', `${anchor.windowY}px`)
    projection.style.setProperty('--beam-left', `${x + 6}px ${y + 10}px`)
    projection.style.setProperty('--beam-right', `${x + width - 6}px ${y + 10}px`)
    projection.style.setProperty('--beam-top', `${y + 10}px`)
  }

  function close(focus = false) {
    if (projection.hidden) return
    projection.hidden = true
    trigger.setAttribute('aria-expanded', 'false')
    onChange(false)
    if (focus && anchor) trigger.focus({ preventScroll: true })
  }

  function toggle(keyboard = false) {
    if (!anchor) return
    if (!projection.hidden) { close(keyboard); return }
    projection.hidden = false
    trigger.setAttribute('aria-expanded', 'true')
    layout()
    onChange(true)
    if (keyboard) buttons[0].focus({ preventScroll: true })
  }

  trigger.addEventListener('click', event => toggle(event.detail === 0))
  options.addEventListener('keydown', event => {
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(true) }
  })
  const resize = new ResizeObserver(layout)
  resize.observe(host)

  return {
    toggle, close,
    position(point: RocketAnchor) {
      anchor = point.visible ? point : undefined
      trigger.hidden = !anchor
      if (!anchor) close()
      else layout()
    },
    dispose() { resize.disconnect(); close(); trigger.remove(); projection.remove() },
  }
}

export interface SceneMessage {
  kind: 'assistant' | 'scene-invitation' | 'user' | 'pending' | 'error'
  text: string
}

export function latestSceneMessage<T extends SceneMessage>(messages: readonly T[]): T | undefined {
  for (let i = messages.length - 1; i >= 0; i--) {
    const message = messages[i]
    if (message.kind !== 'pending' && message.kind !== 'error' && message.text.trim()) return message
  }
}

/** Project the visible conversation without creating or storing another chat. */
export function sceneConversation(messages: readonly SceneMessage[], pending: boolean) {
  const last = messages.at(-1)
  if (last?.kind === 'error') return { state: 'error', text: last.text || '这条消息没有发出去，可以在聊天记录里重试。' }
  if (last?.kind === 'scene-invitation') return { state: 'invitation', text: '我在这儿陪你。你现在在做什么呀？' }
  // Streaming text is already visible in the main chat before it is persisted.
  if (last?.kind === 'assistant' && last.text.trim()) return { state: 'reply', text: last.text }
  if (pending || last?.kind === 'pending') return { state: 'thinking', text: 'Nuo 正在想，稍等一下…' }
  if (last?.kind === 'user') return { state: 'unanswered', text: '这条消息还没有收到完整回复，可以继续说，或在聊天记录里查看。' }
  return { state: 'idle', text: '点一下场景里的伙伴，和 Nuo 聊聊吧。' }
}

export interface SceneChatProgress { sessionId: string; pending: boolean; assistantCount: number }

export function hasSceneReply(previous: SceneChatProgress | undefined, next: SceneChatProgress) {
  return !!previous && previous.sessionId === next.sessionId && previous.pending && !next.pending && next.assistantCount > previous.assistantCount
}

export function sceneAnchor(value: unknown) {
  if (!value || typeof value !== 'object') return undefined
  const point = value as { x?: unknown; y?: unknown; visible?: unknown; bounds?: Partial<SpeechBounds> }
  if (typeof point.x !== 'number' || typeof point.y !== 'number' || !Number.isFinite(point.x) || !Number.isFinite(point.y)) return undefined
  const b = point.bounds
  const bounds = b && Number.isFinite(b.left) && Number.isFinite(b.right) && Number.isFinite(b.top) && Number.isFinite(b.bottom)
    && b.left! < b.right! && b.top! < b.bottom! ? b as SpeechBounds : undefined
  return { x: Math.max(0, Math.min(1, point.x)), y: Math.max(0, Math.min(1, point.y)), visible: point.visible === true, ...(bounds && { bounds }) }
}

type SpeechBounds = { left: number; right: number; top: number; bottom: number }
type SpeechSide = 'left' | 'right' | 'above' | 'below'

// The SVG uses the same ellipses as the desktop cloud mask.
const cloudLobes = [
  [50, 51, 47, 45], [23, 34, 23, 32], [49, 36, 24, 36],
  [77, 35, 23, 31], [15, 54, 15, 29], [85, 53, 15, 28],
  [23, 68, 21, 29], [53, 64, 26, 36], [77, 68, 21, 29]
]

export function cloudOutline(width: number, height: number) {
  return cloudLobes.map(([x, y, rx, ry]) => {
    const cx = width * x / 100, cy = height * y / 100
    const radiusX = width * rx * .0098, radiusY = height * ry * .0098
    const arc = `A ${radiusX.toFixed(2)} ${radiusY.toFixed(2)} 0 0 1`
    const right = `${(cx + radiusX).toFixed(2)} ${cy.toFixed(2)}`
    return `M ${right} ${arc} ${(cx - radiusX).toFixed(2)} ${cy.toFixed(2)} ${arc} ${right} Z `
  }).join('')
}

export function cloudTail(side: SpeechSide, offset: number, width: number, height: number) {
  const t = Math.round(offset * 10) / 10
  // Match the winding of the body so overlapping parts keep one translucent fill.
  switch (side) {
    case 'right': return `M -11 ${t} L 17 ${t - 11} L 17 ${t + 11} Z`
    case 'left': return `M ${width + 11} ${t} L ${width - 17} ${t + 11} L ${width - 17} ${t - 11} Z`
    case 'above': return `M ${t - 11} ${height - 17} L ${t + 11} ${height - 17} L ${t} ${height + 11} Z`
    case 'below': return `M ${t} -11 L ${t + 11} 17 L ${t - 11} 17 Z`
  }
}

/** Position the cloud around the projected head, within the space between the scene controls. */
export function placeSceneSpeech(
  anchor: { x: number; y: number },
  area: { left: number; right: number; top: number; bottom: number },
  bubble: { width: number; height: number },
  previous?: SpeechSide,
  aboveModel = false,
  model?: SpeechBounds
) {
  const { width, height } = bubble
  if (width <= 0 || height <= 0 || width > area.right - area.left || height > area.bottom - area.top) return

  const sideGap = 39
  const verticalGap = 25
  const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value))
  const modelTop = model?.top ?? anchor.y
  if (aboveModel && modelTop - height - 32 >= area.top) {
    const x = clamp(anchor.x - width / 2, area.left, area.right - width)
    return { side: 'above', x, y: Math.min(area.bottom - height, modelTop - height - 32), tail: clamp(anchor.x - x, width * .22, width * .78) } as const
  }
  const left = Math.min(area.right - width, (model?.left ?? anchor.x) - sideGap - width)
  const right = Math.max(area.left, (model?.right ?? anchor.x) + sideGap)
  const fitsLeft = left >= area.left
  const fitsRight = right + width <= area.right
  if (fitsLeft || fitsRight) {
    const side = fitsRight && (previous !== 'left' || !fitsLeft) ? 'right' : 'left'
    const y = clamp(anchor.y - height * .62, area.top, area.bottom - height)
    return { side, x: side === 'right' ? right : left, y, tail: clamp(anchor.y - y, height * .30, height * .72) } as const
  }

  const above = anchor.y - verticalGap - height
  const below = anchor.y + verticalGap
  const side = above >= area.top || (below + height > area.bottom && anchor.y - area.top >= area.bottom - anchor.y)
    ? 'above' : 'below'
  const x = clamp(anchor.x - width / 2, area.left, area.right - width)
  if (model) {
    const y = Math.max(area.top, model.bottom + verticalGap)
    if (y + height > area.bottom) return
    return { side: 'below', x, y, tail: clamp(anchor.x - x, width * .22, width * .78) } as const
  }
  const y = clamp(side === 'above' ? above : below, area.top, area.bottom - height)
  return { side, x, y, tail: clamp(anchor.x - x, width * .22, width * .78) } as const
}

import type { CompanionContext, CompanionTurn } from '../../kernel/api'

interface CompanionMessage {
  role: 'user' | 'assistant'
  text: string
  sendError?: string
  companionTurn?: CompanionTurn | null
  sceneInvitation?: boolean
}

/** Keep the user's exact words with the thread, even after they leave the model's recent history. */
export function companionThread(messages: readonly CompanionMessage[]) {
  const context: CompanionContext = { phase: 'neutral', direction: null, reasons: [] }
  let start = 0
  let classified = false
  let sceneInvited = false
  messages.forEach((message, index) => {
    if (message.role === 'assistant' && context.phase === 'unknown' && message.sceneInvitation) sceneInvited = true
    if (message.role !== 'user' || message.sendError || message.companionTurn === undefined) return
    classified = true
    const turn = message.companionTurn
    if (!turn) return
    if (turn.status === 'clear') {
      start = index + 1
      context.phase = 'neutral'
      context.direction = null
      context.reasons = []
      sceneInvited = false
      return
    }
    if (turn.status === 'asking' || turn.status === 'unknown' || turn.status === 'known') {
      if (context.phase === 'neutral') start = index
      context.phase = turn.status
      if (turn.status !== 'unknown') sceneInvited = false
      if (turn.status !== 'known') context.reasons = []
      else context.reasons = [...new Set([...context.reasons, ...turn.reasons])].slice(-5)
    }
    if (turn.direction) context.direction = turn.direction
  })
  return { ...context, start, classified, sceneInvited }
}

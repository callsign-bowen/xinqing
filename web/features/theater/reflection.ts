import type { NuoApi } from '../../kernel/api'
import type { StageState, TheaterEpisode, TheaterStage } from './stage'
import './reflection.css'

export const IMAGINATION_PROMPT = '接下来请闭上眼睛，发挥你的想象吧。'

export function revisionLines(episode: TheaterEpisode | null) {
  return (episode?.script.beats ?? []).flatMap((beat, index) =>
    beat.actor === 'me' && (beat.kind == null || beat.kind === 'speech') && typeof beat.line === 'string' && beat.line.trim() ? [{ index, beat }] : [])
}

export function createTheaterReflection(stage: TheaterStage, alternatives: NuoApi['theater']['alternatives']) {
  type Step = 'prompt' | 'lines' | 'reason' | 'options' | 'custom' | 'complete'
  const element = document.createElement('section')
  element.className = 'theater-reflection'
  element.hidden = true
  element.setAttribute('aria-label', '回看自己的台词')
  element.innerHTML = `
    <div data-review-view="prompt">
      <p>刚才有没有哪一幕，你想试试换一种说法？</p>
      <button type="button" data-review-start>回看我的台词</button>
    </div>
    <div data-review-view="lines" hidden>
      <h3 tabindex="-1">选一句你想重说的台词</h3>
      <div class="theater-review-lines"></div>
      <button type="button" data-review-back>返回演绎</button>
    </div>
    <form data-review-view="reason" hidden>
      <p class="theater-review-original"></p>
      <label><span>你为什么想改这句话？<small>（选填）</small></span><textarea name="reason" rows="2" maxlength="600"></textarea></label>
      <div class="theater-review-actions">
        <button type="button" data-review-lines>换一句回看</button>
        <div class="theater-review-actions">
          <button type="button" data-review-skip>直接看其他说法</button>
          <button type="submit" disabled>发送原因</button>
        </div>
      </div>
    </form>
    <div data-review-view="options" hidden>
      <h3 tabindex="-1">你想怎么说？</h3>
      <p class="theater-review-status" role="status"></p>
      <div class="theater-review-options"><button type="button" data-review-custom>D · 我自己写一句</button></div>
      <div class="theater-review-actions"><button type="button" data-review-reason>返回修改原因</button><button type="button" data-review-retry hidden>重试</button></div>
    </div>
    <form data-review-view="custom" hidden>
      <label>写下你想说的那句话<textarea name="line" rows="2" maxlength="240" required></textarea></label>
      <div class="theater-review-actions"><button type="button" data-review-options>返回选项</button><button type="submit">提交这句话</button></div>
    </form>
    <div data-review-view="complete" hidden><p tabindex="-1">${IMAGINATION_PROMPT}</p></div>`

  const $ = <T extends HTMLElement = HTMLElement>(selector: string) => element.querySelector<T>(selector)!
  const reason = $<HTMLTextAreaElement>('[name="reason"]')
  const sendReason = $<HTMLButtonElement>('[data-review-view="reason"] [type="submit"]')
  const custom = $<HTMLTextAreaElement>('[name="line"]')
  const list = $('.theater-review-lines')
  const choices = $('.theater-review-options')
  const status = $('.theater-review-status')
  const retry = $('[data-review-retry]')
  const customButton = $('[data-review-custom]')
  let episode: TheaterEpisode | null = null
  let selected = -1
  let step: Step | undefined
  let request: AbortController | undefined
  let submittedReason: string | undefined

  function updateReasonButton() {
    sendReason.disabled = !reason.value.trim()
  }

  function show(view: Step, focus?: HTMLElement) {
    step = view
    element.dataset.step = view
    element.hidden = false
    for (const panel of element.querySelectorAll<HTMLElement>('[data-review-view]')) panel.hidden = panel.dataset.reviewView !== view
    focus?.focus()
  }

  function reset() {
    request?.abort()
    request = undefined
    submittedReason = undefined
    episode = null
    selected = -1
    step = undefined
    delete element.dataset.step
    element.hidden = true
    reason.value = custom.value = ''
    updateReasonButton()
  }

  function sync(state: StageState) {
    if (state.episode?.id !== episode?.id) {
      reset()
      episode = state.episode
    }
    if (active()) return
    if (episode && state.index >= state.total && revisionLines(episode).length) show('prompt')
    else element.hidden = true
  }

  function makeButton(text: string, onClick: () => void) {
    const button = document.createElement('button')
    button.type = 'button'
    button.textContent = text
    button.addEventListener('click', onClick)
    return button
  }

  function showLines() {
    list.replaceChildren(...revisionLines(episode).map(({ index, beat }) => makeButton(
      `第 ${index + 1} 幕 · 「${beat.line}」${beat.certainty === 'gist' ? '（大意）' : ''}`,
      () => {
        if (selected !== index) {
          reason.value = custom.value = ''
          updateReasonButton()
        }
        selected = index
        $('.theater-review-original').textContent = `第 ${index + 1} 幕 · 「${beat.line}」${beat.certainty === 'gist' ? '（大意）' : ''}`
        stage.pause()
        stage.show(index)
        show('reason', reason)
      }
    )))
    show('lines', $('[data-review-view="lines"] h3'))
  }

  function continueWith(line: string) {
    if (!line.trim()) return
    request?.abort()
    request = undefined
    stage.pause()
    show('complete', $('[data-review-view="complete"] p'))
  }

  async function suggest(explanation?: string) {
    if (!episode || selected < 0 || request) return
    submittedReason = explanation
    const controller = new AbortController()
    request = controller
    choices.replaceChildren(customButton)
    retry.hidden = true
    status.textContent = explanation ? '正在结合你的原因和当时的对话想三种说法…' : '正在根据当时的对话想三种说法…'
    show('options', $('[data-review-view="options"] h3'))
    try {
      const result = await alternatives(episode.script, selected, explanation, controller.signal)
      if (request !== controller) return
      if (!Array.isArray(result.options) || result.options.length !== 3) throw new Error('暂时没有收到三种说法，可以重试。')
      choices.prepend(...result.options.map((line, index) => makeButton(`${'ABC'[index]} · ${line}`, () => continueWith(line))))
      status.textContent = ''
    } catch (error) {
      if (request !== controller) return
      status.textContent = error instanceof Error ? error.message : '暂时没有收到建议。'
      retry.hidden = false
    } finally {
      if (request === controller) request = undefined
    }
  }

  function active() { return !!step && step !== 'prompt' }

  $('[data-review-start]').addEventListener('click', showLines)
  $('[data-review-back]').addEventListener('click', () => {
    step = undefined
    stage.show(stage.state().total)
    $('[data-review-start]').focus()
  })
  $('[data-review-lines]').addEventListener('click', showLines)
  reason.addEventListener('input', updateReasonButton)
  $('[data-review-skip]').addEventListener('click', () => { void suggest() })
  $('[data-review-reason]').addEventListener('click', () => {
    request?.abort()
    request = undefined
    show('reason', reason)
  })
  retry.addEventListener('click', () => { void suggest(submittedReason) })
  customButton.addEventListener('click', () => show('custom', custom))
  $('[data-review-options]').addEventListener('click', () => show('options', customButton))
  $('[data-review-view="reason"]').addEventListener('submit', event => {
    event.preventDefault()
    const explanation = reason.value.trim()
    if (explanation) void suggest(explanation)
  })
  $('[data-review-view="custom"]').addEventListener('submit', event => { event.preventDefault(); continueWith(custom.value) })
  for (const input of [reason, custom]) {
    input.enterKeyHint = 'send'
    input.addEventListener('keydown', event => {
      if (event.key !== 'Enter' || event.shiftKey || event.isComposing || event.keyCode === 229) return
      event.preventDefault()
      input.form?.requestSubmit()
    })
  }

  return { element, sync, reset, active }
}

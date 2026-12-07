/**
 * 共享默剧舞台。按时间轴布置演员、视线、表情和动作。
 * 弹窗播放器（AI 页「演绎」）和 3D 场景里的电视屏幕共用它。
 *
 * 第 -1 拍是标题卡，最后一拍之后是“完”卡；每一拍同步演员的位置、表情、动作和台词气泡。
 */
import { buildTimeline, openingPositions } from './timeline.mjs'
import { createPuppet, escapeHtml, setPuppetMood } from './puppet'
import { assignActors } from './cast'
import './stage.css'

export interface TheaterBeat { actor: string; kind?: 'speech' | 'thought' | 'action'; action: string; mood: string; line: string; certainty: 'said' | 'gist'; target?: string }
export interface TheaterScript { title: string; setting: string; cast: Array<{ id: string; name: string; role: string }>; beats: TheaterBeat[]; unknown?: string }
export interface TheaterEpisode { id: string; round: number; createdAt: number; script: TheaterScript }

interface Step extends TheaterBeat { positions: Record<string, number>; facing: Record<string, number>; duration: number; speechPosition?: number }

const ACTION_LABEL: Record<string, string> = {
  enter: '走上前来', exit: '离开了', speak: '开口', shout: '大声喊', point: '指着对方', cross_arms: '抱起胳膊',
  turn_away: '转过身去', step_forward: '逼近一步', step_back: '往后退了一步', stomp: '重重一跺脚', slump: '垂下了头',
  cry: '哭了', shake_head: '摇头', nod: '点头', sigh: '叹了口气', freeze: '愣在原地', wave_off: '摆摆手', hold_head: '抱住了头',
  hesitate: '迟疑了一下', listen: '看向对方', smile: '笑了笑'
}

function setType(setting: string) {
  if (/公司|会议|办公室|工位|职场/.test(setting)) return 'work'
  if (/学校|教室|课堂|自习/.test(setting)) return 'school'
  if (/宿舍|卧室|客厅|家里|餐厅/.test(setting)) return 'room'
  return ''
}

/** 没有演绎时舞台上那张说明卡。电视里也用同一套文字。 */
export function emptyNotice(status: string, where: 'page' | 'scene' = 'page', prop = '电视'): { title: string; body: string } {
  if (status) return { title: status.startsWith('正在') ? '正在排演' : '暂时没有演绎', body: status }
  return where === 'scene'
    ? { title: '还没有开演', body: `聊聊你和别人之间发生的事，想回看时再点${prop}` }
    : { title: '还没有开演', body: '先和 Nuo 聊聊当时发生了什么、谁在场、各自说了什么，想回看时再点「演绎」。' }
}

export interface StageState {
  /** -1 开场，0..total-1 各拍，total 谢幕 */
  index: number
  total: number
  playing: boolean
  episode: TheaterEpisode | null
}

export interface TheaterStage {
  element: HTMLElement
  load(episode: TheaterEpisode, autoplay?: boolean): void
  /** 没有剧可演：幕布合着，显示一张说明卡。 */
  empty(title: string, body: string): void
  show(index: number): void
  next(): void
  prev(): void
  restart(): void
  toggle(): void
  pause(): void
  state(): StageState
  clear(): void
}

export function createTheaterStage(options: {
  /** fill：铺满 3D 场景的道具屏幕；默认按舞台比例自适应宽度 */
  fit?: 'fill'
  onChange?(state: StageState): void
} = {}): TheaterStage {
  const view = document.createElement('div')
  view.className = 'theater-view'
  if (options.fit) view.dataset.fit = options.fit
  view.innerHTML = `
    <div class="theater-stage" data-state="closed">
      <div class="theater-wall"></div>
      <div class="theater-sign"></div>
      <div class="theater-spot"></div>
      <div class="theater-set" aria-hidden="true"><i></i><i></i><i></i></div>
      <div class="theater-cast"></div>
      <div class="theater-curtain theater-curtain-l"></div>
      <div class="theater-curtain theater-curtain-r"></div>
      <div class="theater-intertitle" hidden></div>
      <div class="theater-announcement" aria-live="polite" aria-atomic="true"></div>
    </div>`
  const $ = (selector: string) => view.querySelector<HTMLElement>(selector)!
  const stage = $('.theater-stage')
  stage.style.setProperty('--theater-scenery', `url("${import.meta.env.BASE_URL}theater/stage.webp")`)
  const castLayer = $('.theater-cast')
  const sign = $('.theater-sign')
  const spot = $('.theater-spot')
  const intertitle = $('.theater-intertitle')
  const announcement = $('.theater-announcement')
  const bubble = document.createElement('div')
  bubble.className = 'theater-bubble'
  bubble.hidden = true
  bubble.setAttribute('aria-hidden', 'true')
  const bubbleText = document.createElement('span')
  const bubbleNote = document.createElement('small')
  bubble.append(bubbleText, bubbleNote)

  let current: TheaterEpisode | null = null
  let steps: Step[] = []
  let index = -1
  let playing = false
  let timer: ReturnType<typeof setTimeout> | undefined
  const puppets = new Map<string, HTMLElement>()

  const snapshot = (): StageState => ({ index, total: steps.length, playing, episode: current })
  const notify = () => {
    stage.dataset.playing = String(playing)
    options.onChange?.(snapshot())
  }
  const nameOf = (id: string) => current?.script.cast.find(member => member.id === id)?.name || ''

  function resetCast() {
    clearTimeout(timer)
    bubble.hidden = true
    announcement.textContent = ''
    delete stage.dataset.lighting
    castLayer.innerHTML = ''
    puppets.clear()
  }

  function place(positions: Record<string, number>, facing: Record<string, number>) {
    for (const [id, puppet] of puppets) {
      const x = positions[id]
      const stageX = x >= 0 && x <= 100 ? 50 + (x - 50) * .82 : x
      puppet.style.setProperty('--x', `${stageX}%`)
      puppet.style.setProperty('--speaker-x', `${stageX}cqw`)
      puppet.style.setProperty('--bubble-offset', stageX < 50 ? '7cqw' : '-7cqw')
      puppet.style.setProperty('--facing', String(facing[id] ?? 1))
      puppet.dataset.offstage = String(positions[id] < -5 || positions[id] > 105)
    }
  }

  /** 每个人截至第 i 拍最后一次出现时的表情。 */
  function moodsUntil(i: number) {
    const moods: Record<string, string> = {}
    for (let k = 0; k <= i && k < steps.length; k++) moods[steps[k].actor] = steps[k].mood
    return moods
  }

  function show(i: number) {
    if (!current) return
    clearTimeout(timer)
    index = Math.max(-1, Math.min(steps.length, i))
    stage.dataset.state = index < 0 ? 'opening' : 'open'
    const thought = steps[index]?.kind === 'thought'
    stage.dataset.lighting = thought ? 'thought' : 'shared'
    bubble.hidden = true
    announcement.textContent = ''
    const moods = moodsUntil(index)
    for (const [id, puppet] of puppets) {
      puppet.dataset.act = 'idle'
      puppet.dataset.active = 'false'
      delete puppet.dataset.listening
      delete puppet.dataset.speaking
      setPuppetMood(puppet, moods[id] || 'calm')
    }
    stage.classList.remove('theater-shake')
    if (index < 0) {
      const opening = openingPositions(current.script)
      place(opening.positions, opening.facing)
      intertitle.hidden = false
      intertitle.dataset.kind = 'opening'
      intertitle.innerHTML = `<small>${escapeHtml(current.script.setting)}</small><strong>${escapeHtml(current.script.title)}</strong>`
      spot.style.opacity = '0'
    } else if (index >= steps.length) {
      const last = steps[steps.length - 1]
      place(last.positions, last.facing)
      intertitle.hidden = false
      intertitle.dataset.kind = 'end'
      intertitle.innerHTML = '<strong>完</strong><small>这是根据你讲的内容排的，可能和当时不完全一样</small>'
      spot.style.opacity = '0'
    } else {
      const step = steps[index]
      const line = typeof step.line === 'string' ? step.line.trim() : ''
      intertitle.hidden = true
      const positions = step.speechPosition === undefined ? step.positions : { ...step.positions, [step.actor]: step.speechPosition }
      place(positions, step.facing)
      const puppet = puppets.get(step.actor)
      const name = nameOf(step.actor)
      if (puppet) {
        void puppet.offsetWidth // 重新触发同名动作的动画
        puppet.dataset.act = step.action
        puppet.dataset.active = 'true'
        const listener = step.target && puppets.get(step.target)
        if (listener && !thought) listener.dataset.listening = 'true'
        if (line) {
          if (!thought) puppet.dataset.speaking = 'true'
          bubble.dataset.kind = thought ? 'thought' : 'speech'
          bubbleText.textContent = line
          const gist = step.certainty === 'gist'
          bubbleNote.textContent = thought ? gist ? '心里想 · 大意' : '心里想' : gist ? '大意' : ''
          bubbleNote.hidden = !bubbleNote.textContent
          puppet.append(bubble)
          bubble.hidden = false
          announcement.textContent = `${name}${thought ? '心里想' : '说'}：${line}${gist ? '（大意）' : ''}`
        }
        spot.style.opacity = '1'
        spot.style.setProperty('--x', puppet.style.getPropertyValue('--x'))
      }
      if (step.action === 'stomp') { void stage.offsetWidth; stage.classList.add('theater-shake') }
      if (!line && Object.hasOwn(ACTION_LABEL, step.action)) announcement.textContent = `${name}${ACTION_LABEL[step.action]}`
    }
    if (index >= steps.length) playing = false
    if (playing) timer = setTimeout(() => show(index + 1), index < 0 ? 2700 : steps[index].duration)
    notify()
  }

  const handle: TheaterStage = {
    element: view,
    load(episode, autoplay = true) {
      resetCast()
      current = episode
      steps = buildTimeline(episode.script) as Step[]
      const actors = assignActors(episode.script.cast)
      castLayer.dataset.count = episode.script.cast.length >= 3 ? 'group' : 'pair'
      for (const member of episode.script.cast) {
        const puppet = createPuppet(member, actors.get(member.id)!)
        puppets.set(member.id, puppet)
        castLayer.append(puppet)
      }
      sign.textContent = episode.script.setting
      stage.dataset.set = setType(episode.script.setting)
      stage.dataset.state = 'closed'
      void stage.offsetWidth
      playing = autoplay
      show(-1)
    },
    empty(title, body) {
      resetCast()
      current = null; steps = []; index = -1; playing = false
      sign.textContent = ''
      spot.style.opacity = '0'
      stage.dataset.state = 'closed'
      delete stage.dataset.set
      intertitle.hidden = false
      intertitle.dataset.kind = 'empty'
      intertitle.innerHTML = `<strong>${escapeHtml(title)}</strong><small>${escapeHtml(body)}</small>`
      notify()
    },
    show,
    next() { show(index + 1) },
    prev() { show(index - 1) },
    restart() { playing = true; stage.dataset.state = 'closed'; void stage.offsetWidth; show(-1) },
    toggle() {
      if (!current) return
      if (index >= steps.length) { handle.restart(); return }
      playing = !playing
      if (playing) show(index); else { clearTimeout(timer); notify() }
    },
    pause() {
      if (!playing) return
      playing = false; clearTimeout(timer); notify()
    },
    state: snapshot,
    clear() {
      resetCast()
      current = null; steps = []; index = -1; playing = false
    }
  }
  return handle
}

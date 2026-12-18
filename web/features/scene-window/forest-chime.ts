export function meditationFrame(elapsedMs: number, durationMs: number, interval: number) {
  const elapsed = Math.min(durationMs, Math.max(0, elapsedMs))
  const remaining = Math.ceil((durationMs - elapsed) / 1000)
  const phase = elapsed % 10000
  const inhale = phase < 4000
  const progress = inhale ? phase / 4000 : (10000 - phase) / 6000
  return {
    time: [Math.floor(remaining / 60), remaining % 60].map(n => String(n).padStart(2, '0')).join(':'),
    done: remaining === 0,
    cue: inhale ? '轻轻吸气' : '慢慢呼气',
    expansion: (1 - Math.cos(Math.PI * progress)) / 2,
    bell: interval > 0 ? Math.floor(elapsed / (interval * 1000)) : 0,
  }
}

// Start audio only from a user gesture. A short overtone gives each tube a woody attack.
function createChime() {
  let context: AudioContext | undefined
  function silence() {
    if (context) void context.close().catch(() => {})
    context = undefined
  }
  function activate(play: boolean, onUnavailable: () => void) {
    try {
      context ??= new AudioContext()
      const audio = context
      if (audio.state !== 'running') void audio.resume().catch(() => {
        if (context === audio) onUnavailable()
      })
      if (!play) return
      for (const [hz, delay] of [[523.25, 0], [783.99, .17], [659.25, .42]]) {
        const start = audio.currentTime + delay
        for (const [ratio, level, decay] of [[1, .105, 3.2], [2.73, .023, .48], [4.1, .008, .17]]) {
          const oscillator = audio.createOscillator()
          const envelope = audio.createGain()
          oscillator.frequency.value = hz * ratio
          envelope.gain.setValueAtTime(0, start)
          envelope.gain.linearRampToValueAtTime(level, start + .012)
          envelope.gain.exponentialRampToValueAtTime(.00001, start + decay)
          oscillator.connect(envelope).connect(audio.destination)
          oscillator.start(start)
          oscillator.stop(start + decay)
        }
      }
    } catch { silence(); onUnavailable() }
  }
  return { activate, silence }
}

export function mountChime(body: HTMLElement, close: () => void, signal: AbortSignal) {
  const audio = createChime()
  let minutes = 3, interval = 60, guided = true, muted = false
  let tick: number | undefined
  let elapsed = 0, started = 0, lastBell = 0
  function stopTimer() {
    window.clearInterval(tick)
    tick = undefined
  }
  function stop() {
    stopTimer()
    audio.silence()
  }
  signal.addEventListener('abort', stop, { once: true })
  function ring(play = true) {
    if (!muted) audio.activate(play, () => {
      const hint = body.querySelector('.grove-audio-hint')
      if (hint) hint.textContent = '铃声暂时不可用，可以跟随画面练习。'
    })
  }
  function setup() {
    stop()
    body.scrollTop = 0
    body.innerHTML = `
      <p class="grove-intro">听一声风铃，把注意力带回这一刻。</p>
      <fieldset><legend>时长</legend><div class="grove-row" data-duration></div></fieldset>
      <fieldset><legend>练习方式</legend><div class="grove-row" data-guide></div></fieldset>
      <fieldset><legend>风铃声</legend><div class="grove-row" data-bell></div></fieldset>
      <p class="grove-hint grove-audio-hint" role="status"></p>
      <button class="grove-primary">开始冥想</button>`
    function choices<T>(selector: string, options: [T, string][], selected: T, onSelect: (value: T) => void) {
      const group = body.querySelector(selector)!
      for (const [value, label] of options) {
        const button = document.createElement('button')
        button.textContent = label
        button.setAttribute('aria-pressed', String(value === selected))
        button.onclick = () => {
          group.querySelectorAll('button').forEach(item => item.setAttribute('aria-pressed', String(item === button)))
          onSelect(value)
        }
        group.append(button)
      }
    }
    choices<number>('[data-duration]', [1, 3, 5, 10].map(n => [n, n + ' 分钟']), minutes, value => minutes = value)
    choices('[data-guide]', [[true, '跟随呼吸'], [false, '自由静坐']], guided, value => guided = value)
    const hint = body.querySelector<HTMLElement>('.grove-hint')!
    function updateHint() {
      hint.textContent = muted ? '全程静音，倒计时结束后会显示完成页。' : '开始和结束时会响铃，调低音量更轻柔。'
    }
    choices<number>('[data-bell]', [[-1, '静音'], [0, '仅首尾'], [30, '每半分钟'], [60, '每分钟']], muted ? -1 : interval, value => {
      muted = value < 0
      interval = Math.max(0, value)
      updateHint()
      audio.silence()
      ring()
    })
    updateHint()
    body.querySelector<HTMLButtonElement>('.grove-primary')!.onclick = start
  }
  function finish() {
    // Reuse the context unlocked by the start gesture for the final bell.
    stopTimer()
    body.innerHTML = `
      <h3 tabindex="-1">练习完成</h3>
      <p class="grove-intro">你给自己留了 ${minutes} 分钟。听听周围的声音，慢慢回到营地。</p>
      <p class="grove-hint grove-audio-hint" role="status"></p>
      <div class="grove-row"><button>再来一次</button><button class="grove-primary">回到森林</button></div>`
    body.querySelector('h3')!.focus()
    body.querySelector('button')!.onclick = setup
    body.querySelector<HTMLButtonElement>('.grove-primary')!.onclick = close
    ring()
  }
  function start() {
    stop()
    elapsed = lastBell = 0
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches
    const guide = still ? '跟随文字提示，自然地吸气和呼气。' : '光圈展开时吸气，收拢时呼气。'
    body.scrollTop = 0
    body.innerHTML = `
      <div class="grove-breath">
        <div class="grove-halo"></div>
        <strong role="timer"></strong>
        <span aria-live="polite"></span>
      </div>
      <p class="grove-intro">${guided ? guide + '<br>不用勉强跟上，按舒服的节奏就好。' : '让呼吸保持自然。<br>走神时，听听身旁的声音。'}</p>
      <button class="grove-mute"></button>
      <p class="grove-hint grove-audio-hint" role="status"></p>
      <div class="grove-row"><button data-stop>结束练习</button><button class="grove-primary">暂停</button></div>`
    const halo = body.querySelector<HTMLElement>('.grove-halo')!
    const timer = body.querySelector('strong')!
    const cue = body.querySelector('span')!
    const pause = body.querySelector<HTMLButtonElement>('.grove-primary')!
    const mute = body.querySelector<HTMLButtonElement>('.grove-mute')!
    function update() {
      const frame = meditationFrame(elapsed + performance.now() - started, minutes * 60000, interval)
      if (frame.done) { finish(); return }
      if (timer.textContent !== frame.time) timer.textContent = frame.time
      const text = guided ? frame.cue : '自由静坐'
      if (cue.textContent !== text) cue.textContent = text
      if (guided && !still) halo.style.transform = 'scale(' + (.72 + .28 * frame.expansion) + ')'
      if (frame.bell > lastBell) { lastBell = frame.bell; ring() }
    }
    function resume() {
      started = performance.now()
      pause.textContent = '暂停'
      tick = window.setInterval(update, 100)
      update()
      // Unlock audio on resume without inserting a bell between scheduled cues.
      if (tick !== undefined) ring(elapsed === 0)
    }
    pause.onclick = () => tick === undefined ? resume() : pausePractice()
    mute.textContent = muted ? '开启铃声' : '关闭铃声'
    mute.onclick = () => {
      muted = !muted
      mute.textContent = muted ? '开启铃声' : '关闭铃声'
      if (muted) audio.silence()
      else if (tick !== undefined) ring()
    }
    body.querySelector<HTMLButtonElement>('[data-stop]')!.onclick = setup
    resume()
    pause.focus({ preventScroll: true })
  }
  function pausePractice() {
    if (tick === undefined) { audio.silence(); return }
    elapsed += performance.now() - started
    stop()
    body.querySelector('.grove-breath span')!.textContent = '已暂停'
    body.querySelector('.grove-primary')!.textContent = '继续'
  }
  document.addEventListener('visibilitychange', () => { if (document.hidden) pausePractice() }, { signal })
  window.addEventListener('pagehide', pausePractice, { signal })
  setup()
}

import { localRecordKey } from '../../kernel/account-records'
import { mountChime } from './forest-chime'
import { dimensions, parseCompass, questions, scoreCompass, traits, type CompassRecord } from './forest-compass'
import './forest-activities.css'

type Activity = 'chime' | 'compass'
const storageKey = localRecordKey('nuo_forest_compass_v1')
const labels = ['很不符合', '不太符合', '介于两者之间', '比较符合', '非常符合']

function landscape(activity: Activity) {
  const prop = activity === 'chime' ? `
    <g stroke="#704329" stroke-linejoin="round" stroke-width="1.5">
      <path fill="none" d="M287 0v18l-31 18h62l-31-18M262 39v13m12-13v15m13-15v21m13-21v15m12-15v13"/>
      <rect x="252" y="34" width="70" height="7" rx="3" fill="#a56436"/>
      ${[27, 39, 47, 36, 25].map((h, i) => `<rect x="${258 + i * 12.5}" y="${49 + i % 2 * 4}" width="8" height="${h}" rx="3" fill="#efbe69"/>`).join('')}
      <path d="M287 96v9" /><path d="M287 104q-14 2-16 14 15 0 16-14" fill="#d6893b"/>
    </g>` : `
    <g transform="translate(288 65)">
      <circle cy="-43" r="8" fill="none" stroke="#ad7431" stroke-width="4"/>
      <circle r="42" fill="#efbf6f" stroke="#926232" stroke-width="2"/>
      <circle r="36" fill="#fff6d9" stroke="#af823f" stroke-width="1.5"/>
      <circle r="31" stroke="#986931" stroke-width="4" stroke-dasharray="1.1 5" fill="none"/>
      <path d="M-26 0h52M0-26v52" stroke="#cbab6a"/>
      <g transform="rotate(32)"><path d="M-8 0 0-29 8 0Z" fill="#c55932"/><path d="M-8 0 0 29 8 0Z" fill="#265346"/></g>
      <circle r="4" fill="#efbf6f" stroke="#875225"/>
    </g>`
  return `<svg class="grove-sky" aria-hidden="true" viewBox="0 0 400 136" preserveAspectRatio="xMidYMid slice">
    <defs>
      <linearGradient id="grove-light" x2="0" y2="1"><stop stop-color="#c1d9cb"/><stop offset="1" stop-color="#ffe9b9"/></linearGradient>
      <path id="grove-pine" d="M0 0l-9 23 5-2-10 19 7-3-12 22 17-4v10h4V55l17 4-12-22 7 3L4 21l5 2Z"/>
    </defs>
    <path fill="url(#grove-light)" d="M0 0h400v136H0z"/>
    <circle cx="198" cy="76" r="30" fill="#fff5ce"/>
    <path d="M0 83Q73 50 150 89T291 80T400 62V136H0Z" fill="#a4bea3"/>
    <path d="M0 88Q68 78 166 106T400 75V136H0Z" fill="#759c83"/>
    <path d="M0 91Q86 131 202 120T400 96V136H0Z" fill="#426f60"/>
    <g fill="#426f60"><use href="#grove-pine" x="38" y="47"/><use href="#grove-pine" x="349" y="60"/></g>
    <g fill="#244f42"><use href="#grove-pine" transform="translate(8 20) scale(1.8)"/><use href="#grove-pine" x="65" y="79"/><use href="#grove-pine" transform="translate(385 30) scale(1.7)"/></g>
    ${prop}
  </svg>`
}

function mountCompass(body: HTMLElement, close: () => void) {
  let record: CompassRecord | undefined
  let unavailable = false
  try { record = parseCompass(localStorage.getItem(storageKey) || 'null') } catch { unavailable = true }
  const status = document.createElement('p')
  status.className = 'grove-hint'
  status.setAttribute('role', 'status')
  function updateStatus() {
    status.textContent = unavailable ? '本机存储不可用，本次更改可能无法保存。' : '进度仅保存在本机，完成后只保留五项得分。'
  }
  function save(next?: CompassRecord) {
    record = next
    try {
      if (next) localStorage.setItem(storageKey, JSON.stringify(next))
      else localStorage.removeItem(storageKey)
      unavailable = false
    } catch { unavailable = true }
    updateStatus()
  }
  function render(html: string, showStorageInfo = true) {
    body.innerHTML = html
    if (showStorageInfo || unavailable) body.append(status)
    body.scrollTop = 0
    body.querySelector('h3')?.focus({ preventScroll: true })
  }
  function action(selector: string, run: () => void) {
    body.querySelector<HTMLButtonElement>(selector)!.onclick = run
  }
  function intro() {
    const draft = record && 'answers' in record ? record.answers : []
    const scores = record && 'scores' in record ? record.scores : undefined
    render(`
      <h3 tabindex="-1">平时的你，是什么样的？</h3>
      <p class="grove-intro">想想你在日常生活里的样子，选出每句话与你的符合程度。没有标准答案。</p>
      <p class="grove-meta">20 道题 · 约 3 分钟 · 五个维度</p>
      <button class="grove-primary">${scores ? '查看上次结果' : draft.length ? '继续作答（已答 ' + draft.length + ' 题）' : '开始测试'}</button>
      ${record ? '<button data-clear>清除本机记录</button>' : ''}
      <p class="grove-hint">根据 Mini-IPIP 改写，中文版未经独立验证。仅供自我探索，不用于心理诊断。</p>`)
    action('.grove-primary', () => scores ? results(scores) : ask(draft, Math.min(draft.length, questions.length - 1)))
    if (record) action('[data-clear]', () => {
      if (window.confirm('清除这台设备上当前账号的人格测试进度和结果？')) { save(); intro() }
    })
  }
  function ask(answers: number[], index: number) {
    const last = index === questions.length - 1
    render(`
      <div class="grove-progress">第 ${index + 1} / ${questions.length} 题
        <progress value="${index + 1}" max="${questions.length}" aria-label="答题进度"></progress>
      </div>
      <h3 tabindex="-1" id="grove-question">${questions[index][2]}</h3>
      <div class="grove-options" role="group" aria-labelledby="grove-question">
        ${labels.map((text, i) => `<button aria-pressed="${answers[index] === i + 1}">${text}</button>`).join('')}
      </div>
      <div class="grove-row"><button data-back>${index ? '上一题' : '返回介绍'}</button>
      ${!last && !answers[index] ? '<span class="grove-auto">选择后自动前进</span>' :
        `<button class="grove-primary" ${answers[index] ? '' : 'disabled'}>${last ? '查看结果' : '下一题'}</button>`}</div>`, false)
    const next = body.querySelector<HTMLButtonElement>('.grove-primary')
    const options = body.querySelectorAll<HTMLButtonElement>('.grove-options button')
    options.forEach((button, i) => {
      button.onclick = () => {
        answers[index] = i + 1
        save({ answers })
        if (!last) { ask(answers, index + 1); return }
        if (unavailable) body.append(status)
        options.forEach(item => item.setAttribute('aria-pressed', String(item === button)))
        if (next) { next.disabled = false; next.focus() }
      }
    })
    action('[data-back]', () => index ? ask(answers, index - 1) : intro())
    if (next) next.onclick = () => {
      if (!last) { ask(answers, index + 1); return }
      const scores = scoreCompass(answers)
      save({ scores })
      results(scores)
    }
  }
  function results(scores: number[]) {
    render(`
      <h3 tabindex="-1">你的五个方向</h3>
      <p class="grove-hint">每项 4 到 20 分，圆点的位置表示你的回答更接近哪一侧。分数没有好坏之分。</p>
      ${dimensions.map((key, i) => {
        const { name, poles, notes } = traits[key]
        const score = scores[i]
        return `<section class="grove-trait">
          <h4>${name}<span>${score} / 20</span></h4>
          <div class="grove-scale">${poles[0]}<i style="--position:${(score - 4) / 16 * 100}%"></i>${poles[1]}</div>
          <p>${notes[score < 11 ? 0 : score > 13 ? 2 : 1]}</p>
        </section>`
      }).join('')}
      <p class="grove-hint">Mini-IPIP 中文改写版 · 每项由四题加总，反向题按 6 减去所选分值计算。解读以量表中点为参考，仅供自我探索，不用于诊断。</p>
      <div class="grove-row"><button data-restart>重新测试</button><button class="grove-primary">回到森林</button></div>
      <button data-intro>返回介绍与记录管理</button>`)
    action('[data-restart]', () => {
      if (window.confirm('重新测试会替换本机上次结果，确定开始吗？')) { save(); ask([], 0) }
    })
    action('[data-intro]', intro)
    action('.grove-primary', close)
  }
  updateStatus()
  intro()
}

export function createForestActivities(onChange: () => void) {
  const dialog = document.createElement('dialog')
  dialog.className = 'forest-activity'
  dialog.setAttribute('aria-labelledby', 'grove-title')
  let session: AbortController | undefined
  function close() {
    if (!session) return
    session.abort()
    session = undefined
    dialog.close()
    dialog.remove()
    dialog.replaceChildren()
    onChange()
  }
  dialog.oncancel = event => { event.preventDefault(); close() }
  dialog.onclose = () => { if (!dialog.open) close() }
  function open(activity: Activity) {
    if (session) return
    session = new AbortController()
    dialog.innerHTML = `
      <header>${landscape(activity)}
        <h2 id="grove-title">${activity === 'chime' ? '风铃冥想' : '人格指南针'}</h2>
      </header>
      <button class="grove-close" aria-label="关闭">×</button>
      <div class="grove-body"></div>`
    dialog.querySelector<HTMLButtonElement>('.grove-close')!.onclick = close
    const body = dialog.querySelector<HTMLElement>('.grove-body')!
    document.body.append(dialog)
    dialog.showModal()
    dialog.scrollTop = 0
    if (activity === 'chime') mountChime(body, close, session.signal)
    else mountCompass(body, close)
    onChange()
  }
  return { open, close, get isOpen() { return dialog.open } }
}

import { localRecordKey } from '../../kernel/account-records'
import { calendarDays, moveCalendarMonth } from '../checkin/diaryCalendar.mjs'
import { partsFromDay, todayKey } from '../checkin/records.mjs'
import './schedule-calendar.css'

const statuses = {
  done: '已完成',
  partial: '基本完成',
  pending: '未完成',
} as const
type Status = keyof typeof statuses
type ScheduleEntry = { text: string; status: Status | ''; summary?: string }
const weekdays = ['周一', '周二', '周三', '周四', '周五', '周六', '周日']
const summaryLimit = 10
const storageKey = localRecordKey('nuo_schedule_calendar')
const emptyEntry: ScheduleEntry = { text: '', status: '' }

function firstPlanLine(text = ''): string {
  return typeof text === 'string' ? text.trim().split('\n', 1)[0].trim() : ''
}

function monthSummary(entry?: ScheduleEntry): string {
  const summary = typeof entry?.summary === 'string' ? entry.summary.trim() : ''
  if (summary) return summary
  const line = typeof entry?.text === 'string' ? firstPlanLine(entry.text) : ''
  return line.length > summaryLimit ? '有安排' : line
}

function readEntries(): Record<string, ScheduleEntry> {
  try {
    const entries: unknown = JSON.parse(localStorage.getItem(storageKey) || '{}')
    if (entries && typeof entries === 'object' && !Array.isArray(entries)) return entries as Record<string, ScheduleEntry>
  } catch { /* An unavailable or malformed store starts with an empty view. */ }
  return {}
}

export function createScheduleCalendar() {
  const dialog = document.createElement('dialog')
  dialog.className = 'schedule-calendar'
  dialog.setAttribute('aria-labelledby', 'schedule-calendar-title')
  dialog.innerHTML = `
    <header class="schedule-calendar-heading">
      <h2 id="schedule-calendar-title">行程手账</h2>
      <button type="button" class="schedule-close" aria-label="关闭日历">×</button>
    </header>
    <div class="schedule-calendar-spread">
      <section class="schedule-month" aria-labelledby="schedule-month-title">
        <div class="schedule-month-heading">
          <h3 id="schedule-month-title"><span></span><small></small></h3>
          <ul class="schedule-legend" aria-label="完成状态图例">
            <li data-status="done">已完成</li>
            <li data-status="partial">基本完成</li>
            <li data-status="pending">未完成</li>
          </ul>
        </div>
        <nav class="schedule-month-nav" aria-label="切换月份">
          <button type="button" data-month="-1" aria-label="上个月">‹</button>
          <button type="button" data-month="0">本月</button>
          <button type="button" data-month="1" aria-label="下个月">›</button>
        </nav>
        <div class="schedule-weekdays" aria-hidden="true"></div>
        <div class="schedule-days" aria-labelledby="schedule-month-title"></div>
      </section>
      <section class="schedule-day" aria-labelledby="schedule-day-title" hidden>
        <h3 id="schedule-day-title" tabindex="-1"></h3>
        <label for="schedule-plan">当天安排</label>
        <textarea id="schedule-plan" rows="6" maxlength="4000" placeholder="例如  19:00 小组汇报彩排"></textarea>
        <fieldset class="schedule-status"><legend>当天完成情况</legend></fieldset>
        <footer class="schedule-save">
          <button type="button" class="schedule-submit">保存安排</button>
          <p class="schedule-save-status" role="status"></p>
        </footer>
      </section>
    </div>`
  document.body.append(dialog)
  const close = dialog.querySelector<HTMLButtonElement>('.schedule-close')!
  const month = dialog.querySelector<HTMLElement>('.schedule-month')!
  const monthTitle = dialog.querySelector<HTMLElement>('#schedule-month-title span')!
  const monthYear = dialog.querySelector<HTMLElement>('#schedule-month-title small')!
  const week = dialog.querySelector<HTMLElement>('.schedule-weekdays')!
  const days = dialog.querySelector<HTMLElement>('.schedule-days')!
  const details = dialog.querySelector<HTMLElement>('.schedule-day')!
  const dayTitle = dialog.querySelector<HTMLElement>('#schedule-day-title')!
  const plan = dialog.querySelector<HTMLTextAreaElement>('#schedule-plan')!
  const statusField = dialog.querySelector<HTMLFieldSetElement>('.schedule-status')!
  const saved = dialog.querySelector<HTMLElement>('.schedule-save-status')!
  const singlePage = matchMedia('(max-width: 720px)')
  let shownMonth = todayKey()
  let selectedDay = ''
  let selectedStatus: Status | '' = ''
  let onClose: (() => void) | undefined

  for (const weekday of weekdays) {
    const label = document.createElement('span')
    label.textContent = weekday
    week.append(label)
  }
  const statusButtons = Object.entries(statuses).map(([value, title]) => {
    const button = document.createElement('button')
    button.type = 'button'
    button.textContent = title
    button.dataset.status = value
    button.setAttribute('aria-pressed', 'false')
    button.addEventListener('click', () => {
      selectStatus(selectedStatus === value ? '' : value as Status)
      saveEntry()
    })
    statusField.append(button)
    return button
  })

  function selectStatus(value: Status | '') {
    selectedStatus = value
    for (const button of statusButtons) {
      button.setAttribute('aria-pressed', String(button.dataset.status === value))
    }
  }

  function renderMonth() {
    const [year, number] = shownMonth.split('-').map(Number)
    monthTitle.textContent = `${number} 月手账`
    monthYear.textContent = `${year} 年`
    const entries = readEntries()
    const today = todayKey()
    const dates = calendarDays(year, number - 1)
    if (!dates.slice(-7).some(Boolean)) dates.splice(-7)
    const focusedDay = document.activeElement instanceof HTMLButtonElement && days.contains(document.activeElement)
      ? document.activeElement.dataset.day : undefined
    days.replaceChildren(...dates.map(day => {
      if (!day) {
        const blank = document.createElement('span')
        blank.className = 'schedule-empty-day'
        blank.setAttribute('aria-hidden', 'true')
        return blank
      }
      const item = entries[day]
      const number = document.createElement('span')
      number.className = 'schedule-date-number'
      number.textContent = String(Number(day.slice(-2)))
      if (item?.status && Object.hasOwn(statuses, item.status)) number.dataset.status = item.status
      const summary = document.createElement('span')
      summary.className = 'schedule-summary'
      summary.textContent = monthSummary(item)
      const button = document.createElement('button')
      button.type = 'button'
      button.className = 'schedule-date'
      button.dataset.day = day
      button.setAttribute('aria-label', [partsFromDay(day)?.date, item?.status && statuses[item.status], summary.textContent].filter(Boolean).join('，'))
      button.setAttribute('aria-pressed', String(day === selectedDay))
      if (day === today) button.setAttribute('aria-current', 'date')
      button.append(number, summary)
      return button
    }))
    if (focusedDay) days.querySelector<HTMLButtonElement>(`[data-day="${focusedDay}"]`)?.focus({ preventScroll: true })
  }

  function updateLayout() {
    details.hidden = !selectedDay
    month.hidden = !!selectedDay && singlePage.matches
    dialog.classList.toggle('schedule-has-day', !!selectedDay)
  }

  function saveEntry() {
    if (!selectedDay) return false
    const entries = readEntries()
    const text = plan.value
    const previous = entries[selectedDay]
    const summary = text.trim() && firstPlanLine(text) === firstPlanLine(previous?.text) ? previous?.summary : undefined
    if (text.trim() || selectedStatus) entries[selectedDay] = { text, status: selectedStatus, summary }
    else delete entries[selectedDay]
    try {
      localStorage.setItem(storageKey, JSON.stringify(entries))
      saved.textContent = ''
      renderMonth()
      return true
    } catch {
      saved.textContent = '暂时无法保存，请保留此页后重试。'
      return false
    }
  }

  days.addEventListener('click', event => {
    const target = (event.target as Element).closest<HTMLButtonElement>('[data-day]')
    if (!target?.dataset.day) return
    selectedDay = target.dataset.day
    const date = partsFromDay(selectedDay)!
    const entry = readEntries()[selectedDay] || emptyEntry
    dayTitle.textContent = `${date.date}  ${date.weekday}`
    const storedText = typeof entry.text === 'string' ? entry.text : ''
    plan.value = storedText.trim() ? storedText : typeof entry.summary === 'string' ? entry.summary : ''
    selectStatus(Object.hasOwn(statuses, entry.status) ? entry.status : '')
    saved.textContent = ''
    updateLayout()
    renderMonth()
    dayTitle.focus({ preventScroll: true })
  })
  dialog.querySelector('.schedule-month-nav')!.addEventListener('click', event => {
    const target = (event.target as Element).closest<HTMLButtonElement>('[data-month]')
    if (target) {
      const step = Number(target.dataset.month)
      shownMonth = step ? moveCalendarMonth(shownMonth, step) : todayKey()
      selectedDay = ''
      updateLayout()
      renderMonth()
    }
  })
  function backToMonth() {
    const day = selectedDay
    selectedDay = ''
    updateLayout()
    renderMonth()
    days.querySelector<HTMLButtonElement>(`[data-day="${day}"]`)?.focus({ preventScroll: true })
  }
  dialog.querySelector('.schedule-submit')!.addEventListener('click', () => {
    if (saveEntry()) backToMonth()
  })
  plan.addEventListener('input', saveEntry)
  singlePage.addEventListener('change', () => { if (dialog.open) updateLayout() })
  window.addEventListener('storage', event => { if (dialog.open && event.key === storageKey) renderMonth() })
  close.addEventListener('click', () => dialog.close())
  dialog.addEventListener('close', () => {
    const callback = onClose
    onClose = undefined
    callback?.()
  })

  return {
    get isOpen() { return dialog.open },
    open(callback: () => void) {
      if (dialog.open) return
      onClose = callback
      shownMonth = todayKey()
      selectedDay = ''
      updateLayout()
      renderMonth()
      dialog.showModal()
    },
    close() { if (dialog.open) dialog.close() },
  }
}

import {
  AUTO_WEATHER_KEY, WEATHER_CONSENT_KEY, currentWeatherIsFresh,
  fetchLocalForecast, nextWeatherSlot, parseAutoWeather, weatherFromCode
} from './diaryWeather.mjs'
import { normalizeWeatherSnapshot, type WeatherSnapshot } from './weatherSnapshot.mjs'
import { todayKey } from './records.mjs'
import { weatherIcon } from './weatherIcon'
import './homeWeather.css'

const MESSAGES: Record<string, string> = {
  permission: '浏览器未允许定位。你可以在网站权限里开启定位，再重新获取。',
  prompt: '点击重新获取天气，按提示允许浏览器读取位置。',
  unsupported: '当前页面无法读取位置。请通过 HTTPS 或本机地址打开。',
  location: '暂时没能取得位置，稍后可以再试。',
  timeout: '天气查询有些慢，稍后可以再试。',
  network: '暂时连不上天气服务，稍后可以再试。',
  'no-data': '暂时没有取得当前天气。'
}

function read(key: string) {
  try { return localStorage.getItem(key) } catch { return null }
}

function write(key: string, value: string) {
  try { localStorage.setItem(key, value) } catch { /* Keep the preference in this session. */ }
}

function element<K extends keyof HTMLElementTagNameMap>(tag: K, text = ''): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag)
  node.textContent = text
  return node
}

type DiarySelection = WeatherSnapshot | null | undefined
type WeatherControl = {
  root: HTMLElement
  button: HTMLButtonElement
  panel: HTMLElement
  day?: string
  entry?: DiarySelection
}

/** One permission and current weather request shared by both surfaces. */
export function createDiaryWeather() {
  const forecasts = parseAutoWeather(read(AUTO_WEATHER_KEY))
  let consent = read(WEATHER_CONSENT_KEY) === 'yes'
  let pending = false
  let verified = false
  let error = ''
  let sequence = 0
  let controller: AbortController | undefined
  let activeDay = todayKey()
  let visibleSurface: 'home' | 'diary' | undefined
  let updateTimer = 0
  let lastActivation = -Infinity
  let home: WeatherControl | undefined
  let diary: WeatherControl | undefined

  function resetRequest() {
    sequence += 1
    controller?.abort()
    controller = undefined
    pending = false
    verified = false
    error = ''
  }

  function stopAutomaticWeather() {
    consent = false
    resetRequest()
    window.clearTimeout(updateTimer)
  }

  function changePanel(view: WeatherControl, open: boolean) {
    view.panel.hidden = !open
    view.button.setAttribute('aria-expanded', String(open))
    if (open) render(view)
  }

  function render(view: WeatherControl) {
    const { button, panel, day, entry } = view
    const isSavedEntry = entry !== undefined
    const isLive = !isSavedEntry && (!day || day === activeDay)
    const cached = forecasts[day || activeDay]
    const forecast = isSavedEntry ? entry : isLive ? (consent && cached?.kind === 'current' ? cached : undefined) : cached
    const weather = forecast && weatherFromCode(forecast.code)
    const stale = isLive && !!forecast && (!verified || !currentWeatherIsFresh(forecast))
    const label = weather ? (stale ? '上次' : '') + weather.label :
      !isLive ? '未记录' : pending ? '获取中…' : consent ? '待更新' : '当地天气'
    const prefix = isSavedEntry ? '当时天气' : isLive ? '当地天气' : '当日天气记录'
    const temperature = forecast?.temperature

    const icon = element('span')
    icon.className = 'diary-weather-icon'
    icon.setAttribute('aria-hidden', 'true')
    icon.innerHTML = weatherIcon(forecast?.code, forecast?.isDay)
    const text = element('span', label)
    text.className = 'diary-weather-label'
    button.replaceChildren(icon, text)
    if (weather && typeof temperature === 'number') {
      const degrees = element('span', Math.round(temperature) + '°')
      degrees.className = 'diary-weather-temperature'
      button.append(degrees)
    }
    button.dataset.stale = String(stale)
    const description = weather && typeof temperature === 'number' ? label + '，' + temperature + '摄氏度' : label
    button.setAttribute('aria-label', label === prefix ? label : prefix + '：' + description)
    button.setAttribute('aria-busy', String(isLive && pending))
    if (panel.hidden) return

    panel.replaceChildren()
    if (weather && forecast) {
      const stamp = forecast.observedAt?.replace('T', ' ') || forecast.retrievedAt.slice(0, 10)
      panel.append(element('p', (isLive ? (stale ? '上次获取 · ' : '当前天气 · ') : prefix + ' · ') + stamp))
      panel.append(element('p', weather.label + (typeof temperature === 'number' ? ' · ' + temperature + '℃' : '')))
    } else if (!isLive) {
      panel.append(element('p', isSavedEntry ? '这篇日记没有保存天气。' : '这一天没有天气记录。'))
    }
    if (isLive && pending) panel.append(element('p', '正在读取位置和当地天气…'))
    if (isLive && error) {
      const status = element('p', MESSAGES[error] || MESSAGES.network)
      status.setAttribute('role', 'status')
      panel.append(status)
    }
    if (isLive && !consent) {
      panel.append(element('p', '开启后，首页和手账日记会显示当地天气。只向 Open-Meteo 发送约 1 公里精度的坐标，日记只保存天气读数。'))
    }
    if (isLive && !pending) {
      const start = element('button', consent ? '重新获取天气' : '启用定位天气')
      start.type = 'button'
      start.addEventListener('click', () => {
        consent = true
        write(WEATHER_CONSENT_KEY, 'yes')
        void request(true)
      })
      panel.append(start)
      if (consent) {
        const stop = element('button', '停用自动天气')
        stop.type = 'button'
        stop.addEventListener('click', () => {
          stopAutomaticWeather()
          write(WEATHER_CONSENT_KEY, 'no')
          changePanel(view, false)
          view.button.focus()
          refresh()
        })
        panel.append(stop)
      }
    }
    if (isLive || weather) {
      const source = element('a', '天气数据：Open-Meteo')
      source.href = 'https://open-meteo.com/'
      source.target = '_blank'
      source.rel = 'noopener noreferrer'
      panel.append(source)
    }
  }

  function refresh() {
    if (home) render(home)
    if (diary?.root.isConnected) render(diary)
  }

  async function request(fromButton = false) {
    if (!consent || pending) return
    const day = todayKey()
    const ticket = ++sequence
    const requestController = new AbortController()
    controller = requestController
    activeDay = day
    pending = true
    verified = false
    error = ''
    refresh()
    try {
      if (!fromButton && navigator.permissions?.query) {
        const permission = await navigator.permissions.query({ name: 'geolocation' }).catch(() => undefined)
        if (ticket !== sequence || !consent) return
        if (permission && permission.state !== 'granted') {
          error = permission.state === 'denied' ? 'permission' : 'prompt'
          return
        }
      }
      const forecast = await fetchLocalForecast({
        day, geolocation: navigator.geolocation, secureContext: window.isSecureContext, signal: requestController.signal
      })
      if (ticket !== sequence || !consent || todayKey() !== day) return
      forecasts[day] = forecast
      verified = true
      write(AUTO_WEATHER_KEY, JSON.stringify(forecasts))
    } catch (failure) {
      if (ticket === sequence) error = (failure as {code?: string}).code || 'network'
    } finally {
      if (ticket === sequence) {
        pending = false
        controller = undefined
        refresh()
        syncWeather()
      }
    }
  }

  function syncWeather(force = false) {
    window.clearTimeout(updateTimer)
    const day = todayKey()
    const dayChanged = day !== activeDay
    if (dayChanged) {
      activeDay = day
      resetRequest()
      refresh()
    }
    const diaryVisible = diary?.day === day && diary.root.isConnected && diary.root.closest('.history-modal-visible')
    const nextSurface = document.hidden ? undefined : diaryVisible ? 'diary' : home?.root.getClientRects().length ? 'home' : undefined
    const opened = nextSurface !== visibleSurface
    visibleSurface = nextSurface
    if (!consent || !visibleSurface) return
    if (opened || dayChanged || force) void request()
    // Check just after the provider's next data time while a live surface is open.
    const now = Date.now()
    updateTimer = window.setTimeout(() => syncWeather(true), nextWeatherSlot(now) - now + 1000)
  }

  function resumeWeather() {
    const now = Date.now()
    // Visibility and focus usually arrive together when returning to the app.
    const resumed = !document.hidden && now - lastActivation > 300
    if (resumed) lastActivation = now
    syncWeather(resumed)
  }

  function createControl(variant: 'home' | 'diary', day?: string, entry?: DiarySelection) {
    const root = element('div')
    root.className = variant === 'home' ? 'home-weather-control' : 'diary-weather-control'
    const button = element('button')
    button.type = 'button'
    button.className = variant === 'home' ? 'home-weather' : 'diary-weather'
    const panel = element('div')
    panel.className = variant === 'home' ? 'home-weather-panel' : 'diary-weather-panel'
    panel.hidden = true
    panel.id = variant + '-weather-details'
    button.setAttribute('aria-expanded', 'false')
    button.setAttribute('aria-controls', panel.id)
    root.append(button, panel)
    const view = { root, button, panel, day, entry }
    button.addEventListener('click', () => changePanel(view, panel.hidden))
    root.addEventListener('keydown', event => {
      if (event.key !== 'Escape' || panel.hidden) return
      event.stopPropagation()
      changePanel(view, false)
      button.focus()
    })
    render(view)
    return view
  }

  const theme = document.getElementById('themeButton')
  if (theme) {
    home = createControl('home')
    theme.before(home.root)
    const homePage = theme.closest('.app')
    if (homePage) {
      new MutationObserver(() => {
        if (home && !home.root.getClientRects().length) changePanel(home, false)
        syncWeather()
      }).observe(homePage, { attributes: true, attributeFilter: ['style'] })
    }
    queueMicrotask(() => syncWeather())
  }
  const journal = document.querySelector('.history-modal')
  if (journal) new MutationObserver(() => syncWeather()).observe(journal, {
    attributes: true, attributeFilter: ['class', 'data-book-view']
  })
  document.addEventListener('click', event => {
    const path = event.composedPath()
    for (const view of [home, diary]) {
      if (view && !view.panel.hidden && !path.includes(view.root)) changePanel(view, false)
    }
  })
  document.addEventListener('visibilitychange', resumeWeather)
  window.addEventListener('focus', resumeWeather)
  window.addEventListener('pageshow', event => { if (event.persisted) resumeWeather() })
  window.addEventListener('pagehide', () => window.clearTimeout(updateTimer))
  window.addEventListener('online', () => syncWeather(true))
  window.addEventListener('storage', event => {
    if (event.key !== WEATHER_CONSENT_KEY) return
    if (event.newValue === 'yes') {
      consent = true
      syncWeather(true)
    } else stopAutomaticWeather()
    refresh()
  })
  return {
    mount(day: string, entry?: DiarySelection) {
      const view = createControl('diary', day, entry)
      diary = view
      queueMicrotask(() => syncWeather())
      return {
        root: view.root,
        selectEntry(next: DiarySelection) {
          if (view.entry === next) return
          view.entry = next
          render(view)
        }
      }
    },
    snapshot(day: string) {
      const forecast = forecasts[day]
      if (!consent || !verified || day !== todayKey() || !currentWeatherIsFresh(forecast)) return undefined
      return normalizeWeatherSnapshot(forecast, day)
    }
  }
}

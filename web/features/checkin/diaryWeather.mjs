import { partsFromDay } from './records.mjs'
import { normalizeWeatherSnapshot, weatherFromCode } from './weatherSnapshot.mjs'
export { weatherFromCode } from './weatherSnapshot.mjs'

export const DIARY_WEATHER_KEY = 'nuo_diary_weather_v1'
export const DIARY_WEATHERS = ['', '晴', '多云', '阴', '雨', '雪', '雾']
export function parseDiaryWeather(raw) {
  const result = Object.create(null)
  try {
    const value = JSON.parse(raw || '{}')
    if (!value || Array.isArray(value) || typeof value !== 'object') return result
    for (const [day, weather] of Object.entries(value)) {
      if (partsFromDay(day) && typeof weather === 'string' && DIARY_WEATHERS.includes(weather) && weather) result[day] = weather
    }
  } catch { /* A damaged optional weather record must not hide a user's diary. */ }
  return result
}

// Keep the legacy manual key intact, but never label manual values as forecasts.
export const AUTO_WEATHER_KEY = 'nuo_diary_weather_auto_v1'
export const WEATHER_CONSENT_KEY = 'nuo_diary_weather_consent_v1'
const WEATHER_SOURCE_INTERVAL_MS = 15 * 60 * 1000

export function parseAutoWeather(raw) {
  const result = Object.create(null)
  try {
    const data = JSON.parse(raw || '{}')
    if (!data || typeof data !== 'object' || Array.isArray(data)) return result
    for (const [day, value] of Object.entries(data)) {
      if (!partsFromDay(day) || !value || value.day !== day || value.source !== 'open-meteo' || !weatherFromCode(value.code) || !Number.isFinite(Date.parse(value.retrievedAt))) continue
      // Whitelist fields: no coordinates, user text, or provider payload in storage.
      const row = value.kind === 'current'
        ? normalizeWeatherSnapshot(value, day)
        : { day, code: value.code, retrievedAt: value.retrievedAt, source: 'open-meteo' }
      if (row) result[day] = row
    }
  } catch { /* Optional metadata must never prevent reading a diary. */ }
  return result
}

export function nextWeatherSlot(now = Date.now()) {
  return (Math.floor(now / WEATHER_SOURCE_INTERVAL_MS) + 1) * WEATHER_SOURCE_INTERVAL_MS
}

export function currentWeatherIsFresh(value, now = Date.now()) {
  const retrievedAt = Date.parse(value?.retrievedAt)
  return value?.kind === 'current' && retrievedAt <= now && now < nextWeatherSlot(retrievedAt)
}

export class DiaryWeatherError extends Error {
  constructor(code) { super(code); this.code = code }
}

export async function fetchLocalForecast({ day, geolocation, fetcher = globalThis.fetch, secureContext = true, timeoutMs = 10000, now = () => new Date(), signal }) {
  if (!partsFromDay(day)) throw new DiaryWeatherError('no-data')
  if (!secureContext || !geolocation?.getCurrentPosition) throw new DiaryWeatherError('unsupported')
  if (signal?.aborted) throw new DiaryWeatherError('cancelled')
  const position = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => settle(reject, new DiaryWeatherError('timeout')), timeoutMs)
    const cancel = () => settle(reject, new DiaryWeatherError('cancelled'))
    function settle(callback, value) {
      clearTimeout(timer)
      signal?.removeEventListener('abort', cancel)
      callback(value)
    }
    signal?.addEventListener('abort', cancel, { once: true })
    try {
      geolocation.getCurrentPosition(
        value => settle(resolve, value),
        error => settle(reject, new DiaryWeatherError(error.code === 1 ? 'permission' : error.code === 3 ? 'timeout' : 'location')),
        { enableHighAccuracy: false, timeout: timeoutMs, maximumAge: 0 }
      )
    } catch { settle(reject, new DiaryWeatherError('location')) }
  })
  if (signal?.aborted) throw new DiaryWeatherError('cancelled')
  const { latitude, longitude } = position.coords || {}
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || Math.abs(latitude) > 90 || Math.abs(longitude) > 180) throw new DiaryWeatherError('location')
  const url = new URL('https://api.open-meteo.com/v1/forecast')
  // Roughly 1 km precision; the original GPS coordinates never leave this function.
  url.search = new URLSearchParams({ latitude: latitude.toFixed(2), longitude: longitude.toFixed(2), current: 'weather_code,temperature_2m,is_day', temperature_unit: 'celsius', timezone: 'auto', forecast_days: '1' }).toString()
  const abort = new AbortController()
  const cancel = () => abort.abort()
  signal?.addEventListener('abort', cancel, { once: true })
  let timer
  try {
    const data = await Promise.race([
      (async () => {
        const response = await fetcher(url.href, { signal: abort.signal, cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer' })
        if (!response.ok) throw new DiaryWeatherError('network')
        return response.json()
      })(),
      new Promise((_, reject) => { timer = setTimeout(() => { abort.abort(); reject(new DiaryWeatherError('timeout')) }, timeoutMs) })
    ])
    const current = data?.current
    const result = normalizeWeatherSnapshot({
      day, code: current?.weather_code, observedAt: current?.time, temperature: current?.temperature_2m, isDay: current?.is_day,
      kind: 'current', retrievedAt: now().toISOString(), source: 'open-meteo'
    }, day)
    if (!result) throw new DiaryWeatherError('no-data')
    return result
  } catch (error) {
    if (signal?.aborted) throw new DiaryWeatherError('cancelled')
    if (error instanceof DiaryWeatherError) throw error
    throw new DiaryWeatherError('network')
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', cancel)
  }
}

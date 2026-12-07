import type { WeatherSnapshot } from './weatherSnapshot.mjs'

export const DIARY_WEATHER_KEY: string
export const DIARY_WEATHERS: string[]
export function parseDiaryWeather(raw: string | null): Record<string, string>
export const AUTO_WEATHER_KEY: string
export const WEATHER_CONSENT_KEY: string
export type DiaryForecast = Pick<WeatherSnapshot, 'day' | 'code' | 'retrievedAt' | 'source'> & Partial<WeatherSnapshot>
export function nextWeatherSlot(now?: number): number
export function currentWeatherIsFresh(value: DiaryForecast | undefined, now?: number): boolean
export function weatherFromCode(code: number): { label: string; icon: string } | null
export function parseAutoWeather(raw: string | null): Record<string, DiaryForecast>
export class DiaryWeatherError extends Error { code: string; constructor(code: string) }
export function fetchLocalForecast(options: { day: string; geolocation?: Pick<Geolocation, 'getCurrentPosition'>; fetcher?: typeof fetch; secureContext?: boolean; timeoutMs?: number; now?: () => Date; signal?: AbortSignal }): Promise<WeatherSnapshot>

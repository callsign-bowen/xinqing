export interface WeatherSnapshot {
  day: string
  code: number
  retrievedAt: string
  source: 'open-meteo'
  kind: 'current'
  observedAt: string
  temperature: number
  isDay: 0 | 1
}
export function weatherFromCode(code: number): { label: string; icon: string } | null
export function normalizeWeatherSnapshot(value: unknown, day: string): WeatherSnapshot | undefined

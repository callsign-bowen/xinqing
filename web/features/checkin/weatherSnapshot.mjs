export function weatherFromCode(code) {
  if (!Number.isInteger(code)) return null
  if (code === 0 || code === 1) return { label: '晴', icon: '☀' }
  if (code === 2) return { label: '多云', icon: '☁' }
  if (code === 3) return { label: '阴', icon: '☁' }
  if ([45, 48].includes(code)) return { label: '雾', icon: '≋' }
  if ([51, 53, 55, 56, 57].includes(code)) return { label: '毛毛雨', icon: '☂' }
  if ([61, 63, 65, 66, 67, 80, 81, 82].includes(code)) return { label: '雨', icon: '☂' }
  if ([71, 73, 75, 77, 85, 86].includes(code)) return { label: '雪', icon: '❄' }
  if ([95, 96, 97, 99].includes(code)) return { label: '雷雨', icon: 'ϟ' }
  return null
}

/** Copy only weather readings and their times into a durable diary entry. */
export function normalizeWeatherSnapshot(value, day) {
  if (!value || value.day !== day || value.kind !== 'current' || value.source !== 'open-meteo' ||
    !weatherFromCode(value.code) || typeof value.retrievedAt !== 'string' || !Number.isFinite(Date.parse(value.retrievedAt))) return undefined
  const { code, retrievedAt, observedAt, temperature, isDay } = value
  if (typeof observedAt !== 'string' || observedAt.slice(0, 10) !== day ||
    !/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/.test(observedAt) ||
    !Number.isFinite(temperature) || temperature < -100 || temperature > 80 || (isDay !== 0 && isDay !== 1)) return undefined
  return { day, code, retrievedAt, source: 'open-meteo', kind: 'current', observedAt, temperature, isDay }
}

import { describe, expect, it } from 'vitest'
import { readCachedOverviewWeather, WEATHER_CACHE_MAX_AGE_MS, writeCachedOverviewWeather } from './overviewWeather.js'

function memoryStorage() {
  const values = new Map()
  return {
    getItem: (key) => (values.has(key) ? values.get(key) : null),
    setItem: (key, value) => values.set(key, String(value)),
    values,
  }
}

const live = {
  city: 'Din plats',
  hasLiveWeather: true,
  hourly: [{ hour: 1 }],
  latitude: 59.33,
  longitude: 18.06,
  precipitationRiskPercent: 14,
  sunriseLabel: '08:40',
  sunsetLabel: '15:37',
  temperatureC: 6,
  windSpeedMs: 2,
}

describe('sparat väder på Hem', () => {
  it('visar senaste vädret direkt vid nästa start, utan koordinater', () => {
    const storage = memoryStorage()
    writeCachedOverviewWeather(live, { now: 1000, storage })
    const saved = [...storage.values.values()][0]
    expect(saved).not.toContain('59.33')
    expect(saved).not.toContain('latitude')
    const cached = readCachedOverviewWeather({ now: 1000 + 60_000, storage })
    expect(cached).toMatchObject({ hasLiveWeather: true, sunriseLabel: '08:40', temperatureC: 6, windSpeedMs: 2 })
    expect(cached.latitude).toBeUndefined()
    expect(cached.hourly).toEqual([])
  })

  it('använder inte väder som är äldre än 30 minuter', () => {
    const storage = memoryStorage()
    writeCachedOverviewWeather(live, { now: 0, storage })
    expect(readCachedOverviewWeather({ now: WEATHER_CACHE_MAX_AGE_MS + 1, storage })).toBeNull()
  })

  it('sparar inget när det inte finns något riktigt väder', () => {
    const storage = memoryStorage()
    writeCachedOverviewWeather({ hasLiveWeather: false, temperatureC: null }, { now: 0, storage })
    expect(storage.values.size).toBe(0)
    expect(readCachedOverviewWeather({ now: 0, storage })).toBeNull()
  })

  it('tål trasig eller blockerad lagring', () => {
    const broken = { getItem: () => '{not json', setItem: () => { throw new Error('blocked') } }
    expect(readCachedOverviewWeather({ now: 0, storage: broken })).toBeNull()
    expect(() => writeCachedOverviewWeather(live, { now: 0, storage: broken })).not.toThrow()
  })
})

const fallbackCity = 'Vald stad'

// Weather panel date in English, as in the approved Discover design ("Sun 20 Dec").
function formatDateParts(date) {
  const weekday = new Intl.DateTimeFormat('en-GB', { weekday: 'long' }).format(date)
  const dateLabel = new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'short',
  }).format(date)

  return {
    dateLabel,
    weekday,
  }
}

function formatTime(date) {
  return new Intl.DateTimeFormat('sv-SE', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).format(date)
}

function createPlaceholderSunTimes() {
  return {
    sunrise: null,
    sunriseLabel: '--:--',
    sunset: null,
    sunsetLabel: '--:--',
  }
}

export function createFallbackWeatherContext() {
  return {
    city: fallbackCity,
    condition: 'Väder ej kopplat',
    hasLiveWeather: false,
    hourly: [],
    icon: '☁',
    feelsLikeC: null,
    precipitationRiskPercent: null,
    sourceLabel: 'Fallback',
    ...createPlaceholderSunTimes(),
    temperatureC: null,
    updatedAt: null,
    windSpeedMs: null,
  }
}

export function createOverviewLiveContext(now = new Date(), weather = createFallbackWeatherContext()) {
  return {
    ...formatDateParts(now),
    timeLabel: formatTime(now),
    updatedAt: now.toISOString(),
    weather,
  }
}

export function formatWeatherValue(value, suffix) {
  if (value === null || value === undefined || value === '') return `--${suffix}`

  return Number.isFinite(Number(value)) ? `${Math.round(Number(value))}${suffix}` : `--${suffix}`
}

export function getWeatherPermissionState() {
  if (typeof navigator === 'undefined' || !navigator.permissions?.query) {
    return Promise.resolve('unsupported')
  }

  return navigator.permissions
    .query({ name: 'geolocation' })
    .then((result) => result.state)
    .catch(() => 'unsupported')
}

import { lazy, memo, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import SubscriptionGate from '../billing/SubscriptionGate.jsx'
import { useTranslation } from 'react-i18next'
import AchievementPreviewCard from './AchievementPreviewCard.jsx'
import DiscoverCard from './DiscoverCard.jsx'
import GlobalSearch from './GlobalSearch.jsx'
import DailyCoachCard from './DailyCoachCard.jsx'
import DailyMealPlannerCard from './DailyMealPlannerCard.jsx'
import HealthPredictionCard from './HealthPredictionCard.jsx'
import SmartNotificationsCard from './SmartNotificationsCard.jsx'
import WeeklyProgressSection from './WeeklyProgressSection.jsx'
import BodyScanRings from './BodyScanRings.jsx'
import OverviewBodyScanStage from './OverviewBodyScanStage.jsx'
import OverviewCoachStage from './OverviewCoachStage.jsx'
import WeatherDayDetail from './WeatherDayDetail.jsx'
import {
  createFallbackWeatherContext,
  createOverviewLiveContext,
  formatWeatherValue,
  getWeatherPermissionState,
} from '../../services/overviewLiveContext.js'
import { loadOverviewWeather } from '../../services/overviewWeather.js'
import {
  clearHomeFoodCameraIntent,
  markHomeFoodCameraOpened,
  setPendingHomeFoodScanFile,
} from '../../services/nutritionScanHomeCapture.js'
import { preloadFoodScanner } from '../../services/foodScannerPreload.js'
import { preloadMealCalendar, warmupMealCalendarWhenIdle } from '../../services/featureEntry/mealCalendarEntry.js'
import { preloadWardrobe } from '../../services/featureEntry/wardrobeEntry.js'
import { createProfilePhotoFromFile, readProfilePhoto, writeProfilePhoto } from '../../services/profilePhotoStorage.js'
import { getFeatureFlags, isFeatureEnabled } from '../../features/featureRegistry.js'
import HomeSocialPreview from '../../features/social/components/HomeSocialPreview.jsx'
import SocialStage from '../../features/social/components/SocialStage.jsx'
import { createSocialApi } from '../../features/social/services/socialApi.js'
import {
  formatHomeWeightLabel,
  resolveHomeWeightKg,
} from '../../services/homeTodayStats.js'
import { normalizeReminderState } from '../../services/reminders/reminderModel.js'
import { buildReminderStatus, getNextReminderAt } from '../../services/reminders/reminderScheduler.js'
import SmartCameraStage from '../../features/smart-camera/components/SmartCameraStage.jsx'
import BodyAvatarTalkBar from './BodyAvatarTalkBar.jsx'
import { formatNumber as formatLocaleNumber } from '../../i18n/format.js'
import { prefersReducedAccessibilityMotion } from '../../services/accessibilityDocumentScope.js'
import { getEffectiveAccessibilityPreferences, useAccessibilityPreferences } from '../../services/accessibilityPreferences.js'


const HomeBodyScanStage = lazy(() => import('./HomeBodyScanStage.jsx'))

function isFiniteNumber(value) {
  return value !== null && value !== undefined && value !== '' && Number.isFinite(Number(value))
}

function formatNumber(value, options = {}) {
  const number = Number(value)

  if (!Number.isFinite(number)) return 'Inga data'

  return formatLocaleNumber(number, options)
}

function getInitials(profile, email = '') {
  const name = profile?.name?.trim()
  const source = name || email

  if (!source) return 'VK'

  return source
    .split(/\s+|@/u)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toLocaleUpperCase('sv-SE'))
    .join('') || 'VK'
}

function getProgressPercent(value, goal) {
  const current = Number(value)
  const target = Number(goal)

  if (!Number.isFinite(current) || !Number.isFinite(target) || target <= 0) return null

  return Math.max(0, Math.min(100, Math.round((current / target) * 100)))
}

function usePrefersReducedMotion() {
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(false)

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return undefined

    const mediaQuery = window.matchMedia('(prefers-reduced-motion: reduce)')
    const updatePreference = () => setPrefersReducedMotion(mediaQuery.matches)

    updatePreference()
    mediaQuery.addEventListener?.('change', updatePreference)

    return () => mediaQuery.removeEventListener?.('change', updatePreference)
  }, [])

  return prefersReducedMotion
}

function buildSmartFeedItems(liveContext, t) {
  const weather = liveContext.weather
  return [
    {
      id: 'live-clock',
      category: t('feed.clock.category'),
      title: `${liveContext.weekday}, ${liveContext.dateLabel}`,
      body: t('feed.clock.body', { time: liveContext.timeLabel }),
      sourceLabel: t('feed.clock.source'),
      kind: 'time',
      personalization: ['timeOfDay', 'ageGroup', 'interests'],
    },
    {
      id: 'weather-fallback',
      category: t('feed.weather.category'),
      title: weather.hasLiveWeather
        ? t('feed.weather.titleLive', { condition: weather.condition, city: weather.city })
        : t('feed.weather.titleWaiting'),
      body: weather.hasLiveWeather
        ? t('feed.weather.bodyLive', {
            temperature: formatWeatherValue(weather.temperatureC, '°C'),
            wind: formatWeatherValue(weather.windSpeedMs, ' m/s'),
            rain: formatWeatherValue(weather.precipitationRiskPercent, ' %'),
          })
        : t('feed.weather.bodyWaiting'),
      sourceLabel: weather.sourceLabel,
      kind: 'weather',
      personalization: ['location', 'activityLevel', 'preferences'],
    },
    {
      id: 'style-coach-ready',
      category: t('feed.style.category'),
      title: t('feed.style.title'),
      body: t('feed.style.body'),
      sourceLabel: t('feed.style.source'),
      kind: 'style',
      personalization: ['weather', 'season', 'ownedClothes', 'preferences'],
    },
    {
      id: 'useful-idea',
      category: t('feed.knowledge.category'),
      title: t('feed.knowledge.title'),
      body: t('feed.knowledge.body'),
      sourceLabel: t('feed.knowledge.source'),
      kind: 'knowledge',
      personalization: ['goals', 'ageGroup', 'timeOfDay'],
    },
    {
      id: 'activity-ready',
      category: t('feed.activity.category'),
      title: t('feed.activity.title'),
      body: t('feed.activity.body'),
      sourceLabel: t('feed.activity.source'),
      kind: 'activity',
      personalization: ['interests', 'weather', 'timeOfDay', 'activityLevel'],
    },
    {
      id: 'quote-ready',
      category: t('feed.quote.category'),
      title: t('feed.quote.title'),
      body: t('feed.quote.body'),
      sourceLabel: t('feed.quote.source'),
      kind: 'quote',
      personalization: ['interests', 'language', 'ageGroup'],
    },
  ]
}

function SmartFeedCard({ liveContext }) {
  const { t } = useTranslation('home')
  const [activeIndex, setActiveIndex] = useState(0)
  const [favoriteIds, setFavoriteIds] = useState(() => new Set())
  const [isPaused, setIsPaused] = useState(false)
  // A11Y-8J: automatic rotation stops when motion is reduced by EITHER the
  // operating system or Viktkollen's own reduce-motion setting (the same
  // effective accessibility state that 8B applies to the document). Both are
  // reactive, so changing the setting during the session starts or stops
  // the single rotation timer.
  const prefersReducedMotionOs = usePrefersReducedMotion()
  const reduceMotionSetting = getEffectiveAccessibilityPreferences(useAccessibilityPreferences()).reduceMotion
  const prefersReducedMotion = prefersReducedMotionOs || reduceMotionSetting
  // A11Y-8J: the card changes on its own (rotation, and the local time in
  // the "today" item), so it is not a live region. Only a change the user
  // asks for (previous/next) is announced, once, through this single status.
  const [announcement, setAnnouncement] = useState('')
  const items = useMemo(() => buildSmartFeedItems(liveContext, t), [liveContext, t])
  const activeItem = items[activeIndex % items.length]
  const isFavorite = favoriteIds.has(activeItem.id)
  const autoRotate = !isPaused && !prefersReducedMotion

  useEffect(() => {
    if (!autoRotate) return undefined

    const rotation = window.setInterval(() => {
      setActiveIndex((current) => (current + 1) % items.length)
    }, 10_000)

    return () => window.clearInterval(rotation)
  }, [autoRotate, items.length])

  const showItem = (index) => {
    const item = items[index]
    setActiveIndex(index)
    setAnnouncement(`${item.category}. ${item.title}. ${item.body}`)
  }
  const showPrevious = () => showItem((activeIndex % items.length - 1 + items.length) % items.length)
  const showNext = () => showItem((activeIndex % items.length + 1) % items.length)
  const toggleFavorite = () => {
    setFavoriteIds((current) => {
      const next = new Set(current)
      if (next.has(activeItem.id)) {
        next.delete(activeItem.id)
      } else {
        next.add(activeItem.id)
      }

      return next
    })
  }

  return (
    <section className="smart-feed-card" id="viktkollen-live" aria-label={t('labels.viktkollenLive')}>
      <div className="smart-feed-intro">
        <div className="smart-feed-title">
          <span className="smart-feed-live-dot" aria-hidden="true" />
          <div>
            <p className="eyebrow">{t('labels.viktkollenLive')}</p>
            <h2>{activeItem.title}</h2>
          </div>
        </div>
        <small>{activeItem.sourceLabel}</small>
      </div>
      <div className="smart-feed-reference-controls" role="group" aria-label={t('live.controls')}>
        <button type="button" onClick={showPrevious} aria-label={t('live.previous')}>&lt;</button>
        <button
          className="is-playback"
          type="button"
          aria-pressed={isPaused}
          onClick={() => setIsPaused((current) => !current)}
          aria-label={isPaused || prefersReducedMotion ? t('live.play') : t('live.pause')}
        >
          {/* A11Y-8G: the play/pause glyph is an icon (CSS content), so the
              visible text never contradicts the accessible name. */}
          <span aria-hidden="true" className="smart-feed-playback-glyph" data-glyph={isPaused || prefersReducedMotion ? '>' : 'II'} />
        </button>
        <button type="button" onClick={showNext} aria-label={t('live.next')}>&gt;</button>
      </div>
      <svg className="smart-feed-wave" viewBox="0 0 360 74" role="img" aria-label={t('feed.diagramAria', { category: activeItem.category })}>
        <defs>
          <linearGradient id="smart-feed-wave-gradient" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#14ff73" />
            <stop offset="21%" stopColor="#22f6ff" />
            <stop offset="42%" stopColor="#178dff" />
            <stop offset="58%" stopColor="#814bff" />
            <stop offset="73%" stopColor="#ff3bb7" />
            <stop offset="86%" stopColor="#ff7a42" />
            <stop offset="100%" stopColor="#ffe242" />
          </linearGradient>
          <linearGradient id="smart-feed-wave-fill" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#14ff73" stopOpacity="0.18" />
            <stop offset="48%" stopColor="#178dff" stopOpacity="0.2" />
            <stop offset="76%" stopColor="#ff3bb7" stopOpacity="0.18" />
            <stop offset="100%" stopColor="#ffe242" stopOpacity="0.16" />
          </linearGradient>
        </defs>
        <path className="smart-feed-wave-grid" d="M0 50H360M0 32H360" />
        <path className="smart-feed-wave-fill" d="M0 52 C18 53 27 46 43 47 C62 48 78 21 100 20 C126 20 139 48 164 47 C188 46 198 17 222 15 C248 13 258 50 286 49 C311 48 316 27 339 29 C350 30 355 37 360 36 L360 74 L0 74 Z" />
        <path className="smart-feed-wave-line" d="M0 52 C18 53 27 46 43 47 C62 48 78 21 100 20 C126 20 139 48 164 47 C188 46 198 17 222 15 C248 13 258 50 286 49 C311 48 316 27 339 29 C350 30 355 37 360 36" />
        <g className="smart-feed-wave-dots">
          <circle cx="16" cy="51" r="2.4" />
          <circle cx="80" cy="24" r="2.4" />
          <circle cx="150" cy="47" r="2.4" />
          <circle cx="224" cy="15" r="2.4" />
          <circle cx="294" cy="47" r="2.4" />
          <circle cx="344" cy="31" r="2.4" />
        </g>
      </svg>
      <article className="smart-feed-active-card">
        <span className={`smart-feed-thumbnail is-${activeItem.kind}`} aria-hidden="true">{activeItem.category.slice(0, 1)}</span>
        <span>
          <small>{activeItem.category}</small>
          <strong>{activeItem.title}</strong>
          <em>{activeItem.body}</em>
        </span>
        <button type="button" onClick={showNext} aria-label={t('live.next')}>›</button>
      </article>
      <div className="smart-feed-footer">
        <span>{activeItem.sourceLabel}</span>
        <div className="smart-feed-dots" aria-hidden="true">
          {items.map((item, index) => (
            <span className={index === activeIndex % items.length ? 'is-active' : ''} key={item.id} />
          ))}
        </div>
        <div className="smart-feed-controls" aria-label={t('live.controls')}>
          <button type="button" onClick={showPrevious} aria-label={t('live.previous')}>‹</button>
          <button
            type="button"
            aria-pressed={isFavorite}
            onClick={toggleFavorite}
            aria-label={isFavorite ? t('feed.removeFavorite') : t('feed.saveFavorite')}
          >
            {isFavorite ? t('feed.saved') : t('feed.save')}
          </button>
          <button
            type="button"
            aria-pressed={isPaused}
            onClick={() => setIsPaused((current) => !current)}
          >
            {isPaused || prefersReducedMotion ? t('feed.play') : t('feed.pause')}
          </button>
          <button type="button" onClick={showNext} aria-label={t('live.next')}>›</button>
        </div>
      </div>
      {/* A span: `.smart-feed-card > p` is positioned in the card layout. */}
      <span className="sr-only" role="status">{announcement}</span>
    </section>
  )
}

function shortWeekday(value) {
  const text = String(value || '').trim()
  if (!text) return ''
  return `${text.slice(0, 1).toLocaleUpperCase('sv-SE')}${text.slice(1, 3)}`
}

function useOnlineStatus() {
  const [isOnline, setIsOnline] = useState(() => (
    typeof navigator === 'undefined' ? true : navigator.onLine
  ))

  useEffect(() => {
    if (typeof window === 'undefined') return undefined
    const markOnline = () => setIsOnline(true)
    const markOffline = () => setIsOnline(false)
    window.addEventListener('online', markOnline)
    window.addEventListener('offline', markOffline)
    return () => {
      window.removeEventListener('online', markOnline)
      window.removeEventListener('offline', markOffline)
    }
  }, [])

  return isOnline
}

function OverviewLiveMeta({
  isAdmin = false,
  liveContext,
  onConnectWeather,
  onOpenWeatherDay,
  weatherAnnouncement = '',
  weatherPending = false,
  weatherStatus = '',
}) {
  const { t } = useTranslation('home')
  const isOnline = useOnlineStatus()
  const [halloweenEnabled, setHalloweenEnabled] = useState(() => {
    try { return window.localStorage.getItem('viktkollen:halloween-theme') === 'on' }
    catch { return false }
  })
  useLayoutEffect(() => {
    document.documentElement.classList.toggle('viktkollen-halloween-on', halloweenEnabled)
    return () => document.documentElement.classList.remove('viktkollen-halloween-on')
  }, [halloweenEnabled])
  function toggleHalloween() {
    setHalloweenEnabled((current) => {
      const next = !current
      try { window.localStorage.setItem('viktkollen:halloween-theme', next ? 'on' : 'off') }
      catch { /* Keep the toggle usable if storage is unavailable. */ }
      window.dispatchEvent(new CustomEvent('viktkollen:halloween-theme', { detail: { enabled: next } }))
      return next
    })
  }
  const weather = liveContext.weather
  const hasWeatherDetails = Boolean(weather.hasLiveWeather)
  const city = hasWeatherDetails && weather.city && weather.city !== 'Vald stad' ? weather.city : ''
  const weatherRowPending = !hasWeatherDetails && weatherPending
  const weatherFailed = !hasWeatherDetails && !weatherPending
  const metaRef = useRef(null)
  const reservedHeightRef = useRef(0)

  // Höjden som sidhuvudet har medan vädret laddas (med väderrad, byvind och
  // solrad reserverade) mäts här, före varje målning.
  useLayoutEffect(() => {
    if (!weatherRowPending) return undefined
    const element = metaRef.current
    if (!element) return undefined
    const record = () => {
      reservedHeightRef.current = Math.max(reservedHeightRef.current, element.getBoundingClientRect().height)
    }
    record()
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(record) : null
    observer?.observe(element)
    return () => observer?.disconnect()
  }, [weatherRowPending])

  // Misslyckas hämtningen behåller sidhuvudet den reserverade höjden, så att
  // Hem inte hoppar uppåt när "Väder ej anslutet" visas.
  useLayoutEffect(() => {
    const element = metaRef.current
    if (!element) return
    const keepHeight = weatherFailed && reservedHeightRef.current > 0
    element.style.minHeight = keepHeight ? `${reservedHeightRef.current}px` : ''
    // Raderna ligger kvar överst; det reserverade utrymmet hamnar under dem.
    element.style.alignContent = keepHeight ? 'start' : ''
  }, [weatherFailed])

  return (
    <div className="overview-live-meta" ref={metaRef}>
      <div className="overview-live-status">
        <span className={isOnline ? 'is-online' : 'is-offline'}>
          <span className="overview-online-dot" aria-hidden="true" />
          {isOnline ? t('online') : t('offline')}
        </span>
        <button
          type="button"
          className="overview-halloween-toggle"
          aria-pressed={halloweenEnabled}
          onClick={toggleHalloween}
        >
          <span className="overview-halloween-name">
            <svg className="overview-background-icon" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <rect x="3" y="4" width="18" height="16" rx="2.5" />
              <circle cx="8.5" cy="9.5" r="1.6" />
              <path d="M21 16l-5-5-8.5 9" />
            </svg>
            Background image
          </span>
          <span className="overview-background-switch" aria-hidden="true"><span /></span>
        </button>
      </div>
      <p>
        <span><OverviewIcon name="calendar" /> {shortWeekday(liveContext.weekday)} {liveContext.dateLabel}</span>
        <span><OverviewIcon name="clock" /> {liveContext.timeLabel}</span>
        <span
          className="overview-weather-city"
          aria-hidden={city ? undefined : 'true'}
          style={{ flexBasis: '100%', minHeight: '1.2em', visibility: city ? undefined : 'hidden' }}
        >{city || ' '}</span>
      </p>
      <p
        className="overview-weather-row"
        aria-hidden={weatherRowPending ? 'true' : undefined}
        style={weatherRowPending ? { visibility: 'hidden' } : undefined}
      >
        {/* Under första hämtningen har raden redan väderlayouten (osynlig),
            så att den inte byter höjd och flyttar Hem när vädret visas. */}
        {weatherRowPending ? (
          <>
            <span>--°C</span>
            <span><OverviewIcon name="wind" /> -- m/s</span>
            <span><OverviewIcon name="drop" /> -- %</span>
            {isAdmin && (
            <button className="overview-weather-day-link" type="button" tabIndex={-1}>
              {t('weatherDay.viewFullDay')}
            </button>
            )}
          </>
        ) : hasWeatherDetails ? (
          <>
            <span>{formatWeatherValue(weather.temperatureC, '°C')}</span>
            <span><OverviewIcon name="wind" /> {formatWeatherValue(weather.windSpeedMs, ' m/s')}</span>
            <span><OverviewIcon name="drop" /> {formatWeatherValue(weather.precipitationRiskPercent, ' %')}</span>
            {isAdmin && (
            <button className="overview-weather-day-link" type="button" onClick={onOpenWeatherDay}>
              {t('weatherDay.viewFullDay')}
            </button>
            )}
          </>
        ) : (
          <>
            <span className="overview-weather-empty">
              {weatherStatus || t('weatherNotConnected')}
            </span>
            <button className="overview-weather-connect" type="button" onClick={onConnectWeather}>
              {t('connectWeather')}
            </button>
          </>
        )}
      </p>
      {hasWeatherDetails && (
        <p>
          <span><OverviewIcon name="sunrise" /> {weather.sunriseLabel}</span>
          <span><OverviewIcon name="sunset" /> {weather.sunsetLabel}</span>
          <button className="overview-weather-connect" type="button" onClick={onConnectWeather}>
            {t('myLocation')}
          </button>
        </p>
      )}
      {/* Medan vädret laddas reserveras solraden osynligt, så att Hem inte
          hoppar nedåt när den riktiga raden visas. */}
      {!hasWeatherDetails && weatherPending && (
        <p className="overview-weather-pending" aria-hidden="true" style={{ visibility: 'hidden' }}>
          <span><OverviewIcon name="sunrise" /> --:--</span>
          <span><OverviewIcon name="sunset" /> --:--</span>
          <button className="overview-weather-connect" type="button" tabIndex={-1}>
            {t('myLocation')}
          </button>
        </p>
      )}
      {/* A11Y-8Q (8M B7): one polite status region for the connect-weather
          button. It is always rendered, so loading, success and failure are
          announced once each without moving focus. */}
      <span className="sr-only" role="status">{weatherAnnouncement}</span>
    </div>
  )
}

function OverviewIcon({ name }) {
  const common = {
    'aria-hidden': 'true',
    className: `overview-svg-icon is-${name}`,
    fill: 'none',
    viewBox: '0 0 48 48',
  }

  if (name === 'robot') {
    return (
      <svg {...common}>
        <rect x="10" y="17" width="28" height="22" rx="10" />
        <path d="M24 17V10M18 10h12" />
        <circle cx="19" cy="28" r="2.8" />
        <circle cx="29" cy="28" r="2.8" />
        <path d="M16 39v3M32 39v3M7 27h3M38 27h3" />
      </svg>
    )
  }

  if (name === 'eye') {
    return (
      <svg {...common}>
        <path d="M6 24c6-10 12-14 18-14s12 4 18 14c-6 10-12 14-18 14S12 34 6 24Z" />
        <circle cx="24" cy="24" r="6" />
      </svg>
    )
  }

  if (name === 'bodyScan') {
    return (
      <svg {...common}>
        <circle cx="24" cy="10" r="5" />
        <path d="M24 15v18M15 24l9-5 9 5M18 38l6-5 6 5" />
        <path d="M8 18v-7h7M40 18v-7h-7M8 30v7h7M40 30v7h-7" />
        <path d="M13 24h22" />
      </svg>
    )
  }

  if (name === 'foodCamera') {
    return (
      <svg {...common}>
        <rect x="9" y="14" width="30" height="24" rx="8" />
        <path d="M17 14l3-5h8l3 5" />
        <circle cx="24" cy="26" r="7" />
        <path d="M17 31c4-4 9-5 14-1M33 19h2" />
      </svg>
    )
  }

  if (name === 'scale') {
    return (
      <svg {...common}>
        <rect x="9" y="11" width="30" height="28" rx="9" />
        <path d="M17 22a8 8 0 0 1 14 0M24 17v6" />
        <path d="M17 32h14" />
      </svg>
    )
  }

  if (name === 'flame') {
    return (
      <svg {...common}>
        <path d="M25 42c8-3 12-8 12-15 0-7-5-12-9-17-1 6-5 9-8 12-2-3-2-6-1-10-5 4-8 10-8 16 0 7 5 12 14 14Z" />
        <path d="M24 38c4-2 6-5 6-9 0-3-2-6-5-9-1 4-4 6-6 9 0 4 2 7 5 9Z" />
      </svg>
    )
  }

  if (name === 'heart') {
    return (
      <svg {...common}>
        <path d="M24 39S9 30 9 18c0-5 4-9 9-9 3 0 5 1 6 4 1-3 4-4 6-4 5 0 9 4 9 9 0 12-15 21-15 21Z" />
      </svg>
    )
  }

  if (name === 'shoe') {
    return (
      <svg {...common}>
        <path d="M9 29c7 3 14 4 25 3 4 0 6 2 6 5H17c-5 0-8-3-8-8Z" />
        <path d="M18 29c0-5 2-10 6-15l10 13M24 27l5-5M29 29l4-4" />
      </svg>
    )
  }

  if (name === 'protein') {
    return (
      <svg {...common}>
        <ellipse cx="18" cy="24" rx="8" ry="11" />
        <path d="M18 13c3 0 5 2 5 4" />
        <path d="M29 18c7 2 10 8 8 14-2 5-8 7-14 6" />
        <path d="M31 22c2 1 4 4 3 7" />
      </svg>
    )
  }

  if (name === 'clock') {
    return (
      <svg {...common}>
        <circle cx="24" cy="24" r="15" />
        <path d="M24 14v11l7 4" />
      </svg>
    )
  }

  if (name === 'wind') {
    return (
      <svg {...common}>
        <path d="M8 18h24c5 0 5-7 0-7-2 0-4 1-5 3M10 25h28M8 32h22c5 0 5 7 0 7-2 0-4-1-5-3" />
      </svg>
    )
  }

  if (name === 'drop') {
    return (
      <svg {...common}>
        <path d="M24 7c8 10 13 17 13 24a13 13 0 0 1-26 0c0-7 5-14 13-24Z" />
      </svg>
    )
  }

  if (name === 'sunrise' || name === 'sunset') {
    return (
      <svg {...common}>
        <path d="M8 35h32M13 28a11 11 0 0 1 22 0" />
        <path d="M24 8v9M12 17l5 5M36 17l-5 5" />
        {name === 'sunrise' ? <path d="M20 14l4-4 4 4" /> : <path d="M20 12l4 4 4-4" />}
      </svg>
    )
  }

  if (name === 'check') {
    return (
      <svg {...common}>
        <path d="M10 25l9 9 19-22" />
      </svg>
    )
  }

  if (name === 'bell') {
    return (
      <svg {...common}>
        <path d="M14 35h20l-3-5v-8c0-5-3-9-7-9s-7 4-7 9v8l-3 5Z" />
        <path d="M21 38c1 2 5 2 6 0M24 13V9" />
      </svg>
    )
  }

  if (name === 'chat') {
    return (
      <svg {...common}>
        <path d="M10 14h20a6 6 0 0 1 6 6v8a6 6 0 0 1-6 6H20l-8 6v-6h-2a6 6 0 0 1-6-6v-8a6 6 0 0 1 6-6Z" />
        <path d="M16 22h12M16 27h8" />
      </svg>
    )
  }

  if (name === 'calendar') {
    return (
      <svg {...common}>
        <rect x="10" y="12" width="28" height="27" rx="7" />
        <path d="M16 9v7M32 9v7M10 21h28" />
      </svg>
    )
  }

  if (name === 'arrow') {
    return (
      <svg {...common}>
        <path d="M18 12l12 12-12 12M30 24H10" />
      </svg>
    )
  }

  if (name === 'mealPlan') {
    return (
      <svg {...common}>
        <path d="M14 10v28M22 10v28M32 10v28" />
        <path d="M10 20h28M10 31h28" />
      </svg>
    )
  }

  if (name === 'trend') {
    return (
      <svg {...common}>
        <path d="M9 36h30M12 30l8-8 6 5 10-14" />
        <path d="M31 13h5v5" />
      </svg>
    )
  }

  if (name === 'trophy') {
    return (
      <svg {...common}>
        <path d="M17 11h14v9c0 6-3 11-7 11s-7-5-7-11v-9Z" />
        <path d="M17 15h-6c0 7 3 11 8 11M31 15h6c0 7-3 11-8 11M20 39h8M24 31v8" />
      </svg>
    )
  }

  if (name === 'prediction') {
    return (
      <svg {...common}>
        <circle cx="24" cy="24" r="14" />
        <path d="M24 14v10l7 5M14 38l5-6M34 38l-5-6" />
      </svg>
    )
  }

  return (
    <svg {...common}>
      <path d="M12 24h24M24 12v24" />
    </svg>
  )
}

function scrollToTarget(targetId) {
  const target = document.getElementById(targetId)

  if (target) {
    const reduceMotion = prefersReducedAccessibilityMotion()
    const scrollContainer = document.querySelector('.app-scroll-container')

    if (scrollContainer) {
      const containerRect = scrollContainer.getBoundingClientRect()
      const targetRect = target.getBoundingClientRect()
      const top = targetRect.top - containerRect.top + scrollContainer.scrollTop

      scrollContainer.scrollTo({
        top: Math.max(0, top),
        behavior: reduceMotion ? 'auto' : 'smooth',
      })
    } else {
      target.scrollIntoView({
        behavior: reduceMotion ? 'auto' : 'smooth',
        block: 'start',
      })
    }
  }

  window.history.replaceState(null, '', `#${targetId}`)
  window.dispatchEvent(new HashChangeEvent('hashchange'))
}

function OverviewPrimaryActions({
  featureFlags,
  isAdmin = false,
  onNavigateSection,
  onOpenBodyScan,
  onOpenWardrobe,
  onOpenEyes,
  onOpenFoodScan,
  onOpenNature,
  onOpenSmartCamera,
  onScanFood,
  userId = 'local-user',
}) {
  const { t, i18n } = useTranslation(['bodyScan', 'home'])
  const prefersReducedMotion = usePrefersReducedMotion()
  const [foodCameraInput, setFoodCameraInput] = useState(null)
  const [foodLibraryInput, setFoodLibraryInput] = useState(null)
  const [showTapPulse, setShowTapPulse] = useState(() => {
    if (typeof window === 'undefined') return false
    try {
      return window.sessionStorage.getItem('viktkollen.home.tapHintSeen') !== '1'
    } catch {
      return true
    }
  })

  const [glowLevel, setGlowLevel] = useState(() => {
    if (typeof window === 'undefined') return 'normal'
    try {
      const saved = window.localStorage.getItem('viktkollen.home.titleGlow')
      return ['low', 'normal', 'strong', 'max'].includes(saved) ? saved : 'normal'
    } catch {
      return 'normal'
    }
  })

  const updateGlowLevel = (level) => {
    setGlowLevel(level)
    try {
      window.localStorage.setItem('viktkollen.home.titleGlow', level)
    } catch {
      // Keep the visual preference for this session if storage is unavailable.
    }
  }

  useEffect(() => {
    if (!showTapPulse || prefersReducedMotion) return undefined
    const timer = window.setTimeout(() => {
      setShowTapPulse(false)
      try {
        window.sessionStorage.setItem('viktkollen.home.tapHintSeen', '1')
      } catch {
        // Ignore storage failures; pulse is optional.
      }
    }, 2400)
    return () => window.clearTimeout(timer)
  }, [prefersReducedMotion, showTapPulse])

  const goTo = (sectionId, targetId) => {
    if (onNavigateSection) {
      onNavigateSection(sectionId, targetId)
      return
    }

    scrollToTarget(targetId)
  }

  const smartCameraOn = isFeatureEnabled('smartCamera', featureFlags)
  const openEyes = () => {
    if (smartCameraOn) {
      onOpenEyes?.()
      return
    }
    // Graceful fallback when Smart Camera flag is off: still open a camera path.
    if (onOpenBodyScan) onOpenBodyScan()
    else onOpenSmartCamera?.()
  }
  // Tapping the card image opens the Smart Camera hub (all functions), not the
  // camera directly - the small camera-labeled footer button below still uses
  // openEyes() unchanged for a direct camera shortcut. Eyes' own camera flow
  // is untouched either way; it remains reachable from the hub as its own mode.
  const openSmartCameraHub = () => {
    if (smartCameraOn) {
      onOpenSmartCamera?.()
      return
    }
    if (onOpenBodyScan) onOpenBodyScan()
    else onOpenSmartCamera?.()
  }

  const navigateToFoodScan = () => {
    if (onOpenFoodScan) onOpenFoodScan()
    else if (onScanFood) onScanFood()
    else goTo('nutrition', 'streckkod')
  }

  // Att ta en bild kräver inte AI-samtycke. Kamera öppnas direkt i samma tryck;
  // AI-samtycke kontrolleras fortfarande innan bilden skickas till analys.
  const openFood = () => {
    if (foodCameraInput && typeof foodCameraInput.click === 'function') {
      // Värdet nollställs i onChange, så samma bild kan väljas igen.
      markHomeFoodCameraOpened(userId)
      // Matscannerns appdelar hämtas medan kameran är öppen, så att de inte
      // laddas först efter "Använd bild".
      preloadFoodScanner()
      foodCameraInput.click()
      return
    }
    navigateToFoodScan()
  }

  const handleFoodCameraFile = (event) => {
    const file = event.target.files?.[0] || null
    event.target.value = ''
    // Avbruten kamera: stanna kvar på Hem.
    if (!file) {
      clearHomeFoodCameraIntent()
      return
    }
    setPendingHomeFoodScanFile(file, userId)
    navigateToFoodScan()
  }

  const actions = [
    {
      accent: 'eyes',
      alt: t('home:actionAlts.eyes'),
      art: 'eyes',
      description: t('home:actionDescriptions.smartCamera'),
      footerLabel: t('home:cardActions.openCamera'),
      hitLabel: t('home:actionAlts.eyes'),
      image: '/viktkollen-ai-eyes-home.webp',
      imageHeight: 623,
      imageWidth: 480,
      icon: 'eye',
      imageOnClick: openSmartCameraHub,
      label: t('home:actionAlts.eyes'),
      onClick: openEyes,
    },
    {
      accent: 'food',
      alt: t('home:actionAlts.food'),
      art: 'meal',
      description: t('home:actionDescriptions.food'),
      footerLabel: t('home:cardActions.scanFood'),
      hitLabel: t('home:scanFoodWithCamera'),
      image: '/viktkollen-meal-scan-chicken-rice.webp',
      imageHeight: 623,
      imageWidth: 480,
      icon: 'foodCamera',
      label: t('home:foodScan.title'),
      onClick: openFood,
      imageOnClick: navigateToFoodScan,
    },
    {
      accent: 'nature',
      alt: t('home:actionAlts.nature'),
      art: 'eyes',
      description: t('home:actionDescriptions.nature'),
      footerLabel: t('home:cardActions.openNature'),
      hitLabel: t('home:cardActions.openNature'),
      image: i18n.resolvedLanguage?.startsWith('en') ? '/ai-natur-home-en.svg' : '/ai-natur-home.svg',
      imageHeight: 623,
      imageWidth: 480,
      icon: 'eye',
      imageOnClick: onOpenNature,
      label: t('home:labels.nature'),
      onClick: onOpenNature,
    },
    ...(smartCameraOn ? [{
      accent: 'body',
      alt: t('home:actionAlts.wardrobe'),
      art: 'body',
      description: t('home:actionDescriptions.wardrobe'),
      footerLabel: t('home:cardActions.openWardrobe'),
      hitLabel: t('home:cardActions.openWardrobe'),
      image: '/wardrobe-home.svg',
      imageHeight: 542,
      imageWidth: 480,
      icon: 'wardrobe',
      label: t('home:labels.wardrobe'),
      onClick: onOpenWardrobe,
      onPreload: preloadWardrobe,
    }] : []),
  ]

  return (
    <>
      <div className="overview-title-glow-control" role="group" aria-label={t('home:glowBrightnessAria')}>
        <span>{t('home:glowBrightness')}</span>
        {[
          ['low', t('home:glowLow')],
          ['normal', t('home:glowNormal')],
          ['strong', t('home:glowStrong')],
          ['max', t('home:glowExtra')],
        ].map(([value, label]) => (
          <button
            aria-pressed={glowLevel === value}
            className={glowLevel === value ? 'is-active' : ''}
            key={value}
            type="button"
            onClick={() => updateGlowLevel(value)}
          >
            {label}
          </button>
        ))}
      </div>
      <input
        ref={setFoodCameraInput}
        accept="image/*"
        aria-hidden="true"
        capture="environment"
        className="home-system-camera-input home-food-camera-input"
        tabIndex={-1}
        type="file"
        onChange={handleFoodCameraFile}
      />
      <input
        ref={setFoodLibraryInput}
        accept="image/*"
        aria-label={t('home:chooseFoodImageAria')}
        className="home-system-camera-input home-food-library-input"
        tabIndex={-1}
        type="file"
        onChange={handleFoodCameraFile}
      />
      <section className="overview-primary-actions" data-glow-level={glowLevel} aria-label={t('home:labels.home')}>
      {actions.filter((action) => (action.accent !== 'eyes' || isAdmin) && (action.accent !== 'body' || isAdmin)).map((action) => (
        <div className={`overview-primary-action is-${action.accent}`} key={action.label}>
          <button
            className="overview-primary-action-hit"
            type="button"
            // A11Y-8G (WCAG 2.5.3): the name comes from the visible card text.
            // The Body Scan card keeps its label (Body Scan is out of scope).
            aria-label={action.accent === 'body' ? action.hitLabel : undefined}
            onClick={action.imageOnClick || action.onClick}
            onFocus={action.onPreload}
            onPointerEnter={action.onPreload}
          >
            <span className="overview-primary-visual">
              <span className="overview-primary-orbit" />
              <span className={`overview-primary-art is-${action.art}`}>
                {action.image ? (
                  <img
                    alt={action.alt}
                    decoding="async"
                    height={action.imageHeight}
                    loading="eager"
                    src={action.image}
                    width={action.imageWidth}
                  />
                ) : (
                  <OverviewIcon name={action.icon} />
                )}
                {action.icon === 'bodyScan' ? <BodyScanRings /> : null}
              </span>
              <span className="overview-primary-action-icon">
                <OverviewIcon name={action.icon} />
              </span>
            </span>
            <span className="overview-primary-action-copy">
              
              {action.description ? <small>{action.accent === 'food' ? <>{t('home:estimateNutrition')}</> : action.description}</small> : null}
              <small className="overview-primary-action-hint">{t('home:tapIconBelow')}</small>
            </span>{' '}
            </button>
          {action.accent === 'food' && (
            <button
              className="overview-primary-action-footer overview-food-library-button"
              type="button"
              onClick={() => {
                if (foodLibraryInput) {
                  foodLibraryInput.value = ''
                  markHomeFoodCameraOpened(userId)
                  preloadFoodScanner()
                  foodLibraryInput.click()
                }
              }}
            >
              {t('home:chooseImage')}
            </button>
          )}
          <button
            className="overview-primary-action-footer"
            type="button"
            aria-label={action.footerLabel}
            onClick={action.onClick}
            onFocus={action.onPreload}
            onPointerEnter={action.onPreload}
          >
            <OverviewIcon name="foodCamera" />
            <span>{action.footerLabel}</span>
          </button>
          {action.accent === 'food' && (
            <button className="overview-primary-action-footer" type="button" onClick={() => goTo('redo')}>
              <span aria-hidden="true">✓</span>
              <span>Redo!</span>
            </button>
          )}

        </div>
      ))}
      </section>
    </>
  )
}

function resolveNextReminder(reminderState) {
  const normalized = normalizeReminderState(reminderState || {})
  const status = buildReminderStatus(normalized)
  if (!status.nextReminderAt) {
    return { at: null, title: '' }
  }

  const next = normalized.reminders
    .map((reminder) => ({
      reminder,
      at: getNextReminderAt(reminder),
    }))
    .filter((entry) => entry.at)
    .sort((left, right) => String(left.at).localeCompare(String(right.at)))[0]

  return {
    at: status.nextReminderAt,
    title: next?.reminder?.title || '',
  }
}

function OverviewTodayMood({
  caloriesToday,
  currentWeight,
  onLogWeight,
  onOpenCoach,
  onOpenNotices,
  onOpenWellbeing,
  onScanFood,
  reminderState,
  weights,
}) {
  const { t, i18n } = useTranslation(['common', 'home'])
  const displayWeight = resolveHomeWeightKg({ currentWeight, weights })
  const hasCurrentWeight = isFiniteNumber(displayWeight) && Number(displayWeight) > 0
  const hasCalories = isFiniteNumber(caloriesToday)
  const nextReminder = useMemo(() => resolveNextReminder(reminderState), [reminderState])
  const noticesCount = Array.isArray(reminderState?.reminders) ? reminderState.reminders.length : 0
  const nextReminderLabel = nextReminder.at
    ? new Intl.DateTimeFormat(i18n.language || 'sv-SE', {
        hour: '2-digit',
        minute: '2-digit',
      }).format(new Date(nextReminder.at))
    : ''

  return (
    // A11Y-8G: unnamed, so it does not repeat the region name of the Home
    // section around it, which is already labelled by its visible heading.
    <section className="overview-today-mood">
      <button className="overview-mood-card is-wellbeing" type="button" onClick={onOpenWellbeing}>
        <span className="overview-mood-card-top">
          <OverviewIcon name="heart" />
          <span className="overview-mood-label">{t('home:mood.wellbeing')}</span>
        </span>{' '}
        <strong>{t('home:mood.wellbeingQuestion')}</strong>{' '}
        <small>{t('home:mood.wellbeingHint')}</small>{' '}
        <span className="overview-mood-link">{t('home:mood.openWellbeing')}</span>
      </button>

      <button className="overview-mood-card is-coach" type="button" onClick={onOpenCoach}>
        <span className="overview-mood-label">{t('home:labels.aiCoach')}</span>{' '}
        <span className="overview-mood-coach-body">
          <OverviewIcon name="robot" />
          <span>
            <strong>{t('home:mood.askCoach')}</strong>{' '}
            <small>{t('home:mood.writeOrTalk')}</small>
          </span>
        </span>{' '}
        <span className="overview-mood-link">{t('home:mood.openCoach')}</span>
      </button>

      <button className="overview-mood-card is-reminder" type="button" onClick={onOpenNotices}>
        <span className="overview-mood-card-top">
          <OverviewIcon name="bell" />
          <span className="overview-mood-label">{t('home:mood.nextReminder')}</span>
        </span>{' '}
        {nextReminder.at ? (
          <>
            <strong className="overview-mood-time">{nextReminderLabel}</strong>{' '}
            <small>{nextReminder.title || t('home:mood.reminderReady')}</small>{' '}
          </>
        ) : (
          <>
            <strong className="is-empty">{t('home:mood.noReminder')}</strong>{' '}
            <small className="is-empty">{t('home:mood.openNotices')}</small>{' '}
          </>
        )}{' '}
        <span className="overview-mood-link">{t('home:mood.openLink')}</span>
      </button>

      <button className="overview-mood-card is-notices" type="button" onClick={onOpenNotices}>
        <span className="overview-mood-card-top">
          <OverviewIcon name="bell" />
          <span className="overview-mood-label">{t('home:mood.notices')}</span>
        </span>{' '}
        {noticesCount > 0 ? (
          <strong>{t('home:mood.noticesCount', { count: noticesCount })}</strong>
        ) : (
          <strong className="is-empty">{t('home:mood.noNotices')}</strong>
        )}{' '}
        <span className="overview-mood-link">{t('home:mood.openLink')}</span>
      </button>

      <article className="overview-mood-card is-today">
        <span className="overview-mood-label">{t('home:labels.today')}</span>
        <div className="overview-mood-today-stats">
          <span className={hasCalories ? undefined : 'is-empty'}>
            <OverviewIcon name="flame" />
            {hasCalories
              ? `${formatNumber(Math.round(Number(caloriesToday)))} kcal`
              : `0 kcal`}
          </span>
          <span className={hasCurrentWeight ? undefined : 'is-empty'}>
            <OverviewIcon name="scale" />
            {hasCurrentWeight ? formatHomeWeightLabel(displayWeight) : t('home:states.noWeight')}
          </span>
        </div>
        <div className="overview-today-links">
          {onScanFood && (
            <button className="overview-stat-link" type="button" onClick={onScanFood}>{t('home:logFood')}</button>
          )}
          {onLogWeight && (
            <button className="overview-stat-link" type="button" onClick={onLogWeight}>{t('home:states.registerWeight')}</button>
          )}
        </div>
      </article>
    </section>
  )
}

function OverviewBodyScanAction({ onOpenBodyScan }) {

  const { t } = useTranslation(['bodyScan', 'home'])
  const action = {
    accent: 'body',
    alt: t('home:actionAlts.body'),
    art: 'body',
    description: t('home:bodyCardHint'),
    footerLabel: t('bodyScan:startScan'),
    hitLabel: t('home:openBodyScanFullscreen'),
    image: '/viktkollen-body-scan-home.webp',
    imageHeight: 1538,
    imageWidth: 1023,
    icon: 'bodyScan',
    label: t('home:labels.bodyScan'),
  }

  return (
    <div className={`overview-primary-action is-${action.accent}`}>
      <button
        className="overview-primary-action-hit"
        type="button"
        aria-label={action.hitLabel}
        onClick={onOpenBodyScan}
      >
        <span className="overview-primary-visual">
          <span className="overview-primary-orbit" />
          <span className={`overview-primary-art is-${action.art}`}>
            <img
              alt={action.alt}
              decoding="async"
              height={action.imageHeight}
              loading="lazy"
              src={action.image}
              width={action.imageWidth}
            />
            <BodyScanRings />
          </span>
          <span className="overview-primary-action-icon">
            <OverviewIcon name={action.icon} />
          </span>
        </span>
        <span className="overview-primary-action-copy">
          <strong>{action.label}</strong>{' '}
          <small>{action.description}</small>
        </span>
      </button>
      <button
        className="overview-primary-action-footer"
        type="button"
        aria-label={action.footerLabel}
        onClick={onOpenBodyScan}
      >
        <OverviewIcon name="foodCamera" />
        <span>{action.footerLabel}</span>
      </button>
    </div>
  )
}

function OverviewCheckInAction({ onNavigateSection }) {
  const { t } = useTranslation('home')
  const goToCheckIn = () => {
    if (onNavigateSection) {
      onNavigateSection('nutrition', 'checkin')
      return
    }

    scrollToTarget('checkin')
  }

  return (
    <button className="overview-checkin-action" type="button" onClick={goToCheckIn}>
      <span className="overview-checkin-icon" aria-hidden="true"><OverviewIcon name="check" /></span>
      <span>
        <strong>{t('checkInTitle')}</strong>
        <small>{t('checkInHint')}</small>
      </span>
      <span aria-hidden="true">›</span>
    </button>
  )
}

const secondarySectionIcons = {
  'meal-planner': 'mealPlan',
  'weekly-progress': 'trend',
  achievements: 'trophy',
  'health-prediction': 'prediction',
}

function CollapsibleDashboardSection({ children, id, title }) {
  const [isOpen, setIsOpen] = useState(true)

  return (
    <details
      className="overview-secondary-details"
      id={id}
      onToggle={(event) => setIsOpen(event.currentTarget.open)}
      open={isOpen}
    >
      <summary>
        <span className="overview-secondary-icon" aria-hidden="true"><OverviewIcon name={secondarySectionIcons[id] || 'arrow'} /></span>
        <span>{title}</span>
      </summary>
      {isOpen && (
        <div className="overview-secondary-content">{children}</div>
      )}
    </details>
  )
}

function OverviewDashboard({
  adaptiveCoachFeedback,
  calorieGoal,
  caloriesToday,
  chatInput,
  checkIn,
  currentWeight,
  email,
  featureFlags,
  foods,
  goalsHabits,
  healthScore,
  healthSnapshot,
  isAdmin = false,
  isAiSpeaking,
  isAuthenticated = false,
  isListening,
  isVoiceConversationActive,
  isVoiceMuted,
  meals,
  navigationIntent,
  nutritionGoals,
  onAddMeal,
  onEditProfile,
  onLogWeight,
  onNavigateSection,
  onSearchNavigate,
  onNavigationIntentConsumed,
  onOpenAiCoach,
  onOpenWellbeing,
  onScanFood,
  onSendChatMessage,
  onStartVoiceInput,
  onStopAiVoiceResponse,
  onToggleVoiceMute,
  onVoiceCleanup,
  onAvatarLiveContextChange,
  onAvatarSurfaceChange,
  onChatInputChange,
  profile,
  proteinGoal,
  proteinToday,
  reminderState,
  selectedDate,
  // A11Y-8L: the header actions (smart notices, profile photo) are visually
  // hidden in the current Home design. One switch controls both their look
  // and their semantics: hidden means sr-only AND inert (no Tab stop, not
  // exposed to assistive technology). Shown means a normal, focusable control.
  showHeaderActions = false,
  syncStatus,
  userId = 'local-user',
  voiceStatus,
  weights,
}) {
  const { t } = useTranslation(['common', 'home', 'social'])
  const flags = getFeatureFlags(featureFlags)
  const checklistShortcuts = [
    { id: 'checklists-bank', icon: '📋', title: t('home:checklists.title') },
  ]
  if (isFeatureEnabled('smartCamera', flags) && isFeatureEnabled('memory', flags)) {
    checklistShortcuts.push({ id: 'pack', icon: '🧳', title: t('home:checklists.packing') })
  }
  // 'forgotten' opens the AI Eye (Smart kamera) flow; 'ai-ear' opens AI Ear - both are
  // existing Smart kamera modes, reached the same one-shot way from outside Home.
  const initialSmartCameraMode = isFeatureEnabled('smartCamera', flags)
    && ['forgotten', 'ai-ear'].includes(navigationIntent?.mode)
    ? navigationIntent.mode
    : ''
  const [now, setNow] = useState(() => new Date())
  const [bodyScanOpen, setBodyScanOpen] = useState(false)
  const [bodyCaptureOpen, setBodyCaptureOpen] = useState(false)
  const [earPreviewOpen, setEarPreviewOpen] = useState(false)
  const [smartCameraOpen, setSmartCameraOpen] = useState(Boolean(initialSmartCameraMode))
  // Photo taken from Discover; handed to Nature scan once and cleared on close.
  const [naturePhoto, setNaturePhoto] = useState(null)
  const [smartCameraInitialMode, setSmartCameraInitialMode] = useState(initialSmartCameraMode)
  const [coachOpen, setCoachOpen] = useState(false)
  const [socialOpen, setSocialOpen] = useState(false)
  const [socialView, setSocialView] = useState('inbox')
  const [socialConversationId, setSocialConversationId] = useState(null)
  const [socialPreview, setSocialPreview] = useState([])
  const [socialLoading, setSocialLoading] = useState(false)
  const [socialError, setSocialError] = useState('')
  const [weatherStatus, setWeatherStatus] = useState('')
  // Första väderhämtningen pågår (bara när enheten är online).
  const [weatherPending, setWeatherPending] = useState(
    () => typeof navigator === 'undefined' || navigator.onLine !== false,
  )
  const [weatherAnnouncement, setWeatherAnnouncement] = useState('')
  const [profilePhoto, setProfilePhoto] = useState(() => readProfilePhoto())
  const [weather, setWeather] = useState(() => createFallbackWeatherContext())
  const [weatherDayOpen, setWeatherDayOpen] = useState(false)
  const socialUiEnabled = isFeatureEnabled('socialUi', flags)
  const socialLiveEnabled = isFeatureEnabled('socialLive', flags)

  useEffect(() => {
    if (!['forgotten', 'ai-ear'].includes(navigationIntent?.mode)) return
    onNavigationIntentConsumed?.()
  }, [navigationIntent, onNavigationIntentConsumed])

  useEffect(() => warmupMealCalendarWhenIdle(), [])
  const liveContext = useMemo(() => createOverviewLiveContext(now, weather), [now, weather])
  const initials = getInitials(profile, email)
  const hasPendingNotifications = Boolean(
    reminderState?.reminders?.some((reminder) => !reminder.completed && !reminder.dismissed)
      || reminderState?.notificationsV3?.items?.some((notification) => !notification.completed && !notification.dismissed),
  )
  const coachAdvice = isFiniteNumber(proteinToday) && isFiniteNumber(proteinGoal) && Number(proteinGoal) > 0
    ? t('home:coachAdviceProtein', { percent: getProgressPercent(proteinToday, proteinGoal) })
    : t('home:coachAdviceDefault')

  const goToNotifications = () => {
    if (onNavigateSection) {
      onNavigateSection('notices')
      return
    }
    scrollToTarget('smart-notifications')
  }

  const openSocialChat = () => {
    if (socialUiEnabled) {
      setSocialView('inbox')
      setSocialConversationId(null)
      setSocialOpen(true)
      return
    }
    if (onNavigateSection) onNavigateSection('social')
  }

  async function connectWeather() {
    setWeatherStatus(t('home:fetchingWeather'))
    setWeatherAnnouncement(t('home:fetchingWeather'))
    try {
      const nextWeather = await loadOverviewWeather({ preferDevice: true })
      setWeather(nextWeather)
      setWeatherStatus('')
      setWeatherAnnouncement(t('home:weatherUpdated'))
    } catch {
      setWeatherStatus(t('home:weatherFetchFailed'))
      setWeatherAnnouncement(t('home:weatherFetchFailed'))
    }
  }

  function onAvatarClick() {
    if (!profilePhoto) {
      document.getElementById('overview-profile-photo-input')?.click()
      return
    }
    onEditProfile()
  }

  async function handleProfilePhotoChange(event) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    try {
      const dataUrl = await createProfilePhotoFromFile(file)
      setProfilePhoto(writeProfilePhoto(dataUrl))
    } catch {
      setProfilePhoto(readProfilePhoto())
    }
  }

  useEffect(() => {
    const clock = window.setInterval(() => setNow(new Date()), 30_000)

    return () => window.clearInterval(clock)
  }, [])

  useEffect(() => {
    let cancelled = false

    loadOverviewWeather({ preferDevice: false }).then((nextWeather) => {
      if (!cancelled) {
        setWeather(nextWeather)
        setWeatherStatus('')
      }
    }).catch(() => {
      if (!cancelled) setWeatherStatus(t('home:weatherNotConnected'))
    })
      .finally(() => {
        if (!cancelled) setWeatherPending(false)
      })

    getWeatherPermissionState().then(async (permissionState) => {
      if (cancelled || permissionState !== 'granted') return
      try {
        const nextWeather = await loadOverviewWeather({ preferDevice: true })
        if (!cancelled) setWeather(nextWeather)
      } catch {
        // Keep the city forecast already loaded.
      }
    })

    return () => {
      cancelled = true
    }
  }, [t])

  useEffect(() => {
    if (!socialLiveEnabled || !isAuthenticated) {
      return undefined
    }

    let cancelled = false
    createSocialApi()
      .listHomePreview()
      .then((rows) => {
        if (cancelled) return
        setSocialPreview(rows)
        setSocialError('')
        setSocialLoading(false)
      })
      .catch((caught) => {
        if (cancelled) return
        setSocialPreview([])
        setSocialError(caught?.message || t('social:loadFriendsError'))
        setSocialLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [isAuthenticated, socialLiveEnabled, t])

  return (
    <div className="home-overview-shell">
      <header className="overview-app-header">
        <h1 className="sr-only">{t('home:labels.home')}</h1>
        <OverviewLiveMeta
          isAdmin={isAdmin}
          liveContext={liveContext}
          onConnectWeather={connectWeather}
          onOpenWeatherDay={() => setWeatherDayOpen(true)}
          weatherAnnouncement={weatherAnnouncement}
          weatherPending={weatherPending}
          weatherStatus={weatherStatus}
        />
        <div className="overview-header-weather-art" aria-hidden="true">
          <span className="overview-weather-hero-icon">{liveContext.weather?.icon || '☁'}</span>
        </div>
        {isAdmin && (
        <div style={{ position: 'relative', zIndex: 2, marginTop: 12, marginBottom: 8, maxWidth: 420 }}>
          <GlobalSearch compact onNavigate={onSearchNavigate} />
        </div>
        )}
        <div className={showHeaderActions ? 'overview-header-actions' : 'overview-header-actions sr-only'} inert={!showHeaderActions}>
          <button
            aria-label={t('home:showSmartNotices')}
            className={hasPendingNotifications ? 'overview-notification-button has-pending' : 'overview-notification-button'}
            type="button"
            onClick={goToNotifications}
          >
            <OverviewIcon name="bell" />
          </button>
          <div className="overview-avatar-wrap">
            <button
              aria-label={profilePhoto ? t('home:openProfileSettings') : t('home:addProfilePhoto')}
              className={profilePhoto ? 'overview-avatar-button has-photo' : 'overview-avatar-button'}
              type="button"
              onClick={onAvatarClick}
            >
              {profilePhoto ? <img alt="" src={profilePhoto} /> : initials}
            </button>
            <input
              accept="image/*"
              aria-hidden="true"
              className="sr-only"
              id="overview-profile-photo-input"
              tabIndex={-1}
              type="file"
              onChange={handleProfilePhotoChange}
            />
          </div>
        </div>
      </header>

      <section className="overview-home-section" aria-label={t('home:startAria')}>
        <DiscoverCard
          onPhoto={(file) => {
            setBodyScanOpen(false)
            setNaturePhoto(file)
            setSmartCameraInitialMode('nature')
            setSmartCameraOpen(true)
          }}
        />
        {isAdmin && (
        <OverviewPrimaryActions
          featureFlags={flags}
          isAdmin={isAdmin}
          onNavigateSection={onNavigateSection}
          onOpenBodyScan={() => setBodyScanOpen(true)}
          onOpenWardrobe={() => {
            void preloadWardrobe()
            setBodyScanOpen(false)
            setSmartCameraInitialMode('outfit')
            setSmartCameraOpen(true)
          }}
          onOpenEar={() => {
            setBodyScanOpen(false)
            setSmartCameraInitialMode('ai-ear')
            setSmartCameraOpen(true)
          }}
          onOpenEyes={() => {
            setBodyScanOpen(false)
            setSmartCameraInitialMode('')
            setSmartCameraOpen(true)
          }}
          onOpenNature={() => {
            setNaturePhoto(null)
            setBodyScanOpen(false)
            setSmartCameraInitialMode('nature')
            setSmartCameraOpen(true)
          }}
          onOpenSmartCamera={() => {
            setBodyScanOpen(false)
            setSmartCameraInitialMode('nature')
            setSmartCameraOpen(true)
          }}
          onScanFood={onScanFood}
          userId={userId}
        />
        )}
      </section>

      {isAdmin && (
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 8, alignItems: 'stretch', marginTop: 12, marginBottom: 14 }}>
        <div
          role="group"
          aria-label={t('home:checklists.title')}
          style={{
            display: 'grid', gridAutoRows: '1fr', minWidth: 0, borderRadius: 16,
            border: '1px solid rgba(172,120,86,.55)',
            background: 'linear-gradient(120deg, #282033, #0b1830)',
          }}
        >
          {checklistShortcuts.map(({ id, icon, title }, index) => (
            <button
              key={id}
              type="button"
              onClick={() => {
                setBodyScanOpen(false)
                setSmartCameraInitialMode(id)
                setSmartCameraOpen(true)
              }}
              style={{
                display: 'flex', alignItems: 'center', gap: 8, minWidth: 0,
                padding: '8px', border: 0, borderRadius: 15, textAlign: 'left',
                borderTop: index > 0 ? '1px solid rgba(172,120,86,.55)' : undefined,
                color: '#fff', background: 'transparent', cursor: 'pointer',
              }}
            >
              <span aria-hidden="true" style={{ fontSize: 26 }}>{icon}</span>
              <strong style={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>{title}</strong>
              <span aria-hidden="true" style={{ fontSize: 22 }}>›</span>
            </button>
          ))}
        </div>
        <button type="button" onPointerEnter={preloadMealCalendar} onFocus={preloadMealCalendar} onClick={() => { preloadMealCalendar(); onNavigateSection?.('nutrition', 'plan') }}
          style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', flexDirection: 'column', gap: 4, minWidth: 0, padding: '8px', borderRadius: 16, border: '1px solid #a855f7', background: 'linear-gradient(145deg,#160d2c,#0b1428)', color: '#fff', cursor: 'pointer' }}>
          <svg aria-hidden="true" viewBox="0 0 120 100" style={{ width: '100%', maxWidth: 118, height: 82, filter: 'drop-shadow(0 0 9px #9d36ff)' }}>
            <rect x="8" y="5" width="104" height="90" rx="16" fill="#0b0c20" stroke="#b94bff" strokeWidth="2" />
            <rect x="24" y="18" width="73" height="66" rx="8" fill="#f8eadb" stroke="#db773c" strokeWidth="3" />
            <path d="M24 27q0-9 8-9h57q8 0 8 9v18H24z" fill="#c92132" />
            {[40,57,74,90].map(x => <g key={x}><path d={`M${x} 12v14`} stroke="#d7dce5" strokeWidth="5" strokeLinecap="round" /></g>)}
            <text x="60" y="38" textAnchor="middle" fontSize="12" fontWeight="bold" fill="white">MAT</text>
            <path d="M34 55h53M34 65h53M34 75h53M46 49v31M60 49v31M74 49v31" stroke="#c6b6a9" strokeWidth="1.4" />
            <path d="M52 66l8 7 17-19" fill="none" stroke="#ed283d" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" />
            <circle cx="18" cy="79" r="10" fill="#e52b21" /><circle cx="31" cy="83" r="9" fill="#f24222" />
            <path d="M18 69l-6-5 7 2 4-6 1 8M31 74l-3-7 7 5 5-3-4 8" fill="#36b958" />
          </svg>
          <strong>{t('home:mealCalendar')}</strong>
        </button>
      </div>
      )}

      {isAdmin && (
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2,minmax(0,1fr))', gap: 8, marginBottom: 14 }}>
        <button type="button" onClick={() => {
          setBodyScanOpen(false)
          setSmartCameraInitialMode('')
          setSmartCameraOpen(true)
        }} style={{ display: 'flex', flexDirection: 'column', alignItems: 'stretch', justifyContent: 'space-between', gap: 8, minWidth: 0, minHeight: 245, padding: '10px', borderRadius: 16, border: '1px solid rgba(85,190,235,.4)', background: 'linear-gradient(120deg, #112b3d, #101a35)', color: '#fff', cursor: 'pointer' }}>
          <img src="/viktkollen-ai-eyes-home.webp" alt="" style={{ width: '100%', height: 190, objectFit: 'contain', borderRadius: 10 }} />
          <strong style={{ textAlign: 'center', fontSize: 15 }}>Vardagshjälp</strong>
        </button>
        {isFeatureEnabled('aiEar', flags) && (
          <button type="button" onClick={() => {
            setBodyScanOpen(false)
            setSmartCameraInitialMode('ai-ear')
            setSmartCameraOpen(true)
          }} style={{ display: 'flex', flexDirection: 'column', alignItems: 'stretch', justifyContent: 'space-between', gap: 8, minWidth: 0, minHeight: 245, padding: '10px', borderRadius: 16, border: '1px solid rgba(85,190,235,.4)', background: 'linear-gradient(120deg, #112b3d, #101a35)', color: '#fff', cursor: 'pointer' }}>
            <img src="/viktkollen-ai-ear-home.webp" alt="" style={{ width: '100%', height: 190, objectFit: 'contain', borderRadius: 10 }} />
            <strong style={{ textAlign: 'center', fontSize: 15 }}>AI Örat</strong>
          </button>
        )}
      </div>
      )}

      {isAdmin && (
      <section className="overview-home-section" aria-labelledby="overview-today-title">
        <h2 id="overview-today-title">{t('home:todayMood')}</h2>
        <OverviewTodayMood
          caloriesToday={caloriesToday}
          currentWeight={currentWeight}
          onLogWeight={onLogWeight}
          onOpenCoach={() => (onOpenAiCoach ? onOpenAiCoach() : setCoachOpen(true))}
          onOpenNotices={goToNotifications}
          onOpenWellbeing={onOpenWellbeing}
          onScanFood={onScanFood}
          reminderState={reminderState}
          weights={weights}
        />

        <HomeSocialPreview
          compact
          conversations={socialLiveEnabled && isAuthenticated ? socialPreview : []}
          enabled={socialUiEnabled}
          error={socialLiveEnabled && isAuthenticated ? socialError : ''}
          heading={t('home:mood.chat')}
          isAuthenticated={isAuthenticated}
          liveEnabled={socialLiveEnabled}
          loading={socialLiveEnabled && isAuthenticated ? socialLoading : false}
          onAddFriend={() => {
            setSocialView('search')
            setSocialOpen(true)
          }}
          onOpenChat={(row) => {
            if (!row) {
              openSocialChat()
              return
            }
            setSocialView(row?.conversationId ? 'thread' : 'inbox')
            setSocialConversationId(row?.conversationId || null)
            setSocialOpen(true)
          }}
        />
        <OverviewCheckInAction onNavigateSection={onNavigateSection} />
        <div className="overview-primary-actions overview-body-scan-original-size">
          <OverviewBodyScanAction onOpenBodyScan={() => setBodyCaptureOpen(true)} />
        </div>
      </section>
      )}

      {isAdmin && (
      <section className="overview-home-section" aria-labelledby="overview-advice-title">
        <h2 id="overview-advice-title">{t('home:adviceAndNotices')}</h2>
        <div className="overview-attention-grid">
        <DailyCoachCard
          calorieGoal={calorieGoal}
          caloriesToday={caloriesToday}
          healthScore={healthScore}
          onAddMeal={onAddMeal}
          onLogWeight={onLogWeight}
          onScanFood={onScanFood}
          proteinGoal={proteinGoal}
          proteinToday={proteinToday}
          showActions={false}
          steps={checkIn?.steps}
          title={t('home:dailyAdviceTitle')}
        />
        <div className="overview-smart-notifications" id="smart-notifications">
          <SmartNotificationsCard
            adaptiveCoachFeedback={adaptiveCoachFeedback}
            checkIn={checkIn}
            goalsHabits={goalsHabits}
            healthSnapshot={healthSnapshot}
            meals={meals}
            nutritionGoals={nutritionGoals}
            profile={profile}
            reminderState={reminderState}
            syncStatus={syncStatus}
            today={selectedDate}
            weights={weights}
          />
        </div>
      </div>
      </section>
      )}

      {/* A11Y-8G: SmartFeedCard is the named "Viktkollen Live" region; this
          wrapper stays unnamed so the name is not duplicated. */}
      {isAdmin && (
      <section className="overview-home-section">
        <SmartFeedCard liveContext={liveContext} />
      </section>
      )}

      {weatherDayOpen && (
        <WeatherDayDetail
          initialWeather={weather}
          preferDevice={Boolean(weather?.city === 'Din plats')}
          onClose={() => setWeatherDayOpen(false)}
        />
      )}
      {bodyScanOpen && (
        <OverviewBodyScanStage
          chatInput={chatInput}
          currentWeight={currentWeight}
          isAiSpeaking={isAiSpeaking}
          isListening={isListening}
          isVoiceConversationActive={isVoiceConversationActive}
          isVoiceMuted={isVoiceMuted}
          profile={profile}
          voiceStatus={voiceStatus}
          weather={weather}
          weights={weights}
          onChatInputChange={onChatInputChange}
          onClose={() => setBodyScanOpen(false)}
          onLiveContextChange={onAvatarLiveContextChange}
          onSendChatMessage={onSendChatMessage}
          onStartScan={() => {
            setBodyScanOpen(false)
            setBodyCaptureOpen(true)
          }}
          onStartVoiceInput={onStartVoiceInput}
          onStopAiVoiceResponse={onStopAiVoiceResponse}
          onSurfaceChange={onAvatarSurfaceChange}
          onToggleVoiceMute={onToggleVoiceMute}
          onVoiceCleanup={onVoiceCleanup}
          onOpenSmartCamera={isFeatureEnabled('smartCamera', flags) ? () => {
            setBodyScanOpen(false)
            setSmartCameraInitialMode('')
            setSmartCameraOpen(true)
          } : undefined}
          smartCameraEnabled={isFeatureEnabled('smartCamera', flags)}
        />
      )}
      {bodyCaptureOpen && (
        <Suspense fallback={null}>
          <HomeBodyScanStage
            profile={profile}
            userId={userId}
            weights={weights}
            onClose={() => setBodyCaptureOpen(false)}
          />
        </Suspense>
      )}
      {earPreviewOpen && (
        <div className="overview-ear-preview" role="dialog" aria-modal="true" aria-label={t('aiEar:title')}>
          <button className="overview-ear-preview-backdrop" type="button" aria-label={t('common:actions.close')} onClick={() => setEarPreviewOpen(false)} />
          <div className="overview-ear-preview-panel">
            <button className="overview-ear-preview-close" type="button" onClick={() => setEarPreviewOpen(false)}>×</button>
            <img src="/viktkollen-ai-ear-home.webp" alt="" />
            <button className="overview-ear-preview-open" type="button" onClick={() => {
              setEarPreviewOpen(false)
              setBodyScanOpen(false)
              setSmartCameraInitialMode('ai-ear')
              setSmartCameraOpen(true)
            }}>{t('aiEar:title')}</button>
          </div>
        </div>
      )}
      {smartCameraOpen && isFeatureEnabled('smartCamera', flags) && (
        <SmartCameraStage
          adapters={{
            onOpenBodyScan: () => {
              setSmartCameraOpen(false)
              setSmartCameraInitialMode('')
              setBodyCaptureOpen(true)
            },
            onOpenFoodScan: () => {
              setSmartCameraOpen(false)
              setSmartCameraInitialMode('')
              onScanFood?.()
            },
            initialNaturePhoto: naturePhoto,
            // Learn more in Nature scan: open the existing Privacy policy in Settings.
            onOpenPrivacyPolicy: () => {
              setNaturePhoto(null)
              setSmartCameraOpen(false)
              setSmartCameraInitialMode('')
              window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}#privacy-policy`)
              onNavigateSection?.('more', 'privacy-policy')
            },
            weather,
          }}
          featureFlags={flags}
          isAdmin={isAdmin}
          initialMode={smartCameraInitialMode}
          isMicrophoneActive={Boolean(isVoiceConversationActive) && !isVoiceMuted}
          voiceBar={(
            <BodyAvatarTalkBar
              chatInput={chatInput}
              isAiSpeaking={isAiSpeaking}
              isListening={isListening}
              isVoiceConversationActive={isVoiceConversationActive}
              isVoiceMuted={isVoiceMuted}
              showText={false}
              voiceStatus={voiceStatus}
              onChatInputChange={onChatInputChange}
              onSendChatMessage={onSendChatMessage}
              onStartVoiceInput={onStartVoiceInput}
              onStopAiVoiceResponse={onStopAiVoiceResponse}
              onToggleVoiceMute={onToggleVoiceMute}
            />
          )}
          onClose={() => {
            setNaturePhoto(null)
            setSmartCameraOpen(false)
            setSmartCameraInitialMode('')
          }}
          onSurfaceChange={onAvatarSurfaceChange}
          onVoiceCleanup={onVoiceCleanup}
        />
      )}
      {coachOpen && (
        <OverviewCoachStage
          advice={coachAdvice}
          onClose={() => setCoachOpen(false)}
          onOpenCoach={() => {
            setCoachOpen(false)
            if (onNavigateSection) onNavigateSection('coach', 'chat')
            else scrollToTarget('chat')
          }}
          proteinGoal={proteinGoal}
          proteinToday={proteinToday}
        />
      )}
      {socialOpen && socialUiEnabled && (
        <SocialStage
          enabled
          initialConversationId={socialConversationId}
          initialView={socialView}
          isAuthenticated={isAuthenticated}
          liveEnabled={socialLiveEnabled}
          onClose={() => setSocialOpen(false)}
        />
      )}

      {isAdmin && (
        <section className="overview-more-section home-last-content" aria-labelledby="overview-more-title">
          <h2 id="overview-more-title">{t('home:moreForToday')}</h2>
          <CollapsibleDashboardSection id="meal-planner" title={t('home:mealPlanTitle')}>
            <SubscriptionGate feature="mealCalendar">
            <DailyMealPlannerCard
          date={selectedDate}
          meals={meals}
          nutritionGoals={nutritionGoals}
            />
            </SubscriptionGate>
          </CollapsibleDashboardSection>
          <CollapsibleDashboardSection id="weekly-progress" title={t('home:last7Days')}>
            <WeeklyProgressSection
              checkIn={checkIn}
              foods={foods}
              healthSnapshot={healthSnapshot}
              meals={meals}
              nutritionGoals={nutritionGoals}
              selectedDate={selectedDate}
            />
          </CollapsibleDashboardSection>
          <CollapsibleDashboardSection id="achievements" title={t('home:achievementsTitle')}>
            <AchievementPreviewCard
              adaptiveCoachFeedback={adaptiveCoachFeedback}
              analysisDate={selectedDate}
              checkIn={checkIn}
              goalsHabits={goalsHabits}
              healthSnapshot={healthSnapshot}
              meals={meals}
              nutritionGoals={nutritionGoals}
              profile={profile}
              reminderState={reminderState}
              weights={weights}
            />
          </CollapsibleDashboardSection>
          <CollapsibleDashboardSection id="health-prediction" title={t('home:healthPredictionTitle')}>
            <HealthPredictionCard
              adaptiveCoachFeedback={adaptiveCoachFeedback}
              analysisDate={selectedDate}
              checkIn={checkIn}
              foods={foods}
              goalsHabits={goalsHabits}
              healthSnapshot={healthSnapshot}
              meals={meals}
              nutritionGoals={nutritionGoals}
              profile={profile}
              reminderState={reminderState}
              weights={weights}
            />
          </CollapsibleDashboardSection>
        </section>
      )}
    </div>
  )
}

export default memo(OverviewDashboard)

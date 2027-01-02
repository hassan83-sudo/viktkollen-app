import './NutritionScannerAnalysisStatus.css'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useAppUpdateBlock } from '../services/appUpdateGate.js'
import { currentCameraEpoch, isCameraSurfaceVisible, prepareNativeCapture, releaseCameraStream, releaseVideoElement, retainCameraStream } from '../features/shared/camera/cameraLifecycle.js'
import { openNativeCamera, usesNativeCamera } from '../native/nativeCamera.js'
import { createPortal } from 'react-dom'
import { getFoodEmoji } from '../services/nutrition/foodEmoji.js'
import { useTranslation } from 'react-i18next'
import {
  commitPhotoAnalysisMeal,
  createPhotoAnalysisReviewDraft,
  detectPhotoMealDuplicate,
  validatePhotoAnalysisReviewDraft,
} from '../services/nutritionPhotoAnalysis.js'
import {
  preprocessNutritionPhoto,
  revokeNutritionPhotoObjectUrl,
  validateNutritionPhotoFile,
} from '../services/nutritionPhotoPreprocessing.js'
import {
  createAnalysisController,
  getNutritionImagePayloadSnapshot,
  getNutritionAnalysisBlocker,
  shouldIgnoreEmptyNutritionImageSelection,
} from '../services/nutritionScannerFlow.js'
import { createLocalNutritionPhotoEstimate } from '../services/nutritionPhotoLocalAnalysis.js'
import {
  grantNutritionRemoteConsent,
  readNutritionRemoteConsent,
  revokeNutritionRemoteConsent,
} from '../services/nutritionRemoteConsent.js'
import {
  getNutritionConsentPromptStorageKey,
  hasPendingHomeFoodScanFile,
  readNutritionConsentPromptPreference,
  subscribePendingHomeFoodScanFile,
  takePendingHomeFoodScanFile,
} from '../services/nutritionScanHomeCapture.js'
import {
  createAnalysisApprovalKey,
  createOneShotAnalysisApproval,
} from '../services/security/oneShotAnalysisApproval.js'
import {
  applyPhotoIngredientDatabaseSuggestion,
  applyPhotoIngredientPatch,
  buildPhotoIngredientMatchSummary,
  buildPhotoIngredientMatchStatusCounts,
} from '../services/nutritionPhotoIngredientMatching.js'
import {
  getNutritionPhotoFoodDisplayName,
} from '../services/nutritionPhotoDisplay.js'
import { toEarlyIngredientViews } from '../services/nutritionPhotoStreamingIngredients.js'
import { getCurrentTimeString, getTodayDateString, mealTypes } from '../services/nutritionService.js'
import { buildRemotePhotoIngredientMatchSummary } from '../services/nutritionFoodBank.js'
import { safeLogger } from '../services/safeLogger.js'
import { getAccessibilityScrollBehavior } from '../services/accessibilityDocumentScope.js'

const dataSourceKeys = {
  aiEstimate: 'scanner.dataSources.aiEstimate',
  barcode: 'scanner.dataSources.barcode',
  databaseDerived: 'scanner.dataSources.databaseDerived',
  manual: 'scanner.dataSources.manual',
  nutritionDatabase: 'scanner.dataSources.nutritionDatabase',
}

const confidenceKeys = {
  high: 'scanner.confidence.high',
  insufficient: 'scanner.confidence.insufficient',
  low: 'scanner.confidence.low',
  medium: 'scanner.confidence.medium',
}

const imageQualityKeys = {
  excellent: 'scanner.imageQuality.excellent',
  good: 'scanner.imageQuality.good',
  poor: 'scanner.imageQuality.poor',
  screen: 'scanner.imageQuality.screen',
  usable: 'scanner.imageQuality.usable',
}

const cookingMethodKeys = {
  baked: 'scanner.cookingMethods.baked',
  boiled: 'scanner.cookingMethods.boiled',
  breaded: 'scanner.cookingMethods.breaded',
  fried: 'scanner.cookingMethods.fried',
  grilled: 'scanner.cookingMethods.grilled',
  raw: 'scanner.cookingMethods.raw',
  roasted: 'scanner.cookingMethods.roasted',
  steamed: 'scanner.cookingMethods.steamed',
}

const componentCategoryKeys = {
  carbohydrate: 'scanner.categories.carbohydrate',
  fat: 'scanner.categories.fat',
  protein: 'scanner.categories.protein',
  sauce: 'scanner.categories.sauce',
  unknown: 'scanner.categories.unknown',
  vegetables: 'scanner.categories.vegetables',
}

const macroShortKeys = {
  calories: 'scanner.macros.kcal',
  carbsG: 'scanner.macros.carbsShort',
  fatG: 'scanner.macros.fatShort',
  fiberG: 'scanner.macros.fiber',
  proteinG: 'scanner.macros.proteinShort',
}

function safeArray(value) {
  return Array.isArray(value) ? value.filter(Boolean) : []
}

function numericPatch(value) {
  return value === '' ? '' : Number(value)
}

function dataSourceLabel(source, t) {
  return t(dataSourceKeys[source] || dataSourceKeys.aiEstimate)
}

function providerBadgeLabel(type, t) {
  return type === 'remote' ? t('scanner.provider.remote') : t('scanner.provider.local')
}

function confidenceLabel(level, t) {
  return t(confidenceKeys[level] || confidenceKeys.low)
}

function imageQualityLabel(level, t) {
  return t(imageQualityKeys[level] || confidenceKeys[level] || confidenceKeys.low)
}

function cookingMethodLabel(method, t) {
  return cookingMethodKeys[method] ? t(cookingMethodKeys[method]) : method
}

function componentCategoryLabel(category, t) {
  return t(componentCategoryKeys[category] || 'scanner.categories.fallback')
}

function macroLabel(field, t) {
  return macroShortKeys[field] ? t(macroShortKeys[field]) : field
}

function nutritionRangeLabel(range, unit, t) {
  if (!range) return t('scanner.missing')
  const decimals = unit === 'kcal' ? 0 : 1
  return `${Number(range.min).toFixed(decimals)}-${Number(range.max).toFixed(decimals)} ${unit}`
}

function nutritionMidpointLabel(value, unit, t) {
  if (!Number.isFinite(Number(value))) return t('scanner.missing')
  const decimals = unit === 'kcal' ? 0 : 1
  return `${Number(value).toFixed(decimals)} ${unit}`
}

function componentSummaryLine(component = {}, t, locale) {
  const category = componentCategoryLabel(component.category, t).toLocaleLowerCase(locale || 'sv-SE')
  const confidence = confidenceLabel(component.confidence, t)
  const alternatives = safeArray(component.alternatives)
  const reason = String(component.uncertainty?.reason || '').trim()
  const portionConfidence = component.portionEstimate?.confidence
  if (alternatives.length) {
    return t('scanner.component.summaryNeedsReview', { confidence, category })
  }
  if (reason && !isGenericUncertaintyText(reason)) {
    return t('scanner.component.summaryWithReason', { confidence, category, reason })
  }
  if (['low', 'insufficient'].includes(portionConfidence)) {
    return t('scanner.component.summaryPortionEstimated', { confidence, category })
  }
  return t('scanner.component.summaryBasic', { confidence, category })
}

function componentNutritionSummary(component = {}, t) {
  const nutrition = component.nutritionEstimate || {}
  return ['calories', 'proteinG', 'carbsG', 'fatG']
    .map((field) => {
      const unit = field === 'calories' ? 'kcal' : 'g'
      const range = nutrition[field]
      return range
        ? t('scanner.component.macroRange', {
          macro: macroLabel(field, t),
          range: nutritionRangeLabel(range, unit, t),
        })
        : ''
    })
    .filter(Boolean)
    .join(' · ')
}

function debugValueLabel(value) {
  if (value === true) return 'yes'
  if (value === false) return 'no'
  if (value === null || value === undefined || value === '') return '-'
  return String(value).slice(0, 160)
}

function createScannerRemoteDebug(overrides = {}) {
  return {
    apiErrorCode: '',
    apiErrorMessage: '',
    authPresent: '',
    clientAttemptId: '',
    consentPresent: false,
    duplicateAttemptBlocked: false,
    fallbackReason: '',
    fallbackUsed: false,
    finalProviderType: '',
    normalizationSucceeded: false,
    analysisInputPresent: false,
    imageSelected: false,
    previewPresent: false,
    processedImagePresent: false,
    providerAttempted: false,
    providerSucceeded: false,
    requestedMode: 'remote',
    requestStarted: false,
    requestUrl: '/api/nutrition-photo-analysis',
    responseContentType: '',
    responseOk: false,
    responseStatus: '',
    ...overrides,
  }
}

function createScannerImageDebugState(payload = null) {
  return {
    analysisInputPresent: Boolean(payload?.processedBlob),
    imageSelected: Boolean(payload?.imageMetadata || payload?.previewUrl),
    previewPresent: Boolean(payload?.previewUrl),
    processedImagePresent: Boolean(payload?.processedBlob),
  }
}


function componentPortionLabel(component, t) {
  const portion = component?.portionEstimate
  if (!portion || portion.gramsMin === null || portion.gramsMax === null) return t('scanner.amountUncertain')
  const midpoint = Math.round((portion.gramsMin + portion.gramsMax) / 2)

  return t('scanner.portionApproxMid', {
    mid: midpoint,
    min: portion.gramsMin,
    max: portion.gramsMax,
  })
}

function isGenericUncertaintyText(value = '') {
  return /komponenten kan vara osäker|component may be uncertain|kan vara osäker/i.test(String(value || ''))
}

function getConcreteComponentUncertainties(component = {}, t) {
  const displayName = getNutritionPhotoFoodDisplayName(component.name)
  const items = []
  const alternatives = safeArray(component.alternatives).map(getNutritionPhotoFoodDisplayName)
  const confidence = String(component.confidence || '')
  const reason = String(component.uncertainty?.reason || '').trim()
  const portionConfidence = component.portionEstimate?.confidence

  if (alternatives.length) {
    items.push(t('scanner.uncertainties.exactTypeUncertain', {
      name: displayName,
      alternatives: alternatives.join(', '),
    }))
  }
  if (reason && !isGenericUncertaintyText(reason)) {
    items.push(t('scanner.uncertainties.namedReason', { name: displayName, reason }))
  }
  if (['low', 'insufficient'].includes(confidence)) {
    items.push(t('scanner.uncertainties.lowConfidence', { name: displayName }))
  }
  if (confidence === 'medium' && !alternatives.length && !reason) {
    items.push(t('scanner.uncertainties.mediumConfidence', { name: displayName }))
  }
  if (['low', 'insufficient'].includes(portionConfidence)) {
    items.push(t('scanner.uncertainties.portionEstimate', { name: displayName }))
  }
  if (component.category === 'sauce' && !alternatives.length && !reason) {
    items.push(t('scanner.uncertainties.sauceNeedsReview', { name: displayName }))
  }

  return items
}

function calculateIngredientTotals(items = []) {
  return safeArray(items)
    .filter((item) => item.selected !== false)
    .reduce((totals, item) => ({
      calories: Number((totals.calories + (Number(item.calories) || 0)).toFixed(1)),
      carbs: Number((totals.carbs + (Number(item.carbohydrates) || 0)).toFixed(1)),
      fat: Number((totals.fat + (Number(item.fat) || 0)).toFixed(1)),
      protein: Number((totals.protein + (Number(item.protein) || 0)).toFixed(1)),
    }), { calories: 0, carbs: 0, fat: 0, protein: 0 })
}

function ingredientFieldLabel(field, t) {
  if (field === 'calories') return t('scanner.macros.kcal')
  if (field === 'carbohydrates') return t('scanner.macros.carbohydrates')
  if (field === 'fat') return t('scanner.macros.fatShort')
  if (field === 'protein') return t('scanner.macros.proteinShort')
  return field
}

function reviewMacroLabel(field, t) {
  if (field === 'calories') return t('scanner.macros.calories')
  if (field === 'carbs') return t('scanner.macros.carbs')
  if (field === 'protein') return t('scanner.macros.protein')
  return t('scanner.macros.fat')
}

const ingredientCheckKeys = new Set(['energy_recomputed', 'energy_unusual', 'macros_scaled', 'portion_capped', 'portion_typical'])

function IngredientEditor({ disabled, item, match, onApplySuggestion, onChange, onRemove }) {
  const { t } = useTranslation(['nutrition', 'common'])

  return (
    <li className="scanner-ingredient-edit-item">
      <details>
        <summary>
          <span>
            <strong>{getNutritionPhotoFoodDisplayName(item.name)}</strong>
            <small>
              {/* AI:ns gram är en uppskattning: visa intervallet tills användaren angett mängden. */}
              {item.amountRange && !item.userEdited
                ? t('scanner.ingredient.summaryLineRange', {
                  confidence: confidenceLabel(item.confidence, t),
                  max: item.amountRange[1],
                  min: item.amountRange[0],
                  unit: item.unit || 'g',
                })
                : t('scanner.ingredient.summaryLine', {
                  amount: item.estimatedAmount || t('scanner.amountUncertain'),
                  unit: item.unit || 'g',
                  confidence: confidenceLabel(item.confidence, t),
                })}
            </small>
          </span>
          <span>{dataSourceLabel(item.dataSource, t)}</span>
        </summary>
        <div className="scanner-ingredient-edit-grid">
          <label>
            <span>{t('scanner.ingredient.name')}</span>
            <input
              disabled={disabled}
              value={item.name}
              onChange={(event) => onChange(item.id, { name: event.target.value, userEdited: true })}
            />
          </label>
          <label>
            <span>{t('scanner.ingredient.amount')}</span>
            <input
              disabled={disabled}
              inputMode="decimal"
              value={item.estimatedAmount ?? ''}
              onChange={(event) => onChange(item.id, { estimatedAmount: numericPatch(event.target.value), userEdited: true })}
            />
          </label>
          <label>
            <span>{t('scanner.ingredient.unit')}</span>
            <input
              disabled={disabled}
              value={item.unit}
              onChange={(event) => onChange(item.id, { unit: event.target.value, userEdited: true })}
            />
          </label>
          {['calories', 'protein', 'carbohydrates', 'fat'].map((field) => (
            <label key={field}>
              <span>{ingredientFieldLabel(field, t)}</span>
              <input
                disabled={disabled}
                inputMode="decimal"
                value={item[field] ?? ''}
                onChange={(event) => onChange(item.id, { [field]: numericPatch(event.target.value), userEdited: true })}
              />
            </label>
          ))}
          <label>
            <span>{t('scanner.ingredient.uncertain')}</span>
            <input
              checked={item.uncertain === true}
              disabled={disabled}
              type="checkbox"
              onChange={(event) => onChange(item.id, { uncertain: event.target.checked, userEdited: true })}
            />
          </label>
        </div>
        <p className="estimate-note">
          {t('scanner.ingredient.dataSourceNote', {
            source: dataSourceLabel(item.dataSource, t),
            confidence: confidenceLabel(item.confidence, t),
          })}
        </p>
        {item.sourceFood?.name && item.dataSource !== 'manual' && (
          <p className="estimate-note">{t('scanner.ingredient.sourceFood', { name: item.sourceFood.name })}</p>
        )}
        {item.dataSource === 'aiEstimate' && (
          <p className="estimate-note">{t('scanner.ingredient.aiFallback')}</p>
        )}
        {!item.userEdited && safeArray(item.checks).filter((check) => ingredientCheckKeys.has(check)).map((check) => (
          <p className="estimate-note" key={check}>{t(`scanner.ingredient.checks.${check}`)}</p>
        ))}
        {/* Säker träff från servern (Livsmedelsverket) ersätts inte av klientens enklare namnmatchning. */}
        {!item.sourceFood && (match?.status === 'exactMatch' || match?.status === 'normalizedMatch') ? (
          <button disabled={disabled || item.userEdited} type="button" onClick={() => onApplySuggestion(item.id, match.matchedFood)}>
            {t('scanner.ingredient.useDatabase', { name: match.matchedFood.name })}
          </button>
        ) : null}
        {!item.sourceFood && match?.status === 'multipleMatches' && (
          <small>{t('scanner.ingredient.multipleMatches')}</small>
        )}
        {!item.sourceFood && match?.status === 'noMatch' && (
          <small>{t('scanner.ingredient.noMatch')}</small>
        )}
        <button disabled={disabled} type="button" onClick={() => onRemove(item.id)}>{t('common:remove')}</button>
      </details>
    </li>
  )
}

function ScannerAnalyzingStatus({ earlyIngredients = [], focused = false }) {
  const { t } = useTranslation('nutrition')
  const [progress, setProgress] = useState(0)
  const [ingredientIndex, setIngredientIndex] = useState(0)
  const identified = Array.isArray(earlyIngredients) ? earlyIngredients.filter((row) => row?.name) : []

  useEffect(() => {
    const startedAt = Date.now()
    const timer = window.setInterval(() => {
      const elapsed = Date.now() - startedAt
      const estimated = elapsed < 10000
        ? Math.floor(93 * elapsed / 10000)
        : Math.min(99, 93 + Math.floor((elapsed - 10000) / 900))
      setProgress((current) => Math.max(current, estimated))
    }, 120)
    return () => window.clearInterval(timer)
  }, [])

  useEffect(() => {
    setIngredientIndex(0)
    if (identified.length <= 1) return undefined
    const timer = window.setInterval(() => {
      setIngredientIndex((current) => (current + 1) % identified.length)
    }, 1600)
    return () => window.clearInterval(timer)
  }, [identified.length])

  const activeIngredient = identified.length
    ? identified[Math.min(ingredientIndex, identified.length - 1)]
    : null

  if (focused) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '16px', width: '100%' }}>
        <div role="progressbar" aria-label={t('scanProgress', { progress })} aria-valuenow={progress} aria-valuemin={0} aria-valuemax={100} style={{ position: 'relative', width: 'clamp(108px, 20dvh, 160px)', aspectRatio: '1', flexShrink: 0 }}>
        <svg viewBox="0 0 120 120" aria-hidden="true" style={{ width: '100%', height: '100%', transform: 'rotate(-90deg)' }}>
          <defs><linearGradient id="food-analysis-progress-gradient"><stop stopColor="#25e6d5" /><stop offset="1" stopColor="#8b42ff" /></linearGradient></defs>
          <circle cx="60" cy="60" r="54" fill="none" stroke="#1b324a" strokeWidth="5" />
          <circle cx="60" cy="60" r="54" fill="none" stroke="url(#food-analysis-progress-gradient)" strokeWidth="5" strokeLinecap="round" pathLength="100" strokeDasharray={`${progress} 100`} />
        </svg>
        <span style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', color: '#fff', fontSize: 'clamp(28px, 5dvh, 40px)', fontVariantNumeric: 'tabular-nums' }}>{progress} %</span>
        </div>
        <p style={{ margin: 0, color: 'rgba(255,255,255,0.85)', fontSize: '14px', textAlign: 'center' }}>{t('scanner.durationHint')}</p>
        <div aria-live="polite" aria-label={t('scanner.earlyIngredientsLabel')} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '8px', minHeight: '104px', justifyContent: 'center' }}>
          {activeIngredient ? (
            <>
              <span aria-hidden="true" style={{ fontSize: 'clamp(42px, 8dvh, 64px)', lineHeight: 1, transition: 'opacity 180ms ease' }}>{activeIngredient.illustration}</span>
              <span style={{ color: '#fff', fontSize: '14px', textAlign: 'center' }}>{activeIngredient.name}</span>
            </>
          ) : (
            <span style={{ color: 'rgba(255,255,255,0.82)', fontSize: '14px', textAlign: 'center', maxWidth: '16rem' }}>{t('scanner.waitingForIngredients')}</span>
          )}
        </div>
      </div>
    )
  }

  return (
    <div className="scanner-analysis-status">
      <span className="scanner-analysis-spinner" aria-hidden="true" />
      <div className="scanner-analysis-status-content">
        <div className="scanner-analysis-status-heading">
          <strong>{t('scanner.analyzing').replace(/[….]+$/, '')}</strong>
          <span>{progress} %</span>
        </div>
        <div className="scanner-analysis-track" role="progressbar" aria-label={t('scanProgress', { progress })} aria-valuenow={progress} aria-valuemin={0} aria-valuemax={100}>
          <span style={{ width: `${progress}%` }} />
        </div>
        <p>{t('analysisProgressHint')}</p>
      </div>
    </div>
  )
}

function NutritionScannerV2({
  analysisDate,
  initialRemoteDebug = null,
  meals = [],
  onClose,
  onMealSaved,
  onMealsChange,
  selectedMealDate,
  userId = 'local-user',
}) {
  const { t, i18n } = useTranslation(['nutrition', 'common'])
  const headingRef = useRef(null)
  const scannerSectionRef = useRef(null)
  const fileInputRef = useRef(null)
  const cameraInputRef = useRef(null)
  const reviewRef = useRef(null)
  const photoPreviewRef = useRef(null)
  const analysisOverlayRef = useRef(null)
  const liveCameraVideoRef = useRef(null)
  const liveCameraStreamRef = useRef(null)
  // iPhones egen kamera (filinmatningen) och förhandsvisningen ska aldrig ha
  // kameran samtidigt. Medan den egna kameran är öppen startas ingen förhandsvisning.
  const liveCameraControlsRef = useRef(null)
  const nativeCameraOpenRef = useRef(false)
  // En bild tagen med telefonens kamera från Hem håller på att tas emot; starta
  // då ingen förhandsvisning av kameran under tiden.
  const homeCaptureInProgressRef = useRef(hasPendingHomeFoodScanFile(userId))
  // Keep this synchronous guard through preprocessing and effect replays.
  const selectedPhotoRef = useRef(hasPendingHomeFoodScanFile(userId))
  const currentImageRef = useRef(null)
  const imagePayloadRef = useRef(null)
  const imagePayloadOwnerRef = useRef(userId)
  const autoAnalyzedPayloadRef = useRef(null)
  const autoAnalyzeRef = useRef(null)
  const activeAnalysisControllerRef = useRef(null)
  const remoteAnalysisApprovalRef = useRef(createOneShotAnalysisApproval())
  const analysisInFlightRef = useRef(false)
  const lastAnalysisActionRef = useRef(0)
  const [status, setStatus] = useState(() => t('scanner.status.idle'))
  const [error, setError] = useState('')
  const [fileName, setFileName] = useState('')
  const [previewUrl, setPreviewUrl] = useState('')
  const [imagePayload, setImagePayload] = useState(null)
  const [analysis, setAnalysis] = useState(null)
  const [reviewDraft, setReviewDraft] = useState(null)
  const [isAnalyzing, setIsAnalyzing] = useState(false)
  const [earlyIngredients, setEarlyIngredients] = useState([])
  const [isSaving, setIsSaving] = useState(false)
  const [savedMealId, setSavedMealId] = useState('')
  const [allowDuplicate, setAllowDuplicate] = useState(false)
  const [remoteDebug, setRemoteDebug] = useState(() => import.meta.env.DEV && initialRemoteDebug
    ? createScannerRemoteDebug(initialRemoteDebug)
    : null)
  const [remoteConsentDraft, setRemoteConsentDraft] = useState({ checked: false, userId })
  const [storedRemoteConsent, setStoredRemoteConsent] = useState(() => ({
    consent: readNutritionRemoteConsent(userId),
    userId,
  }))
  const [isOnline, setIsOnline] = useState(() => typeof navigator === 'undefined' ? true : navigator.onLine !== false)
  const [liveCameraActive, setLiveCameraActive] = useState(false)
  const consentInfoStorageKey = getNutritionConsentPromptStorageKey(userId)
  const [consentInfoPreference, setConsentInfoPreference] = useState(() => ({
    userId,
    value: readNutritionConsentPromptPreference(userId),
  }))
  // MealLogger can retain the scanner while the signed-in user changes.
  // Never apply another user's stored preference to the current user.
  const consentInfoDisplay = consentInfoPreference.userId === userId
    ? consentInfoPreference.value
    : readNutritionConsentPromptPreference(userId)
  const canUseLiveCamera = typeof window !== 'undefined' && window.isSecureContext && Boolean(navigator.mediaDevices?.getUserMedia)
  const today = analysisDate || selectedMealDate || getTodayDateString()
  const remoteConsentRecord = storedRemoteConsent.userId === userId
    ? storedRemoteConsent.consent
    : readNutritionRemoteConsent(userId)
  const remoteConsent = remoteConsentDraft.userId === userId ? remoteConsentDraft.checked : false
  // Valet att inte bli tillfrågad igen gäller bara så länge ett giltigt sparat samtycke finns.
  // Återkallas samtycket visas frågan igen och kräver nytt godkännande.
  const skipConsentPrompt = consentInfoDisplay === 'never' && remoteConsentRecord.granted === true
  const resolveActiveImagePayload = () => getNutritionImagePayloadSnapshot(imagePayloadRef.current || imagePayload, currentImageRef.current)
  const mealTypeLabel = (type) => t(`scanner.mealTypes.${type}`, { defaultValue: type })

  function getRemoteAnalysisApprovalKey(payload = resolveActiveImagePayload()) {
    return createAnalysisApprovalKey([
      {
        label: 'nutrition-photo',
        previewUrl: payload?.previewUrl,
        source: payload?.processedBlob,
      },
    ])
  }

  function clearRemoteAnalysisApproval() {
    remoteAnalysisApprovalRef.current.clear()
    setRemoteConsentDraft({ checked: false, userId })
  }

  const scheduleResultScroll = useCallback(() => {
    const target = reviewRef.current
    if (!target || typeof window === 'undefined' || typeof document === 'undefined') return
    const behavior = getAccessibilityScrollBehavior()

    // Scroll only once: scrollIntoView followed by window.scrollTo caused
    // competing movements when the analysis result first appeared.
    const nav = document.querySelector('.bottom-nav')
    if (typeof window.scrollTo !== 'function' || !nav || !Number.isFinite(target.getBoundingClientRect?.().top)) return
    if (typeof window.scrollY !== 'number') return

    const targetY = Math.max(
      0,
      window.scrollY + target.getBoundingClientRect().top - 16,
    )
    const maxY = Math.max(
      0,
      (document.documentElement?.scrollHeight || document.body?.scrollHeight || targetY) - (window.innerHeight || 0),
    )
    const clampedY = Math.min(maxY, targetY)

    try {
      window.scrollTo({ top: clampedY, behavior })
    } catch {
      window.scrollTo(0, clampedY)
    }
  }, [])

  function handleAnalysisAction(providerType, event) {
    const activeImagePayload = resolveActiveImagePayload()
    const now = typeof performance !== 'undefined' && Number.isFinite(performance.now())
      ? performance.now()
      : Date.now()

    if (now - lastAnalysisActionRef.current < 420) return
    lastAnalysisActionRef.current = now

    logAnalysisDiagnostic('button-handler-entered', {
      eventType: event?.type || 'unknown',
      photoReady: Boolean(activeImagePayload),
      requestedMode: providerType,
    })

    return analyzeImage(providerType, activeImagePayload)
  }

  function clearAnalysisReviewState() {
    setAnalysis(null)
    setReviewDraft(null)
    setSavedMealId('')
    setAllowDuplicate(false)
    setEarlyIngredients([])
  }

  function updateRemoteDebug(patch) {
    if (!import.meta.env.DEV) return
    setRemoteDebug((current) => createScannerRemoteDebug({
      ...(current || {}),
      ...patch,
    }))
  }

  function logAnalysisDiagnostic(eventName, details = {}) {
    if (!import.meta.env.DEV) return
    safeLogger.info('Nutrition Scanner analysis flow', {
      event: eventName,
      ...details,
    })
  }

  function logCameraDiagnostic(eventName, input = cameraInputRef.current, extra = {}) {
    if (!import.meta.env.DEV) return
    safeLogger.info('Nutrition Scanner camera flow', {
      event: eventName,
      inputAccept: input?.accept || '',
      inputCapture: input?.getAttribute?.('capture') || '',
      inputDisabled: input?.disabled === true,
      inputExists: Boolean(input),
      inputType: input?.type || '',
      selectedFiles: input?.files?.length ? 'present' : 'none',
      ...extra,
    })
  }

  function handleCameraInputClick(event) {
    const input = event.currentTarget
    if (usesNativeCamera()) {
      // Installed iOS app: the native camera (src/native/nativeCamera.js)
      // takes the photo instead of the WebKit file picker.
      event.preventDefault()
      openFoodNativeCamera()
      return
    }
    logCameraDiagnostic('camera native input click', input)
    nativeCameraOpenRef.current = true
    liveCameraControlsRef.current?.stop()
    prepareNativeCapture(input)
  }

  const foodNativeCaptureRef = useRef(null)
  useEffect(() => () => foodNativeCaptureRef.current?.cleanup(), [])
  function openFoodNativeCamera() {
    nativeCameraOpenRef.current = true
    liveCameraControlsRef.current?.stop()
    foodNativeCaptureRef.current?.cleanup()
    foodNativeCaptureRef.current = openNativeCamera({
      onFile: (file) => {
        nativeCameraOpenRef.current = false
        handleFileChange({ target: { files: [file] } })
      },
      onClose: () => {
        nativeCameraOpenRef.current = false
        liveCameraControlsRef.current?.start()
      },
    })
  }

  function handleCameraInputCancel(event) {
    handleCameraInputEvent(event)
    nativeCameraOpenRef.current = false
    liveCameraControlsRef.current?.start()
  }

  // React kopplar inte onCancel till <input>, så "cancel" (avbruten kamera)
  // lyssnas på direkt på elementet.
  const cameraCancelHandlerRef = useRef(handleCameraInputCancel)
  useEffect(() => {
    cameraCancelHandlerRef.current = handleCameraInputCancel
  })
  useEffect(() => {
    const input = cameraInputRef.current
    if (!input) return undefined
    const onCancel = (event) => cameraCancelHandlerRef.current(event)
    input.addEventListener('cancel', onCancel)
    return () => input.removeEventListener('cancel', onCancel)
  }, [previewUrl])

  function setImagePayloadState(payload) {
    imagePayloadRef.current = payload
    imagePayloadOwnerRef.current = userId
    setImagePayload(payload)
  }

  function clearImageState(clearInputs = false) {
    activeAnalysisControllerRef.current?.abort('explicitAbort')
    activeAnalysisControllerRef.current = null
    clearRemoteAnalysisApproval()
    currentImageRef.current?.revoke?.()
    currentImageRef.current = null
    analysisInFlightRef.current = false
    if (previewUrl) revokeNutritionPhotoObjectUrl(previewUrl)
    setPreviewUrl('')
    setImagePayloadState(null)
    setFileName('')
    if (clearInputs) {
      clearImageInputs()
    }
  }

  function clearImageInputValue(input) {
    if (input) {
      input.value = ''
    }
  }

  function clearImageInputs() {
    clearImageInputValue(fileInputRef.current)
    clearImageInputValue(cameraInputRef.current)
  }

  function handleCameraInputEvent(event) {
    logCameraDiagnostic(`camera native input ${event.type}`, event.currentTarget)
  }

  function handleCameraFileChange(event) {
    logCameraDiagnostic('camera native input change', event.currentTarget)
    nativeCameraOpenRef.current = false
    return handleFileChange(event)
  }

  // Bild som togs med telefonens kamera direkt från Hem när frågan hoppas över.
  const homeCaptureHandlerRef = useRef(null)
  useEffect(() => {
    homeCaptureHandlerRef.current = async () => {
      const file = takePendingHomeFoodScanFile(userId)
      if (!file) {
        homeCaptureInProgressRef.current = false
        return
      }
      homeCaptureInProgressRef.current = true
      try {
        await handleFileChange({ target: { files: [file] } })
      } finally {
        homeCaptureInProgressRef.current = false
        if (!currentImageRef.current) liveCameraControlsRef.current?.start()
      }
    }
  })
  useEffect(() => {
    const consume = () => {
      if (hasPendingHomeFoodScanFile(userId)) homeCaptureHandlerRef.current?.()
    }
    consume()
    return subscribePendingHomeFoodScanFile(consume)
  }, [userId])

  useEffect(() => {
    if (previewUrl || !canUseLiveCamera) return undefined

    let cancelled = false
    let cameraStarting = false
    let session = 0

    function stopLiveCamera() {
      session += 1
      releaseCameraStream(liveCameraStreamRef.current)
      liveCameraStreamRef.current = null
      releaseVideoElement(liveCameraVideoRef.current)
      setLiveCameraActive(false)
    }

    async function startLiveCamera() {
      if (cancelled || selectedPhotoRef.current || currentImageRef.current || cameraStarting || liveCameraStreamRef.current || nativeCameraOpenRef.current || homeCaptureInProgressRef.current || !isCameraSurfaceVisible(scannerSectionRef.current)) return
      const sessionId = session
      const epoch = currentCameraEpoch()
      cameraStarting = true
      try {
        const opened = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' } },
          audio: false,
        })
        if (cancelled || sessionId !== session || document.visibilityState === 'hidden') {
          releaseCameraStream(opened)
          return
        }
        const stream = retainCameraStream(opened, epoch)
        if (!stream || sessionId !== session) {
          releaseCameraStream(opened)
          return
        }
        liveCameraStreamRef.current = stream
        if (liveCameraVideoRef.current) {
          liveCameraVideoRef.current.srcObject = stream
          liveCameraVideoRef.current.play().catch(() => {})
        }
        setLiveCameraActive(true)
      } catch {
        setLiveCameraActive(false)
      } finally {
        cameraStarting = false
      }
    }

    liveCameraControlsRef.current = { start: startLiveCamera, stop: stopLiveCamera }

    const section = scannerSectionRef.current
    const observer = typeof IntersectionObserver === 'function' && section
      ? new IntersectionObserver(([entry]) => {
        if (entry?.isIntersecting && isCameraSurfaceVisible(section)) startLiveCamera()
        else stopLiveCamera()
      }, { threshold: 0.05 })
      : null

    if (observer && section) observer.observe(section)
    else startLiveCamera()

    function handleVisibilityChange() {
      if (document.visibilityState === 'hidden') stopLiveCamera()
    }

    function handlePageHide() {
      stopLiveCamera()
    }

    document.addEventListener('visibilitychange', handleVisibilityChange)
    window.addEventListener('pagehide', handlePageHide)
    window.addEventListener('freeze', handlePageHide)

    return () => {
      cancelled = true
      liveCameraControlsRef.current = null
      observer?.disconnect()
      document.removeEventListener('visibilitychange', handleVisibilityChange)
      window.removeEventListener('pagehide', handlePageHide)
      window.removeEventListener('freeze', handlePageHide)
      stopLiveCamera()
    }
  }, [canUseLiveCamera, previewUrl])

  useEffect(() => {
    headingRef.current?.focus()
    return () => {
      activeAnalysisControllerRef.current?.abort('componentCleanup')
      currentImageRef.current?.revoke?.()
    }
  }, [])

  useAppUpdateBlock('scan', isAnalyzing)

  useEffect(() => {
    if (!isAnalyzing) return undefined
    const overlay = analysisOverlayRef.current
    const previousFocus = document.activeElement
    const previousOverflow = document.body.style.overflow
    const background = [...document.body.children].filter(element => element !== overlay && !element.contains(overlay))
    const previousInert = background.map(element => element.inert)
    background.forEach(element => { element.inert = true })
    document.body.style.overflow = 'hidden'
    overlay?.focus({ preventScroll: true })
    return () => {
      background.forEach((element, index) => { element.inert = previousInert[index] })
      document.body.style.overflow = previousOverflow
      if (previousFocus?.isConnected) previousFocus.focus?.({ preventScroll: true })
    }
  }, [isAnalyzing])

  useEffect(() => {
    function updateOnlineState() {
      setIsOnline(typeof navigator === 'undefined' ? true : navigator.onLine !== false)
    }

    window.addEventListener('online', updateOnlineState)
    window.addEventListener('offline', updateOnlineState)
    return () => {
      window.removeEventListener('online', updateOnlineState)
      window.removeEventListener('offline', updateOnlineState)
    }
  }, [])

  useEffect(() => {
    function onKeyDown(event) {
      if (event.key === 'Escape') handleCancel()
    }

    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  })

  useEffect(() => {
    if (!reviewDraft) return

    window.requestAnimationFrame(() => {
      scheduleResultScroll()
    })
  }, [reviewDraft, scheduleResultScroll])

  const validation = useMemo(
    () => reviewDraft ? validatePhotoAnalysisReviewDraft(reviewDraft) : { errors: {}, ok: false },
    [reviewDraft],
  )
  const duplicate = useMemo(
    () => reviewDraft ? detectPhotoMealDuplicate(reviewDraft, meals) : { status: 'noDuplicate', message: '' },
    [meals, reviewDraft],
  )
  const localIngredientMatches = useMemo(
    () => reviewDraft ? buildPhotoIngredientMatchSummary(reviewDraft.detectedItems) : { counts: {}, matches: [] },
    [reviewDraft],
  )
  const [remoteIngredientMatches, setRemoteIngredientMatches] = useState({ counts: {}, matches: [] })

  useEffect(() => {
    let cancelled = false
    const items = reviewDraft?.detectedItems || []
    if (!items.length || !isOnline) {
      setRemoteIngredientMatches({ counts: {}, matches: [] })
      return () => { cancelled = true }
    }

    buildRemotePhotoIngredientMatchSummary(items)
      .then((summary) => {
        if (!cancelled) setRemoteIngredientMatches(summary)
      })
      .catch(() => {
        if (!cancelled) setRemoteIngredientMatches({ counts: {}, matches: [] })
      })

    return () => { cancelled = true }
  }, [isOnline, reviewDraft])

  const ingredientMatches = useMemo(() => {
    const matches = localIngredientMatches.matches.map((localMatch) => {
      const remoteMatch = remoteIngredientMatches.matches.find((entry) => entry.id === localMatch.id)
      return remoteMatch && remoteMatch.status !== 'noMatch' ? remoteMatch : localMatch
    })
    const counts = matches.reduce((summary, match) => {
      summary[match.status] = (summary[match.status] || 0) + 1
      return summary
    }, { exactMatch: 0, multipleMatches: 0, noMatch: 0, normalizedMatch: 0 })
    return { counts, matches }
  }, [localIngredientMatches, remoteIngredientMatches])

  const ingredientMatchStatusCounts = useMemo(
    () => reviewDraft ? buildPhotoIngredientMatchStatusCounts(reviewDraft.detectedItems, ingredientMatches.matches) : buildPhotoIngredientMatchStatusCounts(),
    [ingredientMatches.matches, reviewDraft],
  )
  const ingredientTotals = useMemo(
    () => reviewDraft ? calculateIngredientTotals(reviewDraft.detectedItems) : { calories: 0, carbs: 0, fat: 0, protein: 0 },
    [reviewDraft],
  )
  const reviewUncertainties = useMemo(() => {
    if (!analysis) return []
    return [
      ...safeArray(analysis.limitations).filter((item) => !isGenericUncertaintyText(item)),
      ...safeArray(analysis.analysisQuality?.limitations).filter((item) => !isGenericUncertaintyText(item)),
      ...safeArray(analysis.warnings).filter((item) => !isGenericUncertaintyText(item)),
      ...safeArray(analysis.uncertainIngredients).map((item) => t('scanner.uncertainties.namedReason', {
        name: getNutritionPhotoFoodDisplayName(item.name),
        reason: item.reason,
      })),
      ...safeArray(analysis.components).flatMap((component) => getConcreteComponentUncertainties(component, t)),
    ].filter(Boolean).filter((item, index, items) => items.indexOf(item) === index).slice(0, 8)
  }, [analysis, t])
  const nutritionDifference = useMemo(() => {
    if (!reviewDraft) return { calories: 0, carbs: 0, fat: 0, protein: 0 }
    return {
      calories: Number(((reviewDraft.nutrition.calories || 0) - ingredientTotals.calories).toFixed(1)),
      carbs: Number(((reviewDraft.nutrition.carbs || 0) - ingredientTotals.carbs).toFixed(1)),
      fat: Number(((reviewDraft.nutrition.fat || 0) - ingredientTotals.fat).toFixed(1)),
      protein: Number(((reviewDraft.nutrition.protein || 0) - ingredientTotals.protein).toFixed(1)),
    }
  }, [ingredientTotals, reviewDraft])
  const remoteDebugRows = useMemo(() => {
    if (!import.meta.env.DEV || !remoteDebug) return []
    return [
      ['requestedMode', remoteDebug.requestedMode],
      ['analysisInputPresent', remoteDebug.analysisInputPresent],
      ['imageSelected', remoteDebug.imageSelected],
      ['previewPresent', remoteDebug.previewPresent],
      ['processedImagePresent', remoteDebug.processedImagePresent],
      ['authPresent', remoteDebug.authPresent],
      ['consentPresent', remoteDebug.consentPresent],
      ['requestStarted', remoteDebug.requestStarted],
      ['requestUrl', remoteDebug.requestUrl],
      ['clientAttemptId', remoteDebug.clientAttemptId],
      ['duplicateAttemptBlocked', remoteDebug.duplicateAttemptBlocked],
      ['responseStatus', remoteDebug.responseStatus],
      ['responseContentType', remoteDebug.responseContentType],
      ['apiErrorCode', remoteDebug.apiErrorCode],
      ['apiErrorMessage', remoteDebug.apiErrorMessage],
      ['abortSource', remoteDebug.abortSource],
      ['clientTimeoutMs', remoteDebug.clientTimeoutMs],
      ['providerAttempted', remoteDebug.providerAttempted],
      ['providerSucceeded', remoteDebug.providerSucceeded],
      ['normalizationSucceeded', remoteDebug.normalizationSucceeded],
      ['finalProviderType', remoteDebug.finalProviderType],
      ['fallbackUsed', remoteDebug.fallbackUsed],
      ['fallbackReason', remoteDebug.fallbackReason],
    ]
  }, [remoteDebug])
  const hasActiveImagePayload = Boolean(resolveActiveImagePayload())

  function clearTemporaryImage() {
    // Saving/removing a photo must not request camera permission again.
    selectedPhotoRef.current = true
    clearImageState(true)
    if (import.meta.env.DEV) setRemoteDebug(null)
  }

  async function handleFileChange(event) {
    const file = event.target.files?.[0]
    if (file) {
      selectedPhotoRef.current = true
      liveCameraControlsRef.current?.stop()
    }
    clearRemoteAnalysisApproval()
    setError('')
    setStatus('')
    setAnalysis(null)
    setReviewDraft(null)
    setSavedMealId('')
    setAllowDuplicate(false)
    if (import.meta.env.DEV) setRemoteDebug(null)

    if (shouldIgnoreEmptyNutritionImageSelection(file, resolveActiveImagePayload())) {
      setStatus(t('scanner.status.stillSelected'))
      return
    }

    const fileValidation = validateNutritionPhotoFile(file)
    if (!fileValidation.ok) {
      clearImageState()
      setError(fileValidation.errors.join(' '))
      return
    }

    clearImageState()
    let result
    try {
      result = await preprocessNutritionPhoto(file)
      if (!result.ok) {
        setError(result.errors.join(' ') || t('scanner.errors.prepareFailed'))
        return
      }
    } catch {
      setError(t('scanner.errors.prepareFailedRetry'))
      return
    }

    if (event?.currentTarget) clearImageInputValue(event.currentTarget)

    currentImageRef.current = result
    setPreviewUrl(result.previewUrl)
    setImagePayloadState({
      imageMetadata: result.metadata,
      processedBlob: result.processedBlob,
      previewUrl: result.previewUrl,
    })
    setFileName(file.name)
    setStatus(t('scanner.status.prepared'))
  }

  // After returning from the iPhone camera, bring the selected photo and
  // Analyze button above the fixed bottom navigation without an extra swipe.
  useEffect(() => {
    if (!previewUrl || typeof window === 'undefined') return undefined
    const scrollToPhoto = () => {
      const target = photoPreviewRef.current
      if (!target) return
      const top = window.scrollY + target.getBoundingClientRect().top - 160
      window.scrollTo({ top: Math.max(0, top), behavior: 'instant' })
    }
    const frame = window.requestAnimationFrame(scrollToPhoto)
    const delayed = window.setTimeout(scrollToPhoto, 260)
    return () => {
      window.cancelAnimationFrame(frame)
      window.clearTimeout(delayed)
    }
  }, [previewUrl])

  // Use the latest consent and account state after photo preparation completes.
  useEffect(() => {
    autoAnalyzeRef.current = () => analyzeImage('remote')
  })

  useEffect(() => {
    if (!imagePayload || imagePayloadOwnerRef.current !== userId
      || autoAnalyzedPayloadRef.current === imagePayload
      || !isOnline || isAnalyzing || analysisInFlightRef.current
      || (!skipConsentPrompt && !remoteConsent)) return

    // Mark before starting: rerenders/effect replays must never charge twice.
    // Failed attempts stay manual retries, rather than starting a retry loop.
    autoAnalyzedPayloadRef.current = imagePayload
    autoAnalyzeRef.current?.()
  }, [imagePayload, isOnline, isAnalyzing, remoteConsent, skipConsentPrompt, userId])

  async function analyzeImage(providerType = 'local', imagePayloadSnapshot = null) {
    const activeImagePayload = imagePayloadSnapshot || resolveActiveImagePayload()
    const imageDebugState = createScannerImageDebugState(activeImagePayload)
    const requestedMode = providerType === 'remote' ? 'remote' : 'local'
    if (analysisInFlightRef.current) {
      if (requestedMode === 'remote') {
        updateRemoteDebug({
          ...imageDebugState,
          consentPresent: remoteAnalysisApprovalRef.current.has(getRemoteAnalysisApprovalKey(activeImagePayload)),
          duplicateAttemptBlocked: true,
          fallbackReason: 'duplicate_attempt_blocked',
          fallbackUsed: false,
          requestedMode,
        })
      }
      logAnalysisDiagnostic('duplicate-analysis-blocked', {
        duplicateAttemptBlocked: true,
        requestedMode,
      })
      return
    }

    const oneShotApproved = requestedMode === 'remote'
      ? remoteAnalysisApprovalRef.current.consume(getRemoteAnalysisApprovalKey(activeImagePayload))
      : false
    // Läs samtycket direkt från lagringen så att ett återkallat samtycke aldrig återanvänds.
    const remoteConsentApprovedForAttempt = requestedMode === 'remote'
      && (oneShotApproved || (consentInfoDisplay === 'never' && readNutritionRemoteConsent(userId).granted === true))
    if (requestedMode === 'remote') {
      setRemoteConsentDraft({ checked: false, userId })
    }
    analysisInFlightRef.current = true
    if (requestedMode === 'remote') {
      updateRemoteDebug({
        authPresent: '',
        ...imageDebugState,
        consentPresent: remoteConsentApprovedForAttempt,
        requestedMode,
        requestStarted: false,
      })
    }
    logAnalysisDiagnostic('analysis-started', {
      blobPresent: Boolean(activeImagePayload?.processedBlob),
      photoReady: Boolean(activeImagePayload),
      requestedMode,
      storedConsent: remoteConsentRecord.granted === true,
    })

    const blocker = getNutritionAnalysisBlocker({
      imagePayload: activeImagePayload,
      isAnalyzing,
      isOnline,
      providerType,
      remoteConsent: remoteConsentApprovedForAttempt,
    })

    if (blocker) {
      if (providerType === 'remote') {
        clearAnalysisReviewState()
        updateRemoteDebug({
          ...imageDebugState,
          apiErrorMessage: blocker,
          consentPresent: remoteConsentApprovedForAttempt,
          fallbackReason: 'ui_blocker',
          fallbackUsed: false,
          requestedMode,
        })
      }
      logAnalysisDiagnostic('analysis-blocked', {
        blockerPresent: true,
        fallbackUsed: false,
        requestedMode,
      })
      setError(blocker)
      setStatus('')
      analysisInFlightRef.current = false
      return
    }

    let controller = null
    clearAnalysisReviewState()
    setIsAnalyzing(true)
    setEarlyIngredients([])
    setError('')
    setStatus(providerType === 'remote' ? t('scanner.status.analyzingRemote') : t('scanner.status.analyzingLocal'))

    try {
      activeAnalysisControllerRef.current?.abort('supersededRequest')
      controller = createAnalysisController()
      activeAnalysisControllerRef.current = controller

      let result
      if (providerType === 'local') {
        logAnalysisDiagnostic('local-estimate-before-call', {
          blobPresent: Boolean(activeImagePayload?.processedBlob),
          fallbackUsed: true,
          requestedMode,
        })
        result = {
          analysis: createLocalNutritionPhotoEstimate({
            imageMetadata: activeImagePayload?.imageMetadata,
            mealType: reviewDraft?.mealType || 'Lunch',
          }, {
            analysisDate: today,
          }),
          ok: true,
          providerType: 'local',
        }
        logAnalysisDiagnostic('local-estimate-after-call', {
          finalProviderType: result.analysis?.provider?.type || 'unknown',
          fallbackUsed: true,
          requestedMode,
        })
      } else {
        if (remoteConsentApprovedForAttempt && !remoteConsentRecord.granted) {
          setStoredRemoteConsent({
            consent: grantNutritionRemoteConsent(userId),
            userId,
          })
        }
        logAnalysisDiagnostic('remote-provider-before-call', {
          authPresent: 'unknown-before-provider',
          blobPresent: Boolean(activeImagePayload?.processedBlob),
          fallbackUsed: false,
          requestedMode,
          requestUrl: '/api/nutrition-photo-analysis',
        })
        updateRemoteDebug({
          ...imageDebugState,
          requestStarted: true,
          requestedMode,
          consentPresent: remoteConsentApprovedForAttempt,
        })
        const { analyzeNutritionPhoto } = await import('../services/nutritionPhotoAnalysisProvider.js')
        result = await analyzeNutritionPhoto({
          imageMetadata: activeImagePayload?.imageMetadata,
          mealType: reviewDraft?.mealType || 'Lunch',
          preprocessedImage: providerType === 'remote' ? activeImagePayload?.processedBlob : null,
        }, {
          analysisDate: today,
          consentApproved: remoteConsentApprovedForAttempt,
          onIngredient: (name) => {
            setEarlyIngredients((current) => toEarlyIngredientViews([
              ...current.map((row) => row.name),
              name,
            ]))
          },
          providerType,
          signal: controller.signal,
        })
        updateRemoteDebug({
          ...(result.debug || {}),
          ...imageDebugState,
          consentPresent: remoteConsentApprovedForAttempt,
          requestedMode,
        })
        logAnalysisDiagnostic('remote-provider-after-call', {
          errorCode: result.errorCode || '',
          fallbackUsed: false,
          finalProviderType: result.analysis?.provider?.type || result.providerType || 'none',
          providerSucceeded: result.ok === true && Boolean(result.analysis),
          requestedMode,
        })
      }

      if (controller.signal.aborted) return
      if (activeAnalysisControllerRef.current === controller) activeAnalysisControllerRef.current = null

      if (!result.analysis) {
        if (providerType === 'remote') {
          updateRemoteDebug({
            ...(result.debug || {}),
            ...imageDebugState,
            apiErrorMessage: result.warning || result.debug?.apiErrorMessage || '',
            consentPresent: remoteConsentApprovedForAttempt,
            fallbackUsed: false,
            requestedMode,
          })
        }
        logAnalysisDiagnostic('analysis-no-result', {
          errorCode: result.errorCode || '',
          fallbackUsed: false,
          finalProviderType: result.providerType || 'none',
          requestedMode,
        })
        setError(result.warning || t('scanner.errors.analysisFailed'))
        setStatus('')
        return
      }

      const finalProviderType = result.analysis.provider?.type || result.providerType || ''
      if (providerType === 'remote' && finalProviderType !== 'remote') {
        updateRemoteDebug({
          ...(result.debug || {}),
          ...imageDebugState,
          consentPresent: remoteConsentApprovedForAttempt,
          fallbackReason: 'non_remote_provider_type',
          fallbackUsed: finalProviderType === 'local',
          finalProviderType,
          requestedMode,
        })
        logAnalysisDiagnostic('remote-result-rejected', {
          fallbackReason: 'non_remote_provider_type',
          fallbackUsed: finalProviderType === 'local',
          finalProviderType,
          requestedMode,
        })
        setError(t('scanner.errors.remoteInvalid'))
        setStatus('')
        return
      }

      setAnalysis(result.analysis)
      setReviewDraft(createPhotoAnalysisReviewDraft(result.analysis, {
        analysisDate: today,
        mealType: 'Lunch',
        time: getCurrentTimeString(),
      }))
      if (providerType === 'remote') {
        updateRemoteDebug({
          ...(result.debug || {}),
          ...imageDebugState,
          consentPresent: remoteConsentApprovedForAttempt,
          fallbackUsed: false,
          finalProviderType,
          normalizationSucceeded: true,
          providerSucceeded: true,
          requestedMode,
        })
      }
      logAnalysisDiagnostic('review-state-set', {
        fallbackUsed: finalProviderType === 'local',
        finalProviderType,
        normalizationSucceeded: true,
        requestedMode,
      })
      setStatus(result.warning || t('scanner.status.reviewReady'))
    } catch {
      if (!controller?.signal?.aborted) {
        if (providerType === 'remote') {
          updateRemoteDebug({
            apiErrorMessage: t('scanner.errors.analysisStartFailedShort'),
            ...imageDebugState,
            consentPresent: remoteConsentApprovedForAttempt,
            fallbackReason: 'ui_exception',
            fallbackUsed: false,
            requestedMode,
          })
        }
        logAnalysisDiagnostic('analysis-exception', {
          fallbackUsed: false,
          requestedMode,
        })
        setError(t('scanner.errors.analysisStartFailed'))
        setStatus('')
      }
    } finally {
      if (activeAnalysisControllerRef.current === controller) activeAnalysisControllerRef.current = null
      analysisInFlightRef.current = false
      setIsAnalyzing(false)
    }
  }

  function updateReview(patch) {
    setReviewDraft((current) => current ? {
      ...current,
      ...patch,
      userEdited: true,
    } : current)
    setStatus('')
    setError('')
  }

  function updateNutrition(field, value) {
    updateReview({
      nutrition: {
        ...reviewDraft.nutrition,
        [field]: numericPatch(value),
      },
      nutritionProvenance: 'user_confirmed',
    })
  }

  // Måltidens summa följer ingredienserna tills användaren själv bekräftat egna totaler.
  function withIngredientTotals(detectedItems) {
    if (reviewDraft.nutritionProvenance === 'user_confirmed') return { detectedItems }
    return { detectedItems, nutrition: { ...reviewDraft.nutrition, ...calculateIngredientTotals(detectedItems) } }
  }

  function updateIngredient(id, patch) {
    updateReview(withIngredientTotals(
      reviewDraft.detectedItems.map((item) => item.id === id ? applyPhotoIngredientPatch(item, patch) : item),
    ))
  }

  function applyDatabaseSuggestion(id, suggestion) {
    updateReview(withIngredientTotals(
      reviewDraft.detectedItems.map((item) =>
        item.id === id ? applyPhotoIngredientDatabaseSuggestion(item, suggestion) : item),
    ))
  }

  function addIngredient(overrides = {}) {
    const safeOverrides = overrides?.preventDefault ? {} : overrides
    updateReview({
      detectedItems: [
        ...safeArray(reviewDraft.detectedItems),
        {
          calories: '',
          carbohydrates: '',
          confidence: 'low',
          estimatedAmount: '',
          fat: '',
          id: `manual-item-${Date.now()}`,
          name: 'Ny ingrediens',
          protein: '',
          selected: true,
          unit: 'g',
          userEdited: true,
          dataSource: 'manual',
          ...safeOverrides,
        },
      ],
    })
  }

  function removeIngredient(id) {
    updateReview({
      detectedItems: reviewDraft.detectedItems.filter((item) => item.id !== id),
    })
  }

  function saveMeal(event) {
    event.preventDefault()
    if (!reviewDraft || isSaving) return
    if (!validation.ok) {
      setError(Object.values(validation.errors).join(' '))
      return
    }
    if ((duplicate.status === 'exactDuplicate' || duplicate.status === 'likelyDuplicate') && !allowDuplicate) {
      setError(duplicate.message)
      return
    }

    setIsSaving(true)
    try {
      const result = commitPhotoAnalysisMeal(reviewDraft, meals, { allowDuplicate })
      if (!result.ok) {
        setError(Object.values(result.errors).join(' '))
        return
      }

      onMealsChange?.(result.meals)
      onMealSaved?.(result.meal)
      clearTemporaryImage()
      setSavedMealId(result.meal.id)
      setStatus(t('scanner.status.saved'))
    } catch {
      setError(t('scanner.errors.saveFailed'))
    } finally {
      setIsSaving(false)
    }
  }

  function handleCancel() {
    clearTemporaryImage()
    setAnalysis(null)
    setReviewDraft(null)
    setError('')
    setStatus(t('scanner.status.cleared'))
    onClose?.()
  }

  function handleRemoteConsentChange(checked) {
    setRemoteConsentDraft({ checked, userId })
    setError('')
    if (checked) {
      remoteAnalysisApprovalRef.current.approve(getRemoteAnalysisApprovalKey())
      setStoredRemoteConsent({
        consent: grantNutritionRemoteConsent(userId),
        userId,
      })
      setStatus(t('scanner.status.consentOn'))
      return
    }

    // Att kryssa ur gäller bara den här bilden. Det sparade samtycket återkallas
    // endast med knappen för att återkalla samtycket, så att ett oavsiktligt tryck på
    // raden inte tar bort valet att slippa frågan.
    remoteAnalysisApprovalRef.current.clear()
    setStatus('')
  }

  function handleConsentInfoDisplayChange(value) {
    const nextValue = value === 'never' ? 'never' : 'always'
    setConsentInfoPreference({ userId, value: nextValue })
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(consentInfoStorageKey, nextValue)
      } catch {
        // Utan lagring gäller valet bara tills skannern stängs.
      }
    }
  }

  function handleRevokeRemoteConsent() {
    remoteAnalysisApprovalRef.current.clear()
    setRemoteConsentDraft({ checked: false, userId })
    setStoredRemoteConsent({
      consent: revokeNutritionRemoteConsent(userId),
      userId,
    })
    setError('')
    setStatus(t('scanner.status.consentRevoked'))
  }

  return (
    <>
      {isAnalyzing && createPortal(
        <div ref={analysisOverlayRef} role="dialog" aria-modal="true" aria-label={t('scanner.analyzing')} tabIndex={-1}
          onKeyDown={(event) => { if (event.key === 'Tab') event.preventDefault() }}
          style={{ position: 'fixed', inset: 0, zIndex: 2147483000, background: '#101827', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 'clamp(20px, 4dvh, 36px)', padding: 'max(20px, env(safe-area-inset-top)) max(16px, env(safe-area-inset-right)) max(20px, env(safe-area-inset-bottom)) max(16px, env(safe-area-inset-left))', boxSizing: 'border-box', outline: 'none' }}>
          {previewUrl && <img src={previewUrl} alt={t('scanner.previewAlt')} style={{ display: 'block', width: '100%', maxWidth: '560px', height: 'min(62dvh, 640px)', minHeight: 0, objectFit: 'contain', borderRadius: '28px' }} />}
          <ScannerAnalyzingStatus earlyIngredients={earlyIngredients} focused />
        </div>, document.body,
      )}
    <section ref={scannerSectionRef} className="photo-meal-tool scanner-tool nutrition-scanner-v2" aria-labelledby="nutrition-scanner-v2-heading">
      <div style={{ display: analysis && reviewDraft ? 'none' : 'contents' }}>
      <div className="scanner-start-header">
        <h3 id="nutrition-scanner-v2-heading" ref={headingRef} tabIndex={-1}>{t('scanner.title')}</h3>
        <div className="scanner-start-guide">
          <span className="scanner-start-guide-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" focusable="false">
              <path d="M8.5 5.5 10 3.5h4l1.5 2H19a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-10a2 2 0 0 1 2-2h3.5Z" />
              <circle cx="12" cy="12.5" r="4" />
            </svg>
          </span>
          <span className="scanner-start-guide-copy">
            <strong>{t('scanner.heroTitle', { defaultValue: 'Ta en tydlig bild av din måltid' })}</strong>
            <small>{t('scanner.heroBody', { defaultValue: 'AI identifierar maten och räknar ut näringsvärdena.' })}</small>
          </span>
        </div>
      </div>

      {!previewUrl && (
        <div className="scanner-start-image">
          <video
            ref={liveCameraVideoRef}
            className="scanner-live-camera"
            autoPlay
            muted
            playsInline
            aria-label={t('scanner.takePhotoAria')}
          />
          {!liveCameraActive && (
            <button type="button" className="scanner-live-camera-fallback" onClick={() => cameraInputRef.current?.click()}>
              <span aria-hidden="true">📷</span>
              <strong>{t('scanner.takePhoto')}</strong>
            </button>
          )}
          <span className="scanner-start-image-corner is-tl" />
          <span className="scanner-start-image-corner is-tr" />
          <span className="scanner-start-image-corner is-bl" />
          <span className="scanner-start-image-corner is-br" />
        </div>
      )}
      <div className="scanner-file-picker-group" aria-label={t('scanner.imagePickerAria')}>
        <div className="photo-input scanner-file-picker scanner-camera-control">
          <span className="scanner-picker-label"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8.5 5.5 10 3.5h4l1.5 2H19a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-10a2 2 0 0 1 2-2h3.5Z"/><circle cx="12" cy="12.5" r="4"/></svg>{t('scanner.takePhoto')}</span>
          <input
            className="scanner-camera-native-input"
            id="nutrition-scanner-photo-camera-input"
            ref={cameraInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            aria-label={t('scanner.takePhotoAria')}
            onChange={handleCameraFileChange}
            onClick={handleCameraInputClick}
            onInput={handleCameraInputEvent}
          />
        </div>
        <label className="photo-input scanner-file-picker" htmlFor="nutrition-scanner-photo-library-input">
          <span className="scanner-picker-label"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m5 17 4.5-4.5 3.5 3 2.5-2.5L19 17"/></svg>{t('scanner.chooseImage')}</span>
          <input
            className="scanner-file-picker-input"
            id="nutrition-scanner-photo-library-input"
           ref={fileInputRef}
            type="file"
            accept="image/*"
            aria-label={t('scanner.chooseImageAria')}
            onClick={(event) => { event.currentTarget.value = '' }}
            onChange={handleFileChange}
          />
        </label>
      </div>
      {previewUrl && (
        <div ref={photoPreviewRef} className="scanner-preview-stage">
          <img
            className="food-preview"
            src={previewUrl}
            alt={fileName ? t('scanner.previewAltNamed', { fileName }) : t('scanner.previewAlt')}
          />
          <div className="scanner-actions scanner-preview-analyze">
            {/* Analysis progress is shown in the focused overlay. */}
              <button
                hidden={isAnalyzing}
                className="primary-button"
                type="button"
                disabled={!hasActiveImagePayload || isAnalyzing || !isOnline}
                onClick={(event) => handleAnalysisAction('remote', event)}
              >
                {t('scanner.analyzeFood')}
              </button>
          </div>
          <div className="scanner-actions scanner-preview-actions">
            <button type="button" className="secondary-button" onClick={() => fileInputRef.current?.click()}>{t('scanner.changeImage')}</button>
            <button type="button" className="secondary-button" onClick={clearTemporaryImage}>{t('common:remove')}</button>
          </div>
        </div>
      )}
      {remoteConsentRecord.granted && (
        <div className="scanner-consent-row scanner-consent-status">
          <p className="estimate-note">{t('scanner.consentGranted')}</p>
          <button type="button" className="secondary-button" disabled={isAnalyzing} onClick={handleRevokeRemoteConsent}>
            {t('scanner.revokeConsent')}
          </button>
        </div>
      )}
      {!skipConsentPrompt && (
      <label className="checkbox-row scanner-consent-row" htmlFor="nutrition-scanner-remote-consent">
        <input
          id="nutrition-scanner-remote-consent"
          checked={remoteConsent}
          disabled={isAnalyzing}
          type="checkbox"
          onChange={(event) => handleRemoteConsentChange(event.target.checked)}
        />
        <span>{t('scanner.consentLabel')}</span>
      </label>
      )}
      {consentInfoDisplay === 'never' ? (
        <button
          type="button"
          className="secondary-button scanner-consent-display-toggle"
          onClick={() => handleConsentInfoDisplayChange('always')}
        >
          {t('consentDisplay.change')}
        </button>
      ) : (
      <fieldset className="scanner-consent-display">
        <legend>{t('consentDisplay.legend')}</legend>
        <label>
          <input
            type="radio"
            name="nutrition-consent-display"
            value="always"
            checked={consentInfoDisplay === 'always'}
            onChange={() => handleConsentInfoDisplayChange('always')}
          />
          <span>{t('consentDisplay.always')}</span>
        </label>
        <label>
          <input
            type="radio"
            name="nutrition-consent-display"
            value="never"
            checked={consentInfoDisplay === 'never'}
            onChange={() => handleConsentInfoDisplayChange('never')}
          />
          <span>{t('consentDisplay.never')}</span>
        </label>
      </fieldset>
      )}
      {!previewUrl && (
        <div className="scanner-actions scanner-primary-actions">
          {/* Analysis progress is shown in the focused overlay. */}
            <button hidden={isAnalyzing} className="primary-button" type="button" disabled={!hasActiveImagePayload || isAnalyzing || !isOnline} onClick={(event) => handleAnalysisAction('remote', event)}>
              {t('scanner.analyzeFood')}
            </button>
        </div>
      )}
      <details className="scanner-secondary-analysis">
        <summary>{t('scanner.aiNotWorking')}</summary>
        <p className="estimate-note">{t('scanner.localEstimateHint')}</p>
        <div className="scanner-actions">
          <button type="button" disabled={!hasActiveImagePayload || isAnalyzing} onClick={(event) => handleAnalysisAction('local', event)}>
            {isAnalyzing ? t('scanner.analyzingShort') : t('scanner.localEstimate')}
          </button>
          <button type="button" onClick={handleCancel}>{t('common:actions.cancel')}</button>
        </div>
        {!canUseLiveCamera && (
          <p className="estimate-note">
            {t('scanner.liveCameraNote')}
          </p>
        )}
      </details>
      <p className="estimate-note">
        {t('scanner.privacyNote')}
      </p>
      <div aria-live="polite">
        {status && <p className="form-success">{status}</p>}
        {error && <p className="analysis-status" role="alert">{error}</p>}
      </div>
      {import.meta.env.DEV && remoteDebugRows.length > 0 && (
        <details className="remote-debug-panel scanner-dev-info">
          <summary>{t('scanner.developerInfo')}</summary>
          <section aria-label={t('scanner.remoteDebugAria')}>
            <h4>{t('scanner.developerInfo')}</h4>
            <p className="estimate-note">{t('scanner.connectionStatus', { status: isOnline ? t('scanner.online') : t('scanner.offline') })}</p>
            <dl>
              {remoteDebugRows.map(([key, value]) => (
                <div key={key}>
                  <dt>{key}</dt>
                  <dd>{debugValueLabel(value)}</dd>
                </div>
              ))}
            </dl>
          </section>
        </details>
      )}

      </div>
      {analysis && reviewDraft && error && (
        <p className="analysis-status" role="alert">{error}</p>
      )}

      {analysis && reviewDraft && (
        <form ref={reviewRef} className="inline-edit-form nutrition-scanner-review" onSubmit={saveMeal}>
          <div className="scanner-review-hero">
            <div className="scanner-review-hero-main" style={{ display: "flex", flexDirection: "column", alignItems: "stretch" }}>
              {previewUrl && <img className="scanner-result-photo" src={previewUrl} alt={t('scanner.previewAlt')} style={{ width: "100%", height: "auto", aspectRatio: "4 / 3", objectFit: "cover", maxHeight: "none" }} />}
              <div className="scanner-review-hero-heading" style={{ width: "100%", textAlign: "center" }}>
            <span className={`scanner-provider-badge ${analysis.provider.type === 'remote' ? 'is-remote' : 'is-local'}`}>
              {providerBadgeLabel(analysis.provider.type, t)}
            </span>
            <h4>{(reviewDraft.mealName || t('scanner.mealSuggestion')).replace(/^Foto:\s*/i, '')}</h4>
            {analysis.provider.type !== 'remote' && (
              <p className="estimate-note">{t('scanner.localNotAiInterpreted')}</p>
            )}
            <p className="scanner-hero-calories">{t('scanner.approxCalories', { value: nutritionMidpointLabel(reviewDraft.nutrition.calories, 'kcal', t) })}</p>
              </div>
            </div>
            <dl className="scanner-summary-stats scanner-hero-macros">
              <div>
                <dt>{t('scanner.macros.protein')}</dt>
                <dd>{nutritionMidpointLabel(reviewDraft.nutrition.protein, 'g', t)}</dd>
              </div>
              <div>
                <dt>{t('scanner.macros.carbs')}</dt>
                <dd>{nutritionMidpointLabel(reviewDraft.nutrition.carbs, 'g', t)}</dd>
              </div>
              <div>
                <dt>{t('scanner.macros.fat')}</dt>
                <dd>{nutritionMidpointLabel(reviewDraft.nutrition.fat, 'g', t)}</dd>
              </div>
            </dl>

          </div>

          {analysis.components?.length > 0 && (
            <section className="scanner-review-section">
              <h4>{i18n.language?.startsWith('sv') ? 'Livsmedel' : t('scanner.identifiedComponents')}</h4>
              <div className="nutrition-component-list">
                {analysis.components.map((component) => (
                  <details className="scanner-component-card" key={component.id}>
                    <summary>
                      <span className="scanner-food-thumb" aria-hidden="true">{getFoodEmoji(component.name)}</span>
                      <span className="scanner-food-content">
                        <span className="scanner-food-topline">
                          <strong>{getNutritionPhotoFoodDisplayName(component.name)}</strong>
                          <span className="scanner-component-calories">{t('scanner.approxCalories', { value: nutritionMidpointLabel(component.nutritionEstimate?.calories?.midpoint, 'kcal', t) })}</span>
                        </span>
                        <small>
                          {component.portionEstimate?.gramsMin != null && component.portionEstimate?.gramsMax != null
                            ? t('scanner.gramsRange', {
                              min: component.portionEstimate.gramsMin,
                              max: component.portionEstimate.gramsMax,
                            })
                            : componentPortionLabel(component, t)}
                          {Number(component.portionEstimate?.pieceCount) > 0
                            ? ` · ${i18n.language?.startsWith('sv') ? `${component.portionEstimate.pieceCount} st` : t('scanner.piecesCount', { count: component.portionEstimate.pieceCount })}`
                            : ''}
                        </small>
                      <span className="scanner-component-macros">
                        <span><span className="scanner-component-macro-label">{t('scanner.macros.protein')}</span><strong>{component.nutritionEstimate?.proteinG ? nutritionMidpointLabel(component.nutritionEstimate.proteinG.midpoint, 'g', t) : '—'}</strong></span>
                        <span><span className="scanner-component-macro-label">{t('scanner.macros.carbs')}</span><strong>{component.nutritionEstimate?.carbsG ? nutritionMidpointLabel(component.nutritionEstimate.carbsG.midpoint, 'g', t) : '—'}</strong></span>
                        <span><span className="scanner-component-macro-label">{t('scanner.macros.fat')}</span><strong>{component.nutritionEstimate?.fatG ? nutritionMidpointLabel(component.nutritionEstimate.fatG.midpoint, 'g', t) : '—'}</strong></span>
                      </span>
                      </span>
                      <span className="scanner-food-chevron" aria-hidden="true">⌄</span>
                    </summary>
                    <div className="scanner-component-detail">
                      {componentNutritionSummary(component, t) ? <p>{componentNutritionSummary(component, t)}</p> : null}
                      {component.nutritionEstimate?.proteinG && (
                        <p>{t('scanner.proteinLine', { value: nutritionMidpointLabel(component.nutritionEstimate.proteinG.midpoint, 'g', t) })}</p>
                      )}
                      {component.cookingMethods?.length > 0 && (
                        <p>{t('scanner.cookingMethodsLine', {
                          methods: component.cookingMethods.map((method) => cookingMethodLabel(method, t)).join(', '),
                        })}</p>
                      )}
                      <p>{t('scanner.portionConfidenceLine', { level: confidenceLabel(component.portionEstimate?.confidence, t) })}</p>
                      <p>{t('scanner.identityConfidenceLine', { level: confidenceLabel(component.identityConfidence || component.confidence, t) })}</p>
                      {component.alternatives?.length > 0 && (
                        <p>{t('scanner.couldAlsoBe', {
                          names: component.alternatives.map(getNutritionPhotoFoodDisplayName).join(', '),
                        })}</p>
                      )}
                      {component.portionEstimate?.evidence && <p>{component.portionEstimate.evidence}</p>}
                      {component.uncertainty?.reason && !isGenericUncertaintyText(component.uncertainty.reason) && <p>{component.uncertainty.reason}</p>}
                      <p className="estimate-note">{componentSummaryLine(component, t, i18n.language)}</p>
                    </div>
                  </details>
                ))}
              </div>
            </section>
          )}

          {duplicate.status !== 'noDuplicate' && (
            <p className="analysis-status">
              {duplicate.message} {duplicate.existingMealId && <a href="#meal-history">{t('scanner.openMealHistory')}</a>}
              {duplicate.status === 'possibleDuplicate' && (
                <label className="checkbox-row">
                  <input checked={allowDuplicate} type="checkbox" onChange={() => setAllowDuplicate((current) => !current)} />
                  <span>{t('scanner.saveAnyway')}</span>
                </label>
              )}
            </p>
          )}

          {reviewUncertainties.length > 0 && (
            <details className="scanner-review-meta-details">
              <summary style={{ color: '#fbbf24' }}>
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false" style={{ verticalAlign: 'text-bottom', marginRight: '0.4em' }}>
                  <path d="M10.3 3.9 1.8 18.1A2 2 0 0 0 3.5 21h17a2 2 0 0 0 1.7-2.9L13.7 3.9a2 2 0 0 0-3.4 0Z" />
                  <path d="M12 9v4m0 4h.01" />
                </svg>
                {t('uncertainDetails')} ({reviewUncertainties.length})
              </summary>
              <ul className="health-dashboard-list">
                {[...new Set(reviewUncertainties)].map((item) => <li key={item}>{item}</li>)}
              </ul>
            </details>
          )}

          <div className="scanner-actions">
            <button type="button" className="secondary-button" disabled={isSaving} onClick={() => cameraInputRef.current?.click()}>
              {i18n.language?.startsWith('sv') ? 'Ta ny bild' : t('scanner.takePhoto')}
            </button>
          </div>
          <div className="habit-actions">
            <button type="button" onClick={handleCancel}>{t('common:actions.cancel')}</button>
            {savedMealId && <a className="secondary-button" href="#meal-history">{t('scanner.openSavedMeal')}</a>}
          </div>

          <details className="scanner-advanced-edit">
            <summary>{t('scanner.editDetails')}</summary>
            <p className="scanner-hero-meta">
              {t('scanner.confidenceLine', { level: confidenceLabel(analysis.confidence.level, t) })}
              {analysis.imageQuality ? t('scanner.imageQualitySuffix', { quality: imageQualityLabel(analysis.imageQuality, t) }) : ''}
            </p>
            <label>
              <span>{t('scanner.mealName')}</span>
              <input aria-invalid={Boolean(validation.errors.mealName)} value={reviewDraft.mealName} onChange={(event) => updateReview({ mealName: event.target.value })} />
            </label>
            <label>
              <span>{t('scanner.mealType')}</span>
              <select value={reviewDraft.mealType} onChange={(event) => updateReview({ mealType: event.target.value })}>
                {mealTypes.map((type) => (
                  <option key={type} value={type}>{mealTypeLabel(type)}</option>
                ))}
              </select>
            </label>
            <label>
              <span>{t('scanner.date')}</span>
              <input type="date" value={reviewDraft.date} onChange={(event) => updateReview({ date: event.target.value })} />
            </label>
            <label>
              <span>{t('scanner.time')}</span>
              <input type="time" value={reviewDraft.time} onChange={(event) => updateReview({ time: event.target.value })} />
            </label>
            <label>
              <span>{t('scanner.portion')}</span>
              <input value={reviewDraft.portionSize} onChange={(event) => updateReview({ portionSize: event.target.value })} />
            </label>

            <h4>{t('scanner.ingredients')}</h4>
            <p className="estimate-note">
              {t('scanner.dbMatchSummary', {
                exactMatch: ingredientMatchStatusCounts.exactMatch,
                normalizedMatch: ingredientMatchStatusCounts.normalizedMatch,
                manualDatabase: ingredientMatchStatusCounts.manualDatabase,
                needsSelection: ingredientMatchStatusCounts.needsSelection,
                aiEstimate: ingredientMatchStatusCounts.aiEstimate,
                total: ingredientMatchStatusCounts.total,
              })}
            </p>
            <ul className="health-dashboard-list">
              {reviewDraft.detectedItems.map((item) => (
                <IngredientEditor
                  disabled={isSaving}
                  item={item}
                  key={item.id}
                  match={ingredientMatches.matches.find((match) => match.id === item.id)}
                  onApplySuggestion={applyDatabaseSuggestion}
                  onChange={updateIngredient}
                  onRemove={removeIngredient}
                />
              ))}
              <li className="scanner-actions">
                <button type="button" onClick={() => addIngredient({ calories: 120, fat: 14, name: 'Olivolja', unit: 'msk' })}>{t('scanner.addOil')}</button>
                <button type="button" onClick={() => addIngredient({ calories: 60, carbohydrates: 8, fat: 3, name: 'Sås', unit: 'msk' })}>{t('scanner.addSauce')}</button>
                <button type="button" onClick={() => addIngredient({ calories: 0, name: 'Dryck', unit: 'glas' })}>{t('scanner.addDrink')}</button>
              </li>
            </ul>
            <button type="button" onClick={addIngredient}>{t('scanner.addIngredient')}</button>
            <label>
              <span>{t('scanner.note')}</span>
              <textarea value={reviewDraft.note} onChange={(event) => updateReview({ note: event.target.value })} />
            </label>
            {['calories', 'protein', 'carbs', 'fat'].map((field) => (
              <label key={field} className="scanner-save-field">
                <span>{reviewMacroLabel(field, t)}</span>
                <input
                  aria-invalid={Boolean(validation.errors[field])}
                  inputMode="decimal"
                  value={reviewDraft.nutrition[field] ?? ''}
                  onChange={(event) => updateNutrition(field, event.target.value)}
                />
              </label>
            ))}
          </details>

          {Math.abs(nutritionDifference.calories) > 80 && (
            <p className="analysis-status">{t('scanner.totalMismatch')}</p>
          )}


        </form>
      )}
    </section>
    </>
  )
}

export default NutritionScannerV2

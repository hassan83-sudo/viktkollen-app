import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import FeatureEntryGate from './billing/FeatureEntryGate.jsx'
import { useTranslation } from 'react-i18next'
import {
  addDays,
  favoriteToMeal,
  getCurrentTimeString,
  getEmptyMeal,
  getTodayDateString,
  getWeekStart,
  mealDraftToMeal,
  normalizeFavoriteMeal,
  normalizeMeals,
  normalizeNutritionGoals,
  parseNutritionImport,
  summarizeDay,
  summarizeWeek,
  validateMealDraft,
  buildNutritionInsights,
  exportNutritionData,
} from '../services/nutritionService.js'
import {
  filterAndSortMeals,
  getHistoryRangeBounds,
  historyRangeOptions,
  summarizeMeals,
} from '../services/nutrition/mealHistoryRange.js'
import ConfirmDialog from './a11y/ConfirmDialog.jsx'
import DateTimeDialog from './a11y/DateTimeDialog.jsx'
import ImportModeDialog from './a11y/ImportModeDialog.jsx'
import { useFocusAfterConfirm } from './a11y/useFocusAfterConfirm.js'
import DailyNutritionSummary from './nutrition/DailyNutritionSummary.jsx'
import DietaryPreferencesPanel from './nutrition/DietaryPreferencesPanel.jsx'
import FavoriteMeals from './nutrition/FavoriteMeals.jsx'
import MealEditor from './nutrition/MealEditor.jsx'
import MealHistory from './nutrition/MealHistory.jsx'
import NutritionGoalsPanel from './nutrition/NutritionGoalsPanel.jsx'
import NutritionImportExport from './nutrition/NutritionImportExport.jsx'
import NutritionInsights from './nutrition/NutritionInsights.jsx'
import WeeklyNutritionAnalysis from './nutrition/WeeklyNutritionAnalysis.jsx'
import MealHistoryTools from './MealHistoryTools.jsx'
import MealEditForm from './mealEditor/MealEditForm.jsx'
import MealQuickAdd from './mealTemplates/MealQuickAdd.jsx'
import MealWeeklyReport from './MealWeeklyReport.jsx'
import NutritionActionPlan from './NutritionActionPlan.jsx'
import MealReviewPanel from './nutritionDataQuality/MealReviewPanel.jsx'
import NutritionDashboard from './NutritionDashboard.jsx'
import PhotoAnalysis from './PhotoAnalysis.jsx'
import {
  createMealEditDraft,
  createMealTemplate,
  createMealTemplateFromMeal,
  calculateSuggestedCalorieGoal,
  calculateSuggestedProteinGoal,
  buildProteinDistributionPlan,
  buildMealQualityReviewModel,
  createMealFromTemplate,
  createUpdatedNutritionGoals,
  createUpdatedMealRecord,
  clearDietaryPreferences,
  readMealTemplates,
  readRecipes,
  readDietaryPreferences,
  resetMealNutritionOverride,
  writeDietaryPreferences,
  validateMealEditDraft,
  writeMealTemplates,
  writeRecipes,
} from '../services/nutrition/nutritionEngine.js'
import { getAccessibilityScrollBehavior } from '../services/accessibilityDocumentScope.js'
import { MEAL_CALENDAR_ENTRY_ID, preloadMealCalendar } from '../services/featureEntry/mealCalendarEntry.js'

const AIMealGenerator = lazy(() => import('./AIMealGenerator.jsx'))
const MonthlyNutritionDashboard = lazy(() => import('./MonthlyNutritionDashboard.jsx'))
const NutritionScannerV2 = lazy(() => import('./NutritionScannerV2.jsx'))
const RecipeManager = lazy(() => import('./RecipeManager.jsx'))
const WeeklyMealPlanner = lazy(() => import('./WeeklyMealPlanner.jsx'))
const WeeklyNutritionDashboard = lazy(() => import('./WeeklyNutritionDashboard.jsx'))

const defaultFilters = {
  from: '',
  provenance: 'Alla',
  search: '',
  sort: 'newest',
  source: 'Alla',
  to: '',
  type: 'Alla',
}

function downloadJson(filename, payload) {
  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: 'application/json',
  })
  const url = window.URL.createObjectURL(blob)
  const link = document.createElement('a')

  link.href = url
  link.download = filename
  link.click()
  window.URL.revokeObjectURL(url)
}

function scrollTargetInAppContainer(target) {
  const scrollContainer = document.querySelector('.app-scroll-container')

  if (!target || !scrollContainer) {
    target?.scrollIntoView({
      behavior: getAccessibilityScrollBehavior(),
      block: 'start',
    })
    return
  }

  const containerRect = scrollContainer.getBoundingClientRect()
  const targetRect = target.getBoundingClientRect()

  scrollContainer.scrollTo({
    top: Math.max(0, targetRect.top - containerRect.top + scrollContainer.scrollTop),
    behavior: getAccessibilityScrollBehavior(),
  })
}

// The scanner is lazy-loaded. On the first navigation after login its chunk is
// not loaded yet, so the page is too short and the scroll is clamped above the
// scanner. Scroll again once the scanner heading has actually rendered.
function scrollToScannerWhenReady() {
  const scrollToScanner = () => scrollTargetInAppContainer(document.getElementById('nutrition-scanner-v2'))
  scrollToScanner()

  if (document.getElementById('nutrition-scanner-v2-heading')) return () => {}

  let frame = 0
  const stop = () => {
    observer.disconnect()
    window.clearTimeout(timeout)
    window.cancelAnimationFrame(frame)
    window.removeEventListener('touchstart', stop)
    window.removeEventListener('wheel', stop)
    window.removeEventListener('keydown', stop)
  }
  const observer = new MutationObserver(() => {
    if (!document.getElementById('nutrition-scanner-v2-heading')) return
    stop()
    frame = window.requestAnimationFrame(scrollToScanner)
  })
  const timeout = window.setTimeout(stop, 10000)

  observer.observe(document.body, { childList: true, subtree: true })
  window.addEventListener('touchstart', stop, { passive: true })
  window.addEventListener('wheel', stop, { passive: true })
  window.addEventListener('keydown', stop)

  return stop
}

function MealLogger({
  displayPhotoMeals,
  favoriteMeals,
  foodPhotoPreview,
  handleFoodPhotoChange,
  healthSnapshot,
  importSummary,
  initialPanel = 'overview',
  isAdmin = false,
  onCalendarBack,
  navigationIntent,
  meals,
  nutritionGoals,
  onAnalyzePhotoMeal,
  onCancelClearMealHistory,
  onClearMealHistory,
  onCreateDemoMealDay,
  onExportMealHistory,
  onFavoriteMealsChange,
  onImportMealHistory,
  onMealsChange,
  onNutritionGoalsChange,
  onSelectedMealDateChange,
  onShowClearMealHistory,
  photoAnalysisStatus,
  profile,
  selectedMealDate,
  showClearMealHistoryConfirm,
  userId = 'local-user',
  weights,
  weekSummary,
}) {
  const { t } = useTranslation(['nutrition', 'common'])
  const fileInputRef = useRef(null)
  const importButtonRef = useRef(null)
  const [draft, setDraft] = useState(() => getEmptyMeal(selectedMealDate))
  const [editingFavoriteId, setEditingFavoriteId] = useState('')
  // A11Y-8X1: date and time for "Kopiera" and a favourite ({ kind, item }).
  const [dateTimeRequest, setDateTimeRequest] = useState(null)
  // A11Y-8X2: a parsed import waiting for the import mode (ImportModeDialog).
  const [pendingImport, setPendingImport] = useState(null)
  // A11Y-8X4: the pending confirmation ({ kind, ... }) for ConfirmDialog, and
  // the headings that take focus when the row that asked is gone.
  const [confirmRequest, setConfirmRequest] = useState(null)
  const mealHistoryHeadingRef = useRef(null)
  const favoritesHeadingRef = useRef(null)
  const focusAfterConfirm = useFocusAfterConfirm()
  const [editingMealId, setEditingMealId] = useState('')
  const [errors, setErrors] = useState({})
  const [favoriteSearch, setFavoriteSearch] = useState('')
  const [filters, setFilters] = useState(defaultFilters)
  const [goalDraft, setGoalDraft] = useState(() => normalizeNutritionGoals(nutritionGoals))
  const [historyRange, setHistoryRange] = useState('today')
  const [goalErrors, setGoalErrors] = useState({})
  const [importStatus, setImportStatus] = useState('')
  const [lastMealEdit, setLastMealEdit] = useState(null)
  const [dietaryPreferences, setDietaryPreferences] = useState(() => readDietaryPreferences())
  const [mealTemplateStatus, setMealTemplateStatus] = useState('')
  const [mealTemplates, setMealTemplates] = useState(() => readMealTemplates())
  const [nutritionViewMode, setNutritionViewMode] = useState(() => (
    initialPanel === 'plan' ? 'planner' : initialPanel === 'recipes' ? 'recipes' : 'day'
  ))
  const [recipes, setRecipes] = useState(() => readRecipes())
  const [weekStart, setWeekStart] = useState(() => getWeekStart(selectedMealDate))

  useEffect(() => {
    let secondFrame = 0
    let stopScannerScroll = () => {}

    const firstFrame = window.requestAnimationFrame(() => {
      if (initialPanel === 'scanner') {
        setNutritionViewMode('day')
        secondFrame = window.requestAnimationFrame(() => {
          stopScannerScroll = scrollToScannerWhenReady()
        })
      }
    })

    return () => {
      window.cancelAnimationFrame(firstFrame)
      if (secondFrame) window.cancelAnimationFrame(secondFrame)
      stopScannerScroll()
    }
  }, [initialPanel])

  useEffect(() => {
    if (navigationIntent?.panel === 'plan') setNutritionViewMode('planner')
  }, [navigationIntent])

  useEffect(() => {
    if (nutritionViewMode === 'planner') void preloadMealCalendar()
  }, [nutritionViewMode])

  useEffect(() => {
    if (navigationIntent?.panel !== 'scanner') return

    let stopScannerScroll = () => {}
    const frame = window.requestAnimationFrame(() => {
      setNutritionViewMode('day')
      stopScannerScroll = scrollToScannerWhenReady()
    })

    return () => {
      window.cancelAnimationFrame(frame)
      stopScannerScroll()
    }
  }, [navigationIntent])

  const normalizedMeals = useMemo(() => normalizeMeals(meals), [meals])
  const normalizedGoals = useMemo(() => normalizeNutritionGoals(nutritionGoals), [nutritionGoals])
  const nutritionMeals = healthSnapshot?.nutrition?.actualMeals || normalizedMeals
  const dailySummary = useMemo(
    () => summarizeDay(nutritionMeals, selectedMealDate, normalizedGoals),
    [normalizedGoals, nutritionMeals, selectedMealDate],
  )
  const weekAnalysis = useMemo(
    () => summarizeWeek(nutritionMeals, weekStart, normalizedGoals),
    [normalizedGoals, nutritionMeals, weekStart],
  )
  const insights = useMemo(
    () =>
      buildNutritionInsights({
        goals: normalizedGoals,
        meals: nutritionMeals,
        weekStart,
      }),
    [normalizedGoals, nutritionMeals, weekStart],
  )
  const suggestedProteinGoal = useMemo(
    () => calculateSuggestedProteinGoal(profile || {}, { weights: weights || [] }),
    [profile, weights],
  )
  const suggestedCalorieGoal = useMemo(
    () => calculateSuggestedCalorieGoal(profile || {}, { weights: weights || [] }),
    [profile, weights],
  )
  const proteinDistributionPlan = useMemo(
    () => buildProteinDistributionPlan(normalizedGoals.protein, nutritionMeals, { date: selectedMealDate }),
    [normalizedGoals.protein, nutritionMeals, selectedMealDate],
  )
  const visibleMeals = useMemo(
    () => {
      const range = getHistoryRangeBounds(selectedMealDate, historyRange)

      return filterAndSortMeals(normalizedMeals, {
        ...filters,
        from: filters.from || range.from,
        to: filters.to || range.to,
      })
    },
    [filters, historyRange, normalizedMeals, selectedMealDate],
  )
  const mealHistorySummary = useMemo(
    () => summarizeMeals(visibleMeals),
    [visibleMeals],
  )
  const mealQualityReview = useMemo(
    () => buildMealQualityReviewModel(normalizedMeals, { limit: 5, proteinGoal: normalizedGoals.protein }),
    [normalizedGoals.protein, normalizedMeals],
  )
  const visibleFavorites = useMemo(() => {
    const search = favoriteSearch.trim().toLocaleLowerCase('sv-SE')

    return favoriteMeals.filter((favorite) =>
      [favorite.name, favorite.description, favorite.type]
        .join(' ')
        .toLocaleLowerCase('sv-SE')
        .includes(search),
    )
  }, [favoriteMeals, favoriteSearch])

  function resetDraft(date = selectedMealDate) {
    setDraft(getEmptyMeal(date))
    setEditingFavoriteId('')
    setEditingMealId('')
    setErrors({})
  }

  function changeSelectedDate(date) {
    onSelectedMealDateChange(date)
    setDraft((current) => ({ ...current, date }))
  }

  function handleDraftChange(key, value) {
    setDraft((current) => ({ ...current, [key]: value }))
  }

  function handleNutritionOverrideChange(key, value) {
    setDraft((current) => ({
      ...current,
      nutritionOverride: {
        ...(current.nutritionOverride || {}),
        [key]: value,
      },
    }))
  }

  function handleSubmitMeal(event) {
    event.preventDefault()
    const nextErrors = validateMealDraft(draft)

    setErrors(nextErrors)

    if (Object.keys(nextErrors).length > 0) {
      return
    }

    if (editingFavoriteId) {
      const favorite = normalizeFavoriteMeal({
        ...draft,
        favoriteId: editingFavoriteId,
        id: editingFavoriteId,
        updatedAt: new Date().toISOString(),
      })

      onFavoriteMealsChange([
        favorite,
        ...favoriteMeals.filter((entry) => entry.id !== editingFavoriteId),
      ])
      resetDraft(draft.date)
      return
    }

    const existingMeal = normalizedMeals.find((meal) => meal.id === editingMealId)

    if (editingMealId) {
      const result = createUpdatedMealRecord(existingMeal, draft)

      setErrors(result.errors)

      if (!result.meal) {
        return
      }

      setLastMealEdit({
        after: result.meal,
        before: existingMeal,
      })
      onMealsChange([result.meal, ...normalizedMeals.filter((entry) => entry.id !== result.meal.id)])
      changeSelectedDate(result.meal.date)
      resetDraft(result.meal.date)
      return
    }

    const meal = mealDraftToMeal(draft, existingMeal)

    onMealsChange([meal, ...normalizedMeals.filter((entry) => entry.id !== meal.id)])
    changeSelectedDate(meal.date)
    resetDraft(draft.date)
  }

  function editMeal(meal) {
    setEditingFavoriteId('')
    setEditingMealId(meal.id)
    setDraft(createMealEditDraft(meal))
    setErrors({})
    changeSelectedDate(meal.date)
  }

  function resetAutomaticAnalysis() {
    const existingMeal = normalizedMeals.find((meal) => meal.id === editingMealId)

    if (!existingMeal) {
      resetDraft()
      return
    }

    const resetMeal = resetMealNutritionOverride(existingMeal)

    setLastMealEdit({
      after: resetMeal,
      before: existingMeal,
    })
    onMealsChange([resetMeal, ...normalizedMeals.filter((entry) => entry.id !== resetMeal.id)])
    setDraft(createMealEditDraft(resetMeal))
    setErrors({})
  }

  function undoLastMealEdit() {
    if (!lastMealEdit?.before) return

    onMealsChange([
      lastMealEdit.before,
      ...normalizedMeals.filter((entry) => entry.id !== lastMealEdit.before.id),
    ])
    setLastMealEdit(null)
  }

  function changeMealTemplates(nextTemplates) {
    setMealTemplates(writeMealTemplates(nextTemplates))
  }

  function changeRecipes(nextRecipes) {
    setRecipes(writeRecipes(nextRecipes))
  }

  function saveDietaryPreferences(nextPreferences) {
    const saved = writeDietaryPreferences(nextPreferences)

    setDietaryPreferences(saved)
    return saved
  }

  function resetDietaryPreferences() {
    const cleared = clearDietaryPreferences()

    setDietaryPreferences(cleared)
    return cleared
  }

  function saveMealTemplate(meal) {
    const result = createMealTemplateFromMeal(meal, { isFavorite: true })

    if (!result.template) {
      setMealTemplateStatus(t('logger.templateSaveFailed'))
      return
    }

    changeMealTemplates([result.template, ...mealTemplates])
    setMealTemplateStatus(t('logger.templateSaved', { name: result.template.name }))
  }

  function createTemplateFromRecipe(templateDraft) {
    const result = createMealTemplate(templateDraft)

    if (!result.template) {
      setMealTemplateStatus(t('logger.recipeTemplateSaveFailed'))
      return
    }

    changeMealTemplates([result.template, ...mealTemplates])
    setMealTemplateStatus(t('logger.templateSaved', { name: result.template.name }))
  }

  function copyMeal(meal) {
    setDateTimeRequest({ item: meal, kind: 'copy' })
  }

  function copyMealTo(meal, date, time) {
    const copiedMeal = {
      ...meal,
      createdAt: new Date().toISOString(),
      date,
      id: '',
      time,
      updatedAt: new Date().toISOString(),
    }
    const normalized = mealDraftToMeal(copiedMeal)

    onMealsChange([normalized, ...normalizedMeals])
  }

  function deleteMeal(mealId) {
    setConfirmRequest({ id: mealId, kind: 'deleteMeal' })
  }

  function saveFavorite(meal) {
    const favorite = normalizeFavoriteMeal({
      ...meal,
      favoriteId: '',
      id: `favorite-${Date.now()}`,
    })

    onFavoriteMealsChange([favorite, ...favoriteMeals.filter((item) => item.id !== favorite.id)])
  }

  function addFavoriteAsMeal(favorite) {
    setDateTimeRequest({ item: favorite, kind: 'favorite' })
  }

  function saveDateTimeRequest(date, time) {
    const { item, kind } = dateTimeRequest
    setDateTimeRequest(null)
    if (kind === 'copy') {
      copyMealTo(item, date, time)
      return
    }
    onMealsChange([favoriteToMeal(item, date, time), ...normalizedMeals])
  }

  function addTemplateFromRecommendation(template) {
    const meal = createMealFromTemplate(template, { date: selectedMealDate })

    if (!meal) return false

    onMealsChange([meal, ...normalizedMeals])
    changeSelectedDate(meal.date)
    return true
  }

  function handleScannerMealSaved(meal) {
    setLastMealEdit({ after: meal, before: null })
    changeSelectedDate(meal.date)
  }

  function editFavorite(favorite) {
    setEditingFavoriteId(favorite.id)
    setEditingMealId('')
    setDraft({ ...favorite, date: selectedMealDate, time: getCurrentTimeString() })
    setErrors({})
  }

  function deleteFavorite(favoriteId) {
    setConfirmRequest({ id: favoriteId, kind: 'deleteFavorite' })
  }

  function saveGoals() {
    const result = createUpdatedNutritionGoals(normalizedGoals, goalDraft, { source: 'manual' })
    const nextErrors = result.errors

    setGoalErrors(nextErrors)

    if (Object.keys(nextErrors).length > 0) {
      return
    }

    onNutritionGoalsChange(result.goals || {})
  }

  function applySuggestedGoal(field, value) {
    const result = createUpdatedNutritionGoals(normalizedGoals, {
      ...normalizedGoals,
      [field]: value,
      [`${field}GoalSource`]: 'suggested',
    }, { source: 'suggested' })

    setGoalErrors(result.errors)

    if (result.goals) {
      setGoalDraft(result.goals)
      onNutritionGoalsChange(result.goals)
    }
  }

  function clearGoals() {
    setConfirmRequest({ kind: 'clearGoals' })
  }

  // Runs the confirmed action; each case is the code that used to follow
  // window.confirm.
  function runConfirmed() {
    const request = confirmRequest
    setConfirmRequest(null)
    if (!request) return
    focusAfterConfirm(request.kind === 'deleteMeal' ? mealHistoryHeadingRef : request.kind === 'deleteFavorite' ? favoritesHeadingRef : request.kind === 'replaceImport' ? importButtonRef : null)

    if (request.kind === 'deleteMeal') {
      onMealsChange(normalizedMeals.filter((meal) => meal.id !== request.id))
      if (editingMealId === request.id) {
        resetDraft()
      }
    } else if (request.kind === 'deleteFavorite') {
      onFavoriteMealsChange(favoriteMeals.filter((favorite) => favorite.id !== request.id))
    } else if (request.kind === 'clearGoals') {
      setGoalDraft({})
      onNutritionGoalsChange({})
    } else if (request.kind === 'replaceImport') {
      replaceImport(request.parsed)
    }
  }

  function cancelConfirm() {
    const request = confirmRequest
    setConfirmRequest(null)
    if (request?.kind === 'replaceImport') setImportStatus(t('logger.importStatus.cancelled'))
  }

  function exportNutrition() {
    downloadJson(
      `viktkollen-kostdata-${new Date().toISOString().slice(0, 10)}.json`,
      exportNutritionData({
        dietaryPreferences,
        favorites: favoriteMeals,
        goals: normalizedGoals,
        mealTemplates,
        meals: normalizedMeals,
        recipes,
      }),
    )
  }

  function mergeById(imported, current) {
    const currentIds = new Set(current.map((item) => item.id))
    return [
      ...imported.filter((item) => !currentIds.has(item.id)),
      ...current,
    ]
  }

  function importNutrition(event) {
    const file = event.target.files?.[0]

    if (!file) {
      setImportStatus(t('logger.importStatus.noFile'))
      return
    }

    const reader = new FileReader()

    reader.addEventListener('load', () => {
      try {
        const parsed = parseNutritionImport(JSON.parse(String(reader.result)))

        if (!parsed.ok) {
          setImportStatus(parsed.reason)
          return
        }

        setPendingImport(parsed)
      } catch {
        setImportStatus(t('logger.importStatus.failed'))
      } finally {
        event.target.value = ''
      }
    })

    reader.readAsText(file)
  }

  function cancelImport() {
    setPendingImport(null)
    setImportStatus(t('logger.importStatus.cancelled'))
  }

  function applyImport(mode) {
    const parsed = pendingImport
    setPendingImport(null)

    // A11Y-8X4: replace asks in ConfirmDialog, then replaceImport runs.
    if (mode === 'replace') {
      setConfirmRequest({ kind: 'replaceImport', parsed })
      return
    }

    try {
      const currentIds = new Set(normalizedMeals.map((meal) => meal.id))
      const importedMeals = parsed.meals.map((meal) =>
        currentIds.has(meal.id)
          ? { ...meal, id: `meal-import-${Date.now()}-${Math.random().toString(36).slice(2, 6)}` }
          : meal,
      )

      onMealsChange([...importedMeals, ...normalizedMeals])
      onFavoriteMealsChange(mergeById(parsed.favoriteMeals, favoriteMeals))
      changeMealTemplates(mergeById(parsed.mealTemplates, mealTemplates))
      changeRecipes(mergeById(parsed.recipes, recipes))
      saveDietaryPreferences({
        ...dietaryPreferences,
        ...parsed.dietaryPreferences,
      })
      finishImport(parsed)
    } catch {
      setImportStatus(t('logger.importStatus.failed'))
    }
  }

  function replaceImport(parsed) {
    try {
      onMealsChange(parsed.meals)
      onFavoriteMealsChange(parsed.favoriteMeals)
      changeMealTemplates(parsed.mealTemplates)
      changeRecipes(parsed.recipes)
      saveDietaryPreferences(parsed.dietaryPreferences)
      finishImport(parsed)
    } catch {
      setImportStatus(t('logger.importStatus.failed'))
    }
  }

  function finishImport(parsed) {
    if (parsed.hasGoals) {
      setGoalDraft(parsed.goals)
      onNutritionGoalsChange(parsed.goals)
    }

    setImportStatus(t('logger.importStatus.success'))
  }

  return (
    <article className={`panel meals-panel nutrition-panel is-panel-${initialPanel}`} id="maltider">
      <div className="panel-heading">
        <div>
          <p className="eyebrow">{t('logger.eyebrow')}</p>
          <h2>{t('logger.title')}</h2>
        </div>
      </div>

      <nav className="nutrition-date-nav" aria-label={t('logger.dateNavAria')}>
        <button className="secondary-button" type="button" onClick={() => changeSelectedDate(addDays(selectedMealDate, -1))}>
          {t('logger.previousDay')}
        </button>
        <button className="secondary-button" type="button" onClick={() => changeSelectedDate(getTodayDateString())}>
          {t('today')}
        </button>
        <button className="secondary-button" type="button" onClick={() => changeSelectedDate(addDays(selectedMealDate, 1))}>
          {t('logger.nextDay')}
        </button>
        <label className="field">
          <span>{t('logger.selectedDate')}</span>
          <input type="date" value={selectedMealDate} onChange={(event) => changeSelectedDate(event.target.value)} />
        </label>
      </nav>

      <div className="segmented-control nutrition-view-toggle" aria-label={t('logger.viewToggleAria')}>
        <button aria-controls="nutrition-view-panel" aria-pressed={nutritionViewMode === 'day'} className={nutritionViewMode === 'day' ? 'active' : ''} type="button" onClick={() => setNutritionViewMode('day')}>
          {t('logger.views.day')}
        </button>
        <button aria-controls="nutrition-view-panel" aria-pressed={nutritionViewMode === 'week'} className={nutritionViewMode === 'week' ? 'active' : ''} type="button" onClick={() => setNutritionViewMode('week')}>
          {t('logger.views.week')}
        </button>
        <button aria-controls="nutrition-view-panel" aria-pressed={nutritionViewMode === 'month'} className={nutritionViewMode === 'month' ? 'active' : ''} type="button" onClick={() => setNutritionViewMode('month')}>
          {t('logger.views.month')}
        </button>
        <button aria-controls="nutrition-view-panel" aria-pressed={nutritionViewMode === 'planner'} className={nutritionViewMode === 'planner' ? 'active' : ''} type="button" onClick={() => setNutritionViewMode('planner')}>
          {t('logger.views.planner')}
        </button>
        <button aria-controls="nutrition-view-panel" aria-pressed={nutritionViewMode === 'generator'} className={nutritionViewMode === 'generator' ? 'active' : ''} type="button" onClick={() => setNutritionViewMode('generator')}>
          {t('logger.views.generator')}
        </button>
        <button aria-controls="nutrition-view-panel" aria-pressed={nutritionViewMode === 'recipes'} className={nutritionViewMode === 'recipes' ? 'active' : ''} type="button" onClick={() => setNutritionViewMode('recipes')}>
          {t('recipes')}
        </button>
      </div>

      <section id="nutrition-view-panel" aria-label={t('logger.activeViewAria')}>
        <Suspense fallback={<div className="lazy-section-fallback" role="status">{t('logger.loadingView')}</div>}>
          {nutritionViewMode === 'day' ? (
            <NutritionDashboard
              date={selectedMealDate}
              meals={nutritionMeals}
              nutritionGoals={normalizedGoals}
            />
          ) : nutritionViewMode === 'week' ? (
            <WeeklyNutritionDashboard
              date={selectedMealDate}
              meals={nutritionMeals}
              nutritionGoals={normalizedGoals}
              onDateChange={changeSelectedDate}
            />
          ) : nutritionViewMode === 'month' ? (
            <MonthlyNutritionDashboard
              date={selectedMealDate}
              meals={nutritionMeals}
              nutritionGoals={normalizedGoals}
              weights={weights}
              onDateChange={changeSelectedDate}
            />
          ) : nutritionViewMode === 'planner' ? (
            <FeatureEntryGate entryId={MEAL_CALENDAR_ENTRY_ID} feature="mealCalendar">
            <WeeklyMealPlanner
              isAdmin={isAdmin}
              onCalendarBack={onCalendarBack}
              calendarNavigationId={navigationIntent?.panel === 'plan' ? navigationIntent.id : null}
              dietaryPreferences={dietaryPreferences}
              meals={normalizedMeals}
              nutritionGoals={normalizedGoals}
              recipes={recipes}
              templates={mealTemplates}
              onMealsChange={onMealsChange}
            />
            </FeatureEntryGate>
          ) : nutritionViewMode === 'generator' ? (
            <AIMealGenerator
              dietaryPreferences={dietaryPreferences}
              nutritionGoals={normalizedGoals}
              recipes={recipes}
              templates={mealTemplates}
            />
          ) : (
            <RecipeManager
              dietaryPreferences={dietaryPreferences}
              recipes={recipes}
              onRecipesChange={changeRecipes}
              onTemplateCreate={createTemplateFromRecipe}
            />
          )}
        </Suspense>
      </section>

      <NutritionActionPlan
        date={selectedMealDate}
        dietaryPreferences={dietaryPreferences}
        meals={nutritionMeals}
        nutritionGoals={normalizedGoals}
        templates={mealTemplates}
        weights={weights}
        onAddTemplate={addTemplateFromRecommendation}
      />

      <DietaryPreferencesPanel
        dietaryPreferences={dietaryPreferences}
        onClear={resetDietaryPreferences}
        onSave={saveDietaryPreferences}
      />

      <MealReviewPanel
        entries={mealQualityReview.entries}
        onEditMeal={editMeal}
      />

      <MealQuickAdd
        dietaryPreferences={dietaryPreferences}
        meals={normalizedMeals}
        selectedMealDate={selectedMealDate}
        templates={mealTemplates}
        onMealsChange={onMealsChange}
        onTemplatesChange={changeMealTemplates}
      />

      {mealTemplateStatus && (
        <div className="nutrition-edit-status" role="status" aria-live="polite">
          <span>{mealTemplateStatus}</span>
        </div>
      )}

      {lastMealEdit && (
        <div className="nutrition-edit-status" role="status" aria-live="polite">
          <span>{t('logger.mealUpdated')}</span>
          <button className="secondary-button" type="button" onClick={undoLastMealEdit}>
            {t('logger.undo')}
          </button>
        </div>
      )}

      <div id="nutrition-meal-editor" className="nutrition-meal-editor-panel">
        {editingMealId ? (
          <MealEditForm
            draft={draft}
            errors={errors}
            onCancel={() => resetDraft()}
            onChange={handleDraftChange}
            onNutritionChange={handleNutritionOverrideChange}
            onResetAutomatic={resetAutomaticAnalysis}
            onSubmit={(event) => {
              event.preventDefault()
              const nextErrors = validateMealEditDraft(draft)

              setErrors(nextErrors)

              if (Object.keys(nextErrors).length === 0) {
                handleSubmitMeal(event)
              }
            }}
          />
        ) : (
          <MealEditor
            draft={draft}
            errors={errors}
            isEditing={Boolean(editingFavoriteId)}
            onCancel={() => resetDraft()}
            onChange={handleDraftChange}
            onReset={() => resetDraft()}
            onSubmit={handleSubmitMeal}
          />
        )}
      </div>

      <div className="nutrition-panel-daily-summary">
        <DailyNutritionSummary summary={dailySummary} />
      </div>

      <div className="nutrition-panel-goals">
        <NutritionGoalsPanel
          draft={goalDraft}
          errors={goalErrors}
          proteinDistributionPlan={proteinDistributionPlan}
          suggestedCalorieGoal={suggestedCalorieGoal}
          suggestedProteinGoal={suggestedProteinGoal}
          onChange={(key, value) => setGoalDraft((current) => ({ ...current, [key]: value }))}
          onClear={clearGoals}
          onCancel={() => setGoalDraft(normalizedGoals)}
          onSave={saveGoals}
          onUseSuggestedCalorieGoal={() => applySuggestedGoal('calories', suggestedCalorieGoal?.suggestedGoal)}
          onUseSuggestedProteinGoal={() => applySuggestedGoal('protein', suggestedProteinGoal?.recommendedGrams)}
        />
      </div>

      <div className="nutrition-panel-weekly-analysis">
        <WeeklyNutritionAnalysis
          week={weekAnalysis}
          weekStart={weekStart}
          onWeekChange={setWeekStart}
        />
      </div>

      <div className="nutrition-panel-insights">
        <NutritionInsights insights={insights} />
      </div>

      <div className="nutrition-panel-favorites">
        <FavoriteMeals
          favorites={visibleFavorites}
          headingRef={favoritesHeadingRef}
          search={favoriteSearch}
          onAddFavorite={addFavoriteAsMeal}
          onDeleteFavorite={deleteFavorite}
          onEditFavorite={editFavorite}
          onSearchChange={setFavoriteSearch}
        />
      </div>

      <div className="nutrition-panel-import-export">
        <NutritionImportExport
          fileInputRef={fileInputRef}
          importButtonRef={importButtonRef}
          importStatus={importStatus}
          onExport={exportNutrition}
          onFileChange={importNutrition}
          onOpenImport={() => fileInputRef.current?.click()}
        />
      </div>

      <div id="nutrition-scanner-v2" className={`scanner-tool${initialPanel === 'scanner' || navigationIntent?.panel === 'scanner' ? ' scanner-tool-focused' : ' scanner-tool-embedded'}`}>
        <Suspense fallback={<div className="photo-meal-tool" role="status">{t('logger.loadingScanner')}</div>}>
          <NutritionScannerV2
            analysisDate={selectedMealDate}
            meals={normalizedMeals}
            onMealSaved={handleScannerMealSaved}
            onMealsChange={onMealsChange}
            selectedMealDate={selectedMealDate}
            userId={userId}
          />
        </Suspense>
      </div>

      {import.meta.env.DEV && (
        <details className="legacy-photo-analysis">
          <summary>{t('logger.legacyPhotoAnalysis')}</summary>
          <div className="nutrition-panel-photo-analysis">
            <PhotoAnalysis
              displayPhotoMeals={displayPhotoMeals}
              foodPhotoPreview={foodPhotoPreview}
              handleFoodPhotoChange={handleFoodPhotoChange}
              onAnalyzePhotoMeal={onAnalyzePhotoMeal}
              photoAnalysisStatus={photoAnalysisStatus}
            />
          </div>
        </details>
      )}

      <div className="nutrition-panel-weekly-report">
        <MealWeeklyReport weekSummary={weekSummary} />
      </div>

      <div className="nutrition-panel-history-tools">
        <MealHistoryTools
          importSummary={importSummary}
          showClearHistoryConfirm={showClearMealHistoryConfirm}
          onCancelClearHistory={onCancelClearMealHistory}
          onClearHistory={onClearMealHistory}
          onCreateDemoMealDay={onCreateDemoMealDay}
          onExportHistory={onExportMealHistory}
          onImportHistory={onImportMealHistory}
          onShowClearHistory={onShowClearMealHistory}
        />
      </div>

      <div className="nutrition-panel-history">
        <MealHistory
          filters={filters}
          headingRef={mealHistoryHeadingRef}
          historyRange={historyRange}
          historySummary={mealHistorySummary}
          historyRangeOptions={historyRangeOptions}
          meals={visibleMeals}
          onClearFilters={() => setFilters(defaultFilters)}
          onCopyMeal={copyMeal}
          onDeleteMeal={deleteMeal}
          onEditMeal={editMeal}
          onFilterChange={(key, value) => setFilters((current) => ({ ...current, [key]: value }))}
          onHistoryRangeChange={setHistoryRange}
          onSaveFavorite={saveFavorite}
          onSaveTemplate={saveMealTemplate}
        />
      </div>
      {confirmRequest && (
        <ConfirmDialog
          confirmLabel={t(`logger.confirmDialog.${confirmRequest.kind}.confirm`)}
          description={t(`logger.confirms.${confirmRequest.kind}`)}
          fallbackFocusRef={confirmRequest.kind === 'deleteMeal' ? mealHistoryHeadingRef : confirmRequest.kind === 'deleteFavorite' ? favoritesHeadingRef : confirmRequest.kind === 'replaceImport' ? importButtonRef : undefined}
          title={t(`logger.confirmDialog.${confirmRequest.kind}.title`)}
          onCancel={cancelConfirm}
          onConfirm={runConfirmed}
        />
      )}
      {pendingImport && (
        <ImportModeDialog
          fallbackFocusRef={importButtonRef}
          summary={t('logger.prompts.importSummary', {
            mealCount: pendingImport.summary.mealCount,
            favoriteCount: pendingImport.summary.favoriteCount,
            mealTemplateCount: pendingImport.summary.mealTemplateCount,
            recipeCount: pendingImport.summary.recipeCount,
            goalsLabel: pendingImport.summary.hasGoals ? t('logger.prompts.hasGoals') : t('logger.prompts.noGoals'),
          })}
          onCancel={cancelImport}
          onConfirm={applyImport}
        />
      )}
      {dateTimeRequest && (
        <DateTimeDialog
          initialDate={selectedMealDate}
          initialTime={getCurrentTimeString()}
          saveLabel={t(dateTimeRequest.kind === 'copy' ? 'logger.dateTimeDialog.copy' : 'logger.dateTimeDialog.add')}
          title={t(dateTimeRequest.kind === 'copy' ? 'logger.dateTimeDialog.copyTitle' : 'logger.dateTimeDialog.favoriteTitle', { name: dateTimeRequest.item.name })}
          onCancel={() => setDateTimeRequest(null)}
          onSave={saveDateTimeRequest}
        />
      )}
    </article>
  )
}

export default MealLogger

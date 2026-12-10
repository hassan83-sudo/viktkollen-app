import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import ConfirmDialog from './a11y/ConfirmDialog.jsx'
import { useFocusAfterConfirm } from './a11y/useFocusAfterConfirm.js'
import {
  addLocalDays,
  addManualShoppingListItem,
  addPlannedMeal,
  buildMealPlanInsights,
  buildMealPlanSuggestions,
  buildPlannedDaySummary,
  buildPlannedWeekSummary,
  categorizeShoppingListItems,
  clearCheckedShoppingListItems,
  clearMealPlanWeek,
  clearShoppingListWeek,
  copyPlannedDay,
  createPlannedMealFromDraft,
  createPlannedMealFromTemplate,
  filterTemplatesByDietaryPreferences,
  filterRecipes,
  formatShoppingListForClipboard,
  getLocalDateString,
  getMealPlanWeek,
  getMealPlanWeekDates,
  getMealPlanWeekLabel,
  getMealPlanWeekStart,
  getShoppingList,
  normalizeMealTemplates,
  plannedMealToMeal,
  plannedMealTypes,
  readMealPlans,
  readShoppingLists,
  recipeToPlannedMeal,
  removePlannedMeal,
  removeShoppingListItem,
  toggleShoppingListItem,
  updatePlannedMeal,
  updateShoppingListFromMealPlan,
  writeMealPlans,
  writeShoppingLists,
} from '../services/nutrition/nutritionEngine.js'

const dayNames = ['Måndag', 'Tisdag', 'Onsdag', 'Torsdag', 'Fredag', 'Lördag', 'Söndag']
const primaryMealTypes = ['Frukost', 'Lunch', 'Middag', 'Kvällsmål']
function monthDates(month) {
  const [year, number] = month.split('-').map(Number)
  const offset = (new Date(year, number - 1, 1).getDay() + 6) % 7
  const last = new Date(year, number, 0).getDate()
  return Array.from({ length: offset + last }, (_, index) => {
    const day = index - offset + 1
    return day < 1 ? null : `${year}-${String(number).padStart(2, '0')}-${String(day).padStart(2, '0')}`
  })
}
function shiftMonth(month, offset) {
  const [year, number] = month.split('-').map(Number)
  const date = new Date(year, number - 1 + offset, 1)
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`
}

function formatNumber(value, suffix) {
  return Number.isFinite(value) && value > 0
    ? `${Math.round(value).toLocaleString('sv-SE')} ${suffix}`
    : `Saknas`
}

function emptyDraft(date) {
  return {
    date,
    ingredients: '',
    mealType: 'Lunch',
    notes: '',
    scheduledTime: '',
    text: '',
    title: '',
  }
}

function splitIngredientInput(value) {
  return String(value || '')
    .split(/[\n,]/)
    .map((item) => item.trim())
    .filter(Boolean)
}

function PlannedMealCard({
  meal,
  onEdit,
  onMove,
  onRegister,
  onRemove,
  weekDates,
}) {
  const [moveDate, setMoveDate] = useState(meal.date)
  const [showDetails, setShowDetails] = useState(false)

  return (
    <article className="planned-meal-card">
      <button type="button" className="planned-meal-heading" aria-expanded={showDetails} onClick={() => setShowDetails(current => !current)} style={{width:"100%",textAlign:"left",background:"transparent",border:0,color:"inherit",padding:0,overflowWrap:"anywhere"}}>
        <div>
          <span className="nutrition-pill">{meal.mealType}</span>
          <h5>{meal.title}</h5>
        </div>
        <span>{meal.scheduledTime || 'Tid saknas'}</span>
      </button>
      <div hidden={!showDetails} style={{display:showDetails ? undefined : 'none'}}>
      <p>{meal.text || 'Ingen beskrivning.'}</p>
      <dl className="meal-template-preview">
        <div><dt>Planerat protein</dt><dd>{formatNumber(meal.nutritionPreview?.protein, 'g')}</dd></div>
        <div><dt>Planerade kalorier</dt><dd>{formatNumber(meal.nutritionPreview?.calories, 'kcal')}</dd></div>
      </dl>
      {meal.ingredients.length > 0 && <small>Ingredienser: {meal.ingredients.join(', ')}</small>}
      <div className="meal-planner-inline-actions">
        <label className="field">
          <span>Flytta till</span>
          <select
            aria-label={`Flytta ${meal.title} till dag`}
            value={moveDate}
            onChange={(event) => setMoveDate(event.target.value)}
          >
            {weekDates.map((date) => <option key={date} value={date}>{date}</option>)}
          </select>
        </label>
        <button className="secondary-button" type="button" onClick={() => onMove(meal.id, moveDate)}>Flytta</button>
      </div>
      <div className="nutrition-actions">
        <button type="button" onClick={() => onRegister(meal)}>Registrera som måltid</button>
        <button className="secondary-button" type="button" onClick={() => { onEdit(meal); setShowDetails(false) }}>Redigera</button>
        <button className="secondary-button danger-button" type="button" aria-label={`Ta bort ${meal.title}`} onClick={() => onRemove(meal.id)}>Ta bort</button>
      </div>
      </div>
    </article>
  )
}

function PlannedMealForm({
  draft,
  errors,
  mode,
  onCancel,
  onChange,
  onSubmit,
  weekDates,
}) {
  const errorId = (field) => `planned-meal-${field}-error`

  return (
    <form className="meal-planner-form" onSubmit={onSubmit}>
      <div className="meal-template-form-grid">
        <label className="field">
          <span>Titel</span>
          <input
            aria-describedby={errors.title ? errorId('title') : undefined}
            aria-invalid={errors.title ? 'true' : undefined}
            value={draft.title}
            onChange={(event) => onChange('title', event.target.value)}
          />
          {errors.title && <small className="form-error" id={errorId('title')}>{errors.title}</small>}
        </label>
        <label className="field">
          <span>Datum</span>
          <select
            aria-describedby={errors.date ? errorId('date') : undefined}
            aria-invalid={errors.date ? 'true' : undefined}
            value={draft.date}
            onChange={(event) => onChange('date', event.target.value)}
          >
            {weekDates.map((date) => <option key={date} value={date}>{date}</option>)}
          </select>
          {errors.date && <small className="form-error" id={errorId('date')}>{errors.date}</small>}
        </label>
        <label className="field">
          <span>Måltidstyp</span>
          <select value={draft.mealType} onChange={(event) => onChange('mealType', event.target.value)}>
            {[...primaryMealTypes, ...plannedMealTypes.filter((type) => !primaryMealTypes.includes(type))].map((type) => <option key={type} value={type}>{type === 'Kvällsmål' ? 'Kvällsmat' : type}</option>)}
          </select>
        </label>
      </div>
      <label className="field">
        <span>Ingredienser</span>
        <textarea rows="2" value={draft.ingredients} onChange={(event) => onChange('ingredients', event.target.value)} placeholder="500 g kyckling, 1 kg potatis" />
      </label>
      <label className="field">
        <span>Anteckning</span>
        <input value={draft.notes} onChange={(event) => onChange('notes', event.target.value)} />
      </label>
      <div className="nutrition-actions">
        <button type="submit">{mode === 'edit' ? 'Spara ändring' : 'Spara måltid'}</button>
        <button className="secondary-button" type="button" onClick={onCancel}>Avbryt</button>
      </div>
    </form>
  )
}

function ShoppingListPanel({
  list,
  onAddManualItem,
  onClearChecked,
  onClearList,
  onCopy,
  onRemoveItem,
  onToggleItem,
  onUpdateFromPlan,
  status,
}) {
  const [manualItem, setManualItem] = useState('')
  const groups = useMemo(() => categorizeShoppingListItems(list.items), [list.items])

  return (
    <section className="nutrition-card shopping-list-panel" aria-labelledby="shopping-list-title">
      <div className="nutrition-card-heading">
        <div>
          <p className="eyebrow">Inköpslista</p>
          <h3 id="shopping-list-title">Veckans varor</h3>
        </div>
        <div className="nutrition-actions">
          <button type="button" onClick={onUpdateFromPlan}>{list.items.length ? 'Uppdatera från plan' : 'Generera inköpslista'}</button>
          <button className="secondary-button" type="button" onClick={onCopy}>Kopiera inköpslista</button>
        </div>
      </div>
      {status && <p className="nutrition-edit-status" role="status" aria-live="polite">{status}</p>}
      <form
        className="shopping-list-manual-form"
        onSubmit={(event) => {
          event.preventDefault()
          onAddManualItem(manualItem)
          setManualItem('')
        }}
      >
        <label className="field">
          <span>Lägg till egen vara</span>
          <input value={manualItem} onChange={(event) => setManualItem(event.target.value)} placeholder="t.ex. kaffe" />
        </label>
        <button className="secondary-button" type="submit">Lägg till vara</button>
      </form>
      {groups.length ? groups.map((group) => (
        <section className="shopping-list-category" key={group.category}>
          <h4>{group.category}</h4>
          <ul>
            {group.items.map((item) => (
              <li key={item.id}>
                <label>
                  <input checked={item.checked} type="checkbox" onChange={() => onToggleItem(item.id)} />
                  <span>{item.name}{item.quantity !== null && item.unit ? ` – ${item.quantity.toLocaleString('sv-SE')} ${item.unit}` : ''}</span>
                </label>
                <details>
                  <summary>Källa</summary>
                  <span>{item.manual ? 'Manuell vara' : `${item.sourcePlannedMealIds.length} planerade måltider`}</span>
                </details>
                <button className="secondary-button danger-button" type="button" aria-label={`Ta bort ${item.name}`} onClick={() => onRemoveItem(item.id)}>Ta bort</button>
              </li>
            ))}
          </ul>
        </section>
      )) : (
        <div className="nutrition-empty">
          <strong>Ingen inköpslista ännu.</strong>
          <span>Generera listan från veckoplanens ingredienser.</span>
        </div>
      )}
      <div className="nutrition-actions">
        <button className="secondary-button" type="button" onClick={onClearChecked}>Rensa markerade</button>
        <button className="secondary-button danger-button" type="button" onClick={onClearList}>Rensa inköpslista</button>
      </div>
    </section>
  )
}

function WeeklyMealPlanner({
  calendarNavigationId,
  dietaryPreferences,
  isAdmin = false,
  onCalendarBack,
  meals,
  nutritionGoals,
  onMealsChange,
  recipes = [],
  templates,
}) {
  const { t: tConfirm } = useTranslation('confirm')
  useEffect(() => {
    if (!calendarNavigationId) return undefined
    let secondFrame = 0
    const firstFrame = window.requestAnimationFrame(() => {
      secondFrame = window.requestAnimationFrame(() => {
        document.getElementById('matkalender-calendar')?.scrollIntoView({ behavior: 'instant', block: 'start' })
      })
    })
    return () => {
      window.cancelAnimationFrame(firstFrame)
      if (secondFrame) window.cancelAnimationFrame(secondFrame)
    }
  }, [calendarNavigationId])

  const [plans, setPlans] = useState(() => readMealPlans())
  const [shoppingLists, setShoppingLists] = useState(() => readShoppingLists())
  const [weekStart, setWeekStart] = useState(() => getMealPlanWeekStart())
  const [visibleMonth, setVisibleMonth] = useState(() => getLocalDateString().slice(0, 7))
  const maxCalendarMonth = '2030-12'
  const minCalendarMonth = getLocalDateString().slice(0, 7)
  const calendarYears = Array.from({ length: 2030 - Number(minCalendarMonth.slice(0, 4)) + 1 }, (_, index) => Number(minCalendarMonth.slice(0, 4)) + index)

  const [draft, setDraft] = useState(() => emptyDraft(getLocalDateString()))
  const [expandedMealType, setExpandedMealType] = useState(null)
  const [quickType, setQuickType] = useState(null)
  const [quickTitle, setQuickTitle] = useState('')
  const [quickEdit, setQuickEdit] = useState(null)
  const [showFullForm, setShowFullForm] = useState(false)
  const [showRecipes, setShowRecipes] = useState(false)
  const [editingMealId, setEditingMealId] = useState('')
  const [errors, setErrors] = useState({})
  const [recipeSearch, setRecipeSearch] = useState('')
  const [templateSearch, setTemplateSearch] = useState('')
  const [copySourceDate, setCopySourceDate] = useState('')
  const [copyTargetDate, setCopyTargetDate] = useState('')
  const [copyScope, setCopyScope] = useState('date')
  const [copyMode, setCopyMode] = useState('append')
  const [status, setStatus] = useState('')
  const [shoppingStatus, setShoppingStatus] = useState('')
  const [registeringId, setRegisteringId] = useState('')
  // A11Y-8X5: the pending confirmation ({ kind, ... }) for ConfirmDialog.
  // When a planned meal card is gone, focus goes to the same day's
  // "Lägg till måltid" (dayAddButtons, one per date).
  const [confirmRequest, setConfirmRequest] = useState(null)
  const dayAddButtons = useRef({})
  const confirmFocusTarget = useRef(null)
  const focusAfterConfirm = useFocusAfterConfirm()

  const calendarDates = useMemo(() => monthDates(visibleMonth), [visibleMonth])
  const calendarMeals = useMemo(() => Object.fromEntries(
    calendarDates.filter(Boolean).map(date => [date, getMealPlanWeek(plans, getMealPlanWeekStart(date)).days[date] || []])
  ), [calendarDates, plans])
  const week = useMemo(() => getMealPlanWeek(plans, weekStart), [plans, weekStart])
  const weekDates = useMemo(() => getMealPlanWeekDates(weekStart), [weekStart])
  const summary = useMemo(() => buildPlannedWeekSummary(week, nutritionGoals), [nutritionGoals, week])
  const insights = useMemo(() => buildMealPlanInsights(week, nutritionGoals), [nutritionGoals, week])
  const suggestions = useMemo(
    () => buildMealPlanSuggestions({ dietaryPreferences, goals: nutritionGoals, templates, week }),
    [dietaryPreferences, nutritionGoals, templates, week],
  )
  const shoppingList = useMemo(() => getShoppingList(shoppingLists, weekStart), [shoppingLists, weekStart])
  const normalizedTemplates = useMemo(() => normalizeMealTemplates(templates), [templates])
  const compatibleTemplateIds = useMemo(
    () => new Set(filterTemplatesByDietaryPreferences(normalizedTemplates, dietaryPreferences).map((template) => template.id)),
    [dietaryPreferences, normalizedTemplates],
  )
  const visibleTemplates = useMemo(() => {
    const search = templateSearch.trim().toLocaleLowerCase('sv-SE')
    return normalizedTemplates
      .filter((template) => !search || [template.name, template.text, template.mealType].join(' ').toLocaleLowerCase('sv-SE').includes(search))
      .sort((first, second) => Number(!compatibleTemplateIds.has(first.id)) - Number(!compatibleTemplateIds.has(second.id)))
      .slice(0, 8)
  }, [compatibleTemplateIds, normalizedTemplates, templateSearch])
  const visibleRecipes = useMemo(
    () => filterRecipes(recipes, { search: recipeSearch, sort: 'updated' }).slice(0, 8),
    [recipeSearch, recipes],
  )

  function changeCalendarMonth(nextMonth) {
    if (nextMonth < minCalendarMonth || nextMonth > maxCalendarMonth) return
    setVisibleMonth(nextMonth)
    const selectedDate = nextMonth === minCalendarMonth ? getLocalDateString() : `${nextMonth}-01`
    setWeekStart(getMealPlanWeekStart(selectedDate))
    resetForm(selectedDate)
  }

  function savePlans(nextPlans) {
    const saved = writeMealPlans(nextPlans)
    setPlans(saved)
    return saved
  }

  function saveShoppingLists(nextLists) {
    const saved = writeShoppingLists(nextLists)
    setShoppingLists(saved)
    return saved
  }

  function resetForm(date = weekDates[0]) {
    setQuickType(null)
    setQuickEdit(null)
    setQuickTitle('')
    setShowFullForm(false)
    setDraft(emptyDraft(date))
    setEditingMealId('')
    setErrors({})
  }

  function changeDraft(key, value) {
    setDraft((current) => ({ ...current, [key]: value }))
  }

  function addTemplate(template, date = draft.date) {
    const result = createPlannedMealFromTemplate(template, { date })
    if (!result.meal) return
    savePlans(addPlannedMeal(plans, getMealPlanWeekStart(result.meal.date), result.meal))
    setStatus(`${result.meal.title} lades till i planen.`)
  }

  function addRecipe(recipe, date = draft.date) {
    const result = recipeToPlannedMeal(recipe, { date })
    if (!result.meal) return
    savePlans(addPlannedMeal(plans, getMealPlanWeekStart(result.meal.date), result.meal))
    setStatus(`${result.meal.title} lades till från recept.`)
  }

  function submitDraft(event) {
    event.preventDefault()
    const result = createPlannedMealFromDraft({
      ...draft,
      ingredients: splitIngredientInput(draft.ingredients),
    })
    setErrors(result.errors)
    if (!result.meal) {
      window.requestAnimationFrame(() => {
        const invalidField = document.querySelector('#matkalender-meal-form [aria-invalid="true"]')
        invalidField?.scrollIntoView({ behavior: 'smooth', block: 'center' })
        invalidField?.focus({ preventScroll: true })
      })
      return
    }

    if (editingMealId) {
      savePlans(updatePlannedMeal(plans, getMealPlanWeekStart(result.meal.date), editingMealId, result.meal))
      setStatus('Planerad måltid uppdaterad.')
    } else {
      savePlans(addPlannedMeal(plans, getMealPlanWeekStart(result.meal.date), result.meal))
      setStatus('Planerad måltid tillagd.')
    }
    setWeekStart(getMealPlanWeekStart(result.meal.date))
    setVisibleMonth(result.meal.date.slice(0, 7))
    setExpandedMealType(result.meal.mealType)
    resetForm(result.meal.date)
  }

  function saveQuickMeal(event, type) {
    event.preventDefault()
    if (!quickTitle.trim()) return
    if (quickEdit) {
      editMeal(quickEdit, quickTitle.trim())
      setQuickEdit(null)
      setQuickType(null)
      setQuickTitle('')
      return
    }
    const result = createPlannedMealFromDraft({ ...emptyDraft(draft.date), mealType: type, title: quickTitle.trim(), ingredients: [] })
    if (!result.meal) { setStatus('Måltiden kunde inte sparas.'); return }
    savePlans(addPlannedMeal(plans, getMealPlanWeekStart(result.meal.date), result.meal))
    setWeekStart(getMealPlanWeekStart(result.meal.date))
    setExpandedMealType(type)
    setQuickType(null)
    setQuickTitle('')
    setStatus('Planerad måltid tillagd.')
  }

  function editMeal(meal, title) {
    if (typeof title === "string") {
      savePlans(updatePlannedMeal(plans, getMealPlanWeekStart(meal.date), meal.id, { title, ...(meal.text === meal.title ? { text: title } : {}) }))
      setStatus("Planerad måltid uppdaterad.")
      return
    }
    setShowFullForm(false)
    setQuickEdit(meal)
    setQuickType(meal.mealType === 'Kvällsmat' ? 'Kvällsmål' : meal.mealType)
    setQuickTitle(meal.title)
  }

  function plannedMealDate(mealId) {
    return Object.entries(week.days || {}).find(([, dayMeals]) => dayMeals.some((meal) => meal.id === mealId))?.[0] || ''
  }

  function removeMeal(mealId) {
    setConfirmRequest({ date: plannedMealDate(mealId), id: mealId, kind: 'removeMeal' })
  }

  function moveMeal(mealId, targetDate) {
    savePlans(updatePlannedMeal(plans, weekStart, mealId, { date: targetDate }))
    setStatus('Planerad måltid flyttad.')
  }

  function copyDay() {
    if (!copySourceDate) return
    if (copyMode === 'replace') {
      setConfirmRequest({ kind: 'copyReplace' })
      return
    }
    copyDayConfirmed()
  }

  function copyDayConfirmed() {
    savePlans(copyPlannedDay(plans, weekStart, copySourceDate, { date: copyTargetDate, mode: copyMode, scope: copyScope }))
    setStatus('Dagens plan kopierades.')
  }

  function registerAsMeal(plannedMeal) {
    if (registeringId) return
    setRegisteringId(plannedMeal.id)
    const meal = plannedMealToMeal(plannedMeal)
    if (!meal) {
      setStatus('Måltiden kunde inte registreras.')
      setRegisteringId('')
      return
    }
    onMealsChange([meal, ...meals])
    setStatus('Planerad måltid registrerades som faktisk måltid.')
    setRegisteringId('')
    // The meal is registered; the dialog asks whether to also remove it
    // from the plan (Avbryt keeps it).
    setConfirmRequest({ date: plannedMeal.date, id: plannedMeal.id, kind: 'removeRegistered' })
  }

  function clearWeek() {
    setConfirmRequest({ kind: 'clearWeek' })
  }

  // Runs the confirmed action; each case is the code that used to follow
  // window.confirm.
  function runConfirmed() {
    const request = confirmRequest
    setConfirmRequest(null)
    if (!request) return
    if (request.kind === 'removeMeal' || request.kind === 'removeRegistered') {
      confirmFocusTarget.current = dayAddButtons.current[request.date] || null
      focusAfterConfirm(confirmFocusTarget)
      savePlans(removePlannedMeal(plans, weekStart, request.id))
      if (request.kind === 'removeMeal') setStatus('Planerad måltid borttagen.')
    } else if (request.kind === 'copyReplace') {
      copyDayConfirmed()
    } else if (request.kind === 'clearWeek') {
      savePlans(clearMealPlanWeek(plans, weekStart))
      setStatus('Veckoplanen rensades.')
    } else if (request.kind === 'clearShopping') {
      saveShoppingLists(clearShoppingListWeek(shoppingLists, weekStart))
      setShoppingStatus('Inköpslistan rensades.')
    }
  }

  function updateShopping() {
    const result = updateShoppingListFromMealPlan(shoppingLists, week)
    saveShoppingLists(result.lists)
    setShoppingStatus(result.summary)
  }

  function toggleShopping(itemId) {
    const nextList = toggleShoppingListItem(shoppingList, itemId)
    saveShoppingLists({ ...shoppingLists, weeks: { ...shoppingLists.weeks, [weekStart]: nextList } })
  }

  function addManualItem(name) {
    const nextList = addManualShoppingListItem(shoppingList, { name })
    saveShoppingLists({ ...shoppingLists, weeks: { ...shoppingLists.weeks, [weekStart]: nextList } })
    setShoppingStatus('Vara tillagd.')
  }

  function removeShoppingItem(itemId) {
    const nextList = removeShoppingListItem(shoppingList, itemId)
    saveShoppingLists({ ...shoppingLists, weeks: { ...shoppingLists.weeks, [weekStart]: nextList } })
  }

  function clearChecked() {
    const nextList = clearCheckedShoppingListItems(shoppingList)
    saveShoppingLists({ ...shoppingLists, weeks: { ...shoppingLists.weeks, [weekStart]: nextList } })
    setShoppingStatus('Markerade varor rensades.')
  }

  function clearShopping() {
    setConfirmRequest({ kind: 'clearShopping' })
  }

  async function copyShoppingList() {
    const text = formatShoppingListForClipboard(shoppingList)
    try {
      await navigator.clipboard.writeText(text)
      setShoppingStatus('Inköpslistan kopierades.')
    } catch {
      setShoppingStatus(text ? 'Kopiering misslyckades. Markera listan manuellt.' : 'Det finns ingen lista att kopiera.')
    }
  }

  return (
    <section className="nutrition-card weekly-meal-planner" aria-labelledby={isAdmin ? "weekly-meal-planner-title" : undefined} aria-label={isAdmin ? undefined : "Matkalender"}>
        {isAdmin && (
      <div className="nutrition-card-heading">
        <div>
          <p className="eyebrow">Matkalender</p>
          <h3 id="weekly-meal-planner-title">Välj dag och måltid</h3>
        </div>
      </div>

        )}
      <section id="matkalender-calendar" aria-label="Matkalender" style={{ padding: 14, borderRadius: 22, background: 'linear-gradient(150deg,#060b1b,#0a1021)', color: '#fff', border: '1px solid #453065' }}>
        {isAdmin && (
        <header style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16 }}>
          <strong style={{ fontSize: '1.25rem' }}>♧ Matkalender</strong>
          <button type="button" className="secondary-button" aria-label="Lägg till måltid" onClick={() => { setShowFullForm(true); setQuickType(null) }} style={{ borderRadius: '50%', background: '#27e2ed', color: '#04101e', fontSize: 24, minWidth: 44, minHeight: 44 }}>+</button>
        </header>
        )}
        <div style={{ border: '1px solid #7135a2', borderRadius: 20, overflow: 'hidden' }}>
          <nav aria-label="Välj månad" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: 'linear-gradient(90deg,#36114f,#221139)', padding: '9px 12px' }}>
            <button type="button" className="secondary-button" aria-label="Föregående månad" disabled={visibleMonth <= minCalendarMonth} onClick={() => changeCalendarMonth(shiftMonth(visibleMonth,-1))}>‹</button>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
              <strong style={{ textTransform: 'capitalize', fontSize: 13 }}>{new Date(Number(visibleMonth.slice(0,4)), Number(visibleMonth.slice(5))-1, 1).toLocaleDateString('sv-SE',{month:'long'})}</strong>
              <select aria-label="Välj år" value={visibleMonth.slice(0, 4)} onChange={(event) => changeCalendarMonth(`${event.target.value}-${visibleMonth.slice(5)}`)} style={{ maxWidth: 86, padding: '6px 2px', background: '#221139', color: '#fff', borderRadius: 8 }}>
                {calendarYears.map(year => <option key={year} value={year}>{year}</option>)}
              </select>
            </div>
            <button type="button" className="secondary-button" aria-label="Nästa månad" disabled={visibleMonth >= maxCalendarMonth} onClick={() => changeCalendarMonth(shiftMonth(visibleMonth,1))}>›</button>
          </nav>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7,minmax(0,1fr))', gap: 3, padding: '12px 7px 14px' }}>
            {dayNames.map(name => <strong key={name} style={{ textAlign: 'center', fontSize: 12, color: '#c1cce6' }}>{name.slice(0,3)}</strong>)}
            {calendarDates.map((date,index) => date ? (
              <button key={date} type="button" aria-label={`${date}, ${calendarMeals[date].length} måltider`} aria-pressed={draft.date===date} aria-current={date===getLocalDateString() ? "date" : undefined}
                onClick={() => { setWeekStart(getMealPlanWeekStart(date)); resetForm(date) }}
                style={{ minWidth: 0, minHeight: 39, padding: '4px 0', border: 'none', borderRadius: 10, color: date===getLocalDateString() || draft.date===date?'#fff':new Date(date+'T12:00:00').getDay()===0?'#ff4562':'#f7f8ff', background: date===getLocalDateString()?'#2563eb':draft.date===date?'linear-gradient(135deg,#ab24fb,#7136ec)':'transparent', outline: draft.date===date && date===getLocalDateString() ? '2px solid #93c5fd' : undefined, fontWeight: 700, cursor: 'pointer' }}>
                {Number(date.slice(-2))}{calendarMeals[date].length>0 && <span aria-hidden="true" style={{ display:'block',height:3,width:12,margin:'1px auto',borderRadius:5,background:'#29e5e8' }}/>}
              </button>
            ) : <span key={`empty-${index}`} />)}
          </div>
        </div>
        {isAdmin && (
        <div style={{ marginTop: 14, marginBottom: 10, padding: '10px 14px', borderRadius: 14, background: 'linear-gradient(90deg,#671391,#42145f)', border: '1px solid #b837f4', fontWeight: 700 }}>
          ▣ {new Date(draft.date+'T12:00:00').toLocaleDateString('sv-SE',{weekday:'long',day:'numeric',month:'long'})}
        </div>
        )}
        <div style={{ display: 'grid', gap: 9, marginTop: 14 }}>
          {[
            ['Frukost','🥞','Frukost'],['Lunch','🥗','Lunch'],['Middag','🍲','Middag'],['Kvällsmat','🍓','Kvällsmål']
          ].map(([label,emoji,type]) => (
            <div key={label}>
              <div style={{display:'flex',alignItems:'center',gap:6,minHeight:55,padding:'5px 9px',borderRadius:28,border:'1px solid #48546f',background:'linear-gradient(90deg,#141e33,#080e1e)'}}>
                <button type="button" aria-expanded={expandedMealType===type} aria-controls={`calendar-meals-${type}`} onClick={() => setExpandedMealType(current => current===type ? null : type)} style={{display:'flex',alignItems:'center',gap:14,flex:1,minWidth:0,background:'transparent',border:0,color:'#fff',textAlign:'left'}}>
                  <span aria-hidden="true" style={{fontSize:26}}>{emoji}</span><strong>{label}</strong><span aria-hidden="true" style={{marginLeft:'auto'}}>{expandedMealType===type ? '▴' : '▾'}</span>
                </button>
                <button type="button" aria-label={`Lägg till ${label.toLowerCase()}`} aria-expanded={quickType===type} onClick={() => { setQuickType(current => current===type && !quickEdit ? null : type); setQuickEdit(null); setQuickTitle(''); setShowFullForm(false) }} style={{display:'grid',placeItems:'center',borderRadius:'50%',width:36,height:36,padding:0,background:'#24ddea',color:'#001522',fontSize:26,fontWeight:800}}>+</button>
              </div>
              {quickType===type && <form onSubmit={event => saveQuickMeal(event, type)} style={{display:'flex',flexWrap:'wrap',gap:8,padding:10,border:'1px solid #24ddea',borderRadius:14,marginTop:5}}>
                <textarea rows={2} aria-label={`Skriv ${label.toLowerCase()}`} placeholder="Skriv maten här …" value={quickTitle} onChange={event => setQuickTitle(event.target.value)} required style={{flex:'1 1 60%',minWidth:0,width:0}} />
                <button type="submit" disabled={!quickTitle.trim()} style={{flexShrink:0,background:'#24ddea',color:'#001522',padding:'8px 12px'}}>Spara</button>
                {quickEdit && <button type="button" className="secondary-button" style={{flexBasis:'100%'}} onClick={() => { setQuickEdit(null); setQuickType(null); setQuickTitle('') }}>Avbryt</button>}
              </form>}
              <div id={`calendar-meals-${type}`} hidden={expandedMealType!==type} style={{display: expandedMealType===type ? undefined : 'none'}}>
                {(calendarMeals[draft.date] || []).filter(meal => meal.mealType===type || (type==='Kvällsmål' && meal.mealType==='Kvällsmat')).length ? (calendarMeals[draft.date] || []).filter(meal => meal.mealType===type || (type==='Kvällsmål' && meal.mealType==='Kvällsmat')).map(meal => (
                  <PlannedMealCard key={meal.id} meal={meal} weekDates={weekDates} onEdit={editMeal} onMove={moveMeal} onRegister={registerAsMeal} onRemove={removeMeal} />
                )) : <p style={{padding:'8px 12px'}}>Ingen planerad måltid.</p>}
              </div>
            </div>
          ))}
        </div>
        {isAdmin ? (
        <div style={{ display:'grid',gridTemplateColumns:'repeat(3,minmax(0,1fr))',gap:7,marginTop:18 }}>
          <button type="button" className="secondary-button" aria-current="page">▣ Almanacka</button>
          <button type="button" className="secondary-button" onClick={() => setShowRecipes(current => !current)}>♧ Mina recept</button>
          <button type="button" className="secondary-button" onClick={() => { setShowFullForm(current => !current); setQuickType(null) }}>＋ Lägg till</button>
        </div>
        ) : (
          <label className="field" style={{marginTop:18}}>
            <input aria-label="Sök mat" type="search" placeholder="Sök mat eller recept" value={recipeSearch} onChange={event => { setRecipeSearch(event.target.value); setShowRecipes(Boolean(event.target.value.trim())) }} />
          </label>
        )}
        {!isAdmin && onCalendarBack && (
          <button className="more-hub-back" style={{ marginTop: 8 }} type="button" onClick={onCalendarBack}>← Tillbaka</button>
        )}
      </section>

      {status && <p className="nutrition-edit-status" role="status">{status}</p>}

      <div className="meal-planner-layout">
        <aside className="meal-planner-sidebar">
          <section id="matkalender-meal-form" className="nutrition-card" hidden={!showFullForm} style={{ scrollMarginTop: 16, display: showFullForm ? undefined : 'none' }}>
            <div className="nutrition-card-heading">
              <div>
                <p className="eyebrow">Lägg till</p>
                <h4>Egen planerad måltid</h4>
              </div>
            </div>
            <PlannedMealForm
              draft={draft}
              errors={errors}
              mode={editingMealId ? 'edit' : 'new'}
              weekDates={weekDates}
              onCancel={() => resetForm()}
              onChange={changeDraft}
              onSubmit={submitDraft}
            />
          </section>

          <section className="nutrition-card" hidden={!showFullForm} style={{display:showFullForm ? undefined : 'none'}}>
            <div className="nutrition-card-heading">
              <div>
                <p className="eyebrow">Mallar</p>
                <h4>Lägg till från mall</h4>
              </div>
            </div>
            <label className="field">
              <span>Sök mall</span>
              <input value={templateSearch} onChange={(event) => setTemplateSearch(event.target.value)} />
            </label>
            <div className="meal-planner-template-list">
              {visibleTemplates.map((template) => (
                <article key={template.id}>
                  <strong>{template.name}</strong>
                  <span>{compatibleTemplateIds.has(template.id) ? 'Matchar matval' : 'Kan användas manuellt'}</span>
                  <button className="secondary-button" type="button" onClick={() => addTemplate(template, draft.date || weekDates[0])}>Lägg till</button>
                </article>
              ))}
            </div>
          </section>

          <section id="matkalender-recipes" className="nutrition-card" hidden={!showRecipes} style={{display:showRecipes ? undefined : 'none'}}>
            <div className="nutrition-card-heading">
              <div>
                <p className="eyebrow">Recept</p>
                <h4>Lägg till från recept</h4>
              </div>
            </div>
            {isAdmin && (
              <label className="field">
                <span>Sök recept</span>
                <input value={recipeSearch} onChange={(event) => setRecipeSearch(event.target.value)} />
              </label>
            )}
            <div className="meal-planner-template-list">
              {visibleRecipes.length ? visibleRecipes.map((recipe) => (
                <article key={recipe.id}>
                  <strong>{recipe.name}</strong>
                  <span>{recipe.servings} portioner · {recipe.category}</span>
                  <button className="secondary-button" type="button" onClick={() => addRecipe(recipe, draft.date || weekDates[0])}>Lägg till</button>
                </article>
              )) : (
                <div className="nutrition-empty"><span>Inga recept matchar sökningen.</span></div>
              )}
            </div>
          </section>

        </aside>
      </div>

      {confirmRequest && (
        <ConfirmDialog
          confirmLabel={tConfirm(`planner.${confirmRequest.kind}.confirm`)}
          description={tConfirm(`planner.${confirmRequest.kind}.description`)}
          fallbackFocusRef={confirmFocusTarget}
          title={tConfirm(`planner.${confirmRequest.kind}.title`)}
          onCancel={() => setConfirmRequest(null)}
          onConfirm={runConfirmed}
        />
      )}
    </section>
  )
}

export default WeeklyMealPlanner

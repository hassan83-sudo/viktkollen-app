import { lazy, Suspense, useEffect, useState } from 'react'
import FeatureEntryGate from './billing/FeatureEntryGate.jsx'
import { MEAL_CALENDAR_ENTRY_ID, preloadMealCalendar } from '../services/featureEntry/mealCalendarEntry.js'

const WeeklyMealPlanner = lazy(() => import('./WeeklyMealPlanner.jsx'))

export default function MealCalendarSurface({
  calendarNavigationId,
  isAdmin = false,
  meals,
  nutritionGoals,
  onCalendarBack,
  onMealsChange,
}) {
  const [library, setLibrary] = useState({ dietaryPreferences: {}, recipes: [], templates: [] })

  useEffect(() => {
    void preloadMealCalendar()
    let live = true
    import('../services/nutrition/nutritionEngine.js').then((engine) => {
      if (!live) return
      setLibrary({
        dietaryPreferences: engine.readDietaryPreferences(),
        recipes: engine.readRecipes(),
        templates: engine.readMealTemplates(),
      })
    }).catch(() => {})
    return () => { live = false }
  }, [])

  return (
    <FeatureEntryGate entryId={MEAL_CALENDAR_ENTRY_ID} feature="mealCalendar" onBack={onCalendarBack}>
      <Suspense fallback={null}>
        <WeeklyMealPlanner
          calendarNavigationId={calendarNavigationId}
          dietaryPreferences={library.dietaryPreferences}
          isAdmin={isAdmin}
          meals={meals}
          nutritionGoals={nutritionGoals}
          onCalendarBack={onCalendarBack}
          onMealsChange={onMealsChange}
          recipes={library.recipes}
          templates={library.templates}
        />
      </Suspense>
    </FeatureEntryGate>
  )
}

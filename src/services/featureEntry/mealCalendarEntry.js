import { loadSubscriptionAccess } from '../featureAccess/featureAccessClient.js'
import { preloadFeatureEntry, registerFeatureEntry, scheduleFeatureWarmup } from './featureEntry.js'

export const MEAL_CALENDAR_ENTRY_ID = 'mealCalendar'

registerFeatureEntry(MEAL_CALENDAR_ENTRY_ID, {
  load: () => import('../../components/WeeklyMealPlanner.jsx'),
  loadAccess: () => loadSubscriptionAccess('mealCalendar'),
})

export function preloadMealCalendar() {
  return Promise.all([
    preloadFeatureEntry(MEAL_CALENDAR_ENTRY_ID),
    import('../../components/MealCalendarSurface.jsx').catch(() => null),
  ])
}

export function warmupMealCalendarWhenIdle() {
  return scheduleFeatureWarmup(preloadMealCalendar)
}

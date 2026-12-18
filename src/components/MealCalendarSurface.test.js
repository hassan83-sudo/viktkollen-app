import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8')

describe('Matkalender open path', () => {
  it('preloads the calendar from Home and opens it without MealLogger or hidden nutrition views', () => {
    const home = read('./app/OverviewDashboard.jsx')
    const nutrition = read('./sections/NutritionSection.jsx')
    const surface = read('./MealCalendarSurface.jsx')
    const mealLogger = read('./MealLogger.jsx')
    const app = read('../App.jsx')

    expect(home).toContain('warmupMealCalendarWhenIdle')
    expect(home).toContain('preloadMealCalendar')
    expect(home).toContain("onNavigateSection?.('nutrition', 'plan')")
    expect(nutrition).toContain("navigationIntent?.panel === 'plan'")
    expect(nutrition).toContain("lazy(() => import('../MealCalendarSurface.jsx'))")
    expect(nutrition).toContain('<MealCalendarSurface')
    expect(surface).not.toContain('MealLogger')
    expect(surface).toContain('FeatureEntryGate')
    expect(surface).toContain("lazy(() => import('./WeeklyMealPlanner.jsx'))")
    expect(surface).not.toContain('NutritionDashboard')
    expect(surface).not.toContain('NutritionScannerV2')
    expect(surface).not.toContain('AIMealGenerator')
    expect(mealLogger).toContain('FeatureEntryGate')
    expect(mealLogger).toContain("initialPanel === 'plan' ? 'planner'")
    expect(app).not.toContain('WeeklyMealPlanner')
    expect(app).not.toContain('MealCalendarSurface')
  })
})

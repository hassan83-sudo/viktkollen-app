import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import OverviewDashboard from './OverviewDashboard.jsx'

function renderHome(isAdmin) {
  return renderToStaticMarkup(
    <OverviewDashboard
      adaptiveCoachFeedback={{}}
      calorieGoal={2200}
      caloriesToday={1840}
      checkIn={{}}
      currentWeight={78.4}
      email="kund@example.com"
      foods={[]}
      goalsHabits={{}}
      healthScore={81}
      healthSnapshot={{ date: '2026-12-04', weight: { current: 78.4, dailyWeights: [] } }}
      isAdmin={isAdmin}
      isAuthenticated
      meals={[]}
      nutritionGoals={{ calories: 2200, protein: 135 }}
      onAddMeal={vi.fn()}
      onEditProfile={vi.fn()}
      onLogWeight={vi.fn()}
      onNavigateSection={vi.fn()}
      onScanFood={vi.fn()}
      profile={{ name: 'Kund' }}
      proteinGoal={135}
      proteinToday={112}
      reminderState={{ reminders: [] }}
      selectedDate="2026-12-04"
      syncStatus={{}}
      weights={[]}
    />,
  )
}

describe('approved customer home surface', () => {
  it('shows Scan & Get Info with direct Scan and hides the other home tools for customers', () => {
    const markup = renderHome(false)
    expect(markup).toContain('Scan &amp;')
    expect(markup).toContain('Get Info')
    expect(markup).toContain('Animals, birds, fish &amp; insects')
    expect(markup).toContain('Plants, trees &amp; flowers')
    expect(markup).toContain('Fruit, berries, vegetables, nuts &amp; seeds')
    expect(markup).toContain('Country flags')
    expect(markup).toContain('discover-scan-button')
    expect(markup).not.toContain('discover-camera-input')
    expect(markup).not.toContain('capture="environment"')
    expect(markup).toContain('discover-hero-image')
    expect(markup).not.toContain('Halloween')
    expect(markup).not.toContain('Explore nature')
    expect(markup).not.toContain('home-food-camera-input')
    expect(markup).not.toContain('overview-title-glow-control')
    expect(markup).not.toContain('overview-weather-day-link')
    expect(markup).not.toContain('AI Örat')
    expect(markup).not.toContain('InfoOnTheGo Live')
  })

  it('keeps the old home tools for a verified administrator', () => {
    const markup = renderHome(true)
    expect(markup).toContain('Scan &amp;')
    expect(markup).toContain('Get Info')
    expect(markup).toContain('Explore nature')
    expect(markup).toContain('home-food-library-input')
    expect(markup).toContain('overview-title-glow-control')
    expect(markup).toContain('Vardagshjälp')
    expect(markup).toContain('AI Örat')
    expect(markup).toContain('InfoOnTheGo Live')
  })
})

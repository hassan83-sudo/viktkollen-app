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
  it('keeps food scan, nature, wardrobe, checklists and meal calendar for customers', () => {
    const markup = renderHome(false)
    expect(markup).toContain('AI Natur')
    expect(markup).toContain('Min garderob')
    expect(markup).toContain('Matkalender')
    expect(markup).not.toContain('Vardagshjälp')
    expect(markup).not.toContain('AI Örat')
    expect(markup).not.toContain('Dagens läge')
    expect(markup).not.toContain('Viktkollen Live')
  })

  it('still shows the extra home tools for a verified administrator', () => {
    const markup = renderHome(true)
    expect(markup).toContain('Vardagshjälp')
    expect(markup).toContain('Dagens läge')
    expect(markup).toContain('Viktkollen Live')
  })
})

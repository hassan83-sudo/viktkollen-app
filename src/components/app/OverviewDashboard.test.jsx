import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { changeAppLanguage } from '../../i18n/index.js'
import OverviewDashboard from './OverviewDashboard.jsx'

function renderOverview(overrides = {}) {
  return renderToStaticMarkup(
    <OverviewDashboard
      adaptiveCoachFeedback={{}}
      calorieGoal={2200}
      caloriesToday={1840}
      checkIn={{ steps: 13956 }}
      currentWeight={78.4}
      email="hassan@example.com"
      foods={[]}
      goalsHabits={{}}
      healthScore={81}
      healthSnapshot={{
        date: '2026-08-11',
        weight: {
          current: 78.4,
          dailyWeights: [
            { date: '2026-08-10', value: 78.9 },
            { date: '2026-08-11', value: 78.4 },
          ],
        },
      }}
      meals={[]}
      nutritionGoals={{ calories: 2200, protein: 135 }}
      onAddMeal={vi.fn()}
      onEditProfile={vi.fn()}
      onLogWeight={vi.fn()}
      onNavigateSection={vi.fn()}
      onScanFood={vi.fn()}
      profile={{ name: 'Hassan Kayed', goalWeight: 74 }}
      proteinGoal={135}
      proteinToday={112}
      reminderState={{
        reminders: [
          {
            enabled: true,
            id: 'reminder-1',
            scheduleType: 'daily',
            time: '18:30',
            title: 'Drick vatten',
          },
        ],
      }}
      selectedDate="2026-08-11"
      syncStatus={{}}
      weights={[
        { date: '2026-08-10', value: 78.9 },
        { date: '2026-08-11', value: 78.4 },
      ]}
      {...overrides}
    />,
  )
}

describe('OverviewDashboard', () => {
  beforeEach(async () => {
    await changeAppLanguage('sv')
  })

  it('starts Home compact with live info and a fixed profile circle', () => {
    const markup = renderOverview()

    expect(markup).not.toContain('class="overview-live-meta"')
    expect(markup).not.toContain('overview-live-status')
    expect(markup).not.toContain('Väder ej anslutet')
    expect(markup).not.toContain('Koppla väder')
    expect(markup).not.toContain('My location')
    expect(markup).not.toContain('overview-weather-hero-icon')
    expect(markup).toContain('<h1 class="sr-only">Home</h1>')
    expect(markup).not.toContain('<h1>Översikt</h1>')
    expect(markup).not.toContain('Fallback')
    expect(markup).toContain('aria-label="Show smart notifications"')
    expect(markup).toContain('aria-label="Add profile photo"')
    expect(markup).toContain('id="overview-profile-photo-input"')
    expect(markup).toContain('overview-avatar-button')
    expect(markup).toContain('HK')
    expect(markup).not.toContain('Din översikt')
    expect(markup).not.toContain('class="overview-avatar-photo"')
  })

  it('keeps the admin eye card and the customer food and wardrobe cards', () => {
    const markup = renderOverview({ isAdmin: true })
    const eyesIndex = markup.indexOf('Smart camera and AI eyes')
    const foodIndex = markup.indexOf('AI food scan of a meal')
    const bodyIndex = markup.indexOf('Body scan')
    const moreIndex = markup.indexOf('More for today')

    expect(eyesIndex).toBeGreaterThan(-1)
    expect(foodIndex).toBeGreaterThan(eyesIndex)
    expect(bodyIndex).toBeGreaterThan(foodIndex)
    expect(moreIndex).toBeGreaterThan(bodyIndex)
    expect(markup).toContain('class="overview-primary-visual"')
    expect(markup).toContain('overview-primary-art is-eyes')
    expect(markup).toContain('overview-primary-art is-body')
    expect(markup).toContain('overview-primary-art is-meal')
    expect(markup).toContain('is-eyes')
    expect(markup).toContain('is-bodyScan')
    expect(markup).toContain('is-foodCamera')
    expect(markup).toContain('Memory, clothes and final check')
    expect(markup).not.toContain('Följ kroppens förändringar över tid')
    expect(markup).toContain('Estimate nutrition')
    expect(markup).toContain('/viktkollen-body-scan-home.webp')
    expect(markup).toContain('Open body scan fullscreen')
    expect(markup).toContain('Tap the icon below')
    expect(markup).toContain('Opens the scan with voice guide')
    expect(markup).not.toContain('tap me')
    expect(markup).toContain('Open camera')
    expect(markup).toContain('Start scan')
    expect(markup).toContain('Scan food')
    expect(markup).toContain('overview-primary-action-footer')
    expect(markup).toContain('/viktkollen-meal-scan-chicken-rice.webp')
    expect(markup).toContain('overview-body-scan-rings')
  })

  it('hides AI Ögon from customers even when Smart Camera is off', () => {
    const markup = renderOverview({
      featureFlags: {
        eyes: false,
        familySafety: false,
        memory: false,
        mouth: false,
        smartCamera: false,
      },
    })

    expect(markup).not.toContain('Smart kamera och AI-ögon')
    expect(markup).not.toContain('is-eyes')
    expect(markup).not.toContain('Se vad som saknas')
    expect(markup).not.toContain('Kroppsscanning')
    expect(markup).not.toContain('AI-matscanning av måltid')
  })

  it('keeps AI Ögon available to administrators', () => {
    const markup = renderOverview({ isAdmin: true, featureFlags: { smartCamera: false } })
    expect(markup).toContain('Smart camera and AI eyes')
    expect(markup).toContain('Memory, clothes and final check')
  })

  it('renders Dagens läge with Må bra instead of sensitive mood data', () => {
    const markup = renderOverview({ isAdmin: true }).replaceAll('\u00a0', ' ')

    expect(markup).toContain('Today’s mood')
    expect(markup).toContain('class="overview-today-mood"')
    expect(markup).toContain('Wellbeing')
    expect(markup).toContain('How does today feel?')
    expect(markup).toContain('Optional support without showing feelings here')
    expect(markup).toContain('Next reminder')
    expect(markup).toContain('AI Coach')
    expect(markup).toContain('TODAY')
    expect(markup).toContain('1,840 kcal')
    expect(markup).toContain('78,4 kg')
    expect(markup).toContain('Log food')
    expect(markup).toContain('Log weight')
    expect(markup).toContain('Drick vatten')
    expect(markup).not.toContain('Jättebra')
    expect(markup).not.toContain('Väldigt jobbigt')
    expect(markup).not.toContain('class="overview-compact-tabs"')
    expect(markup).not.toContain('Protein att välja')
    expect(markup).not.toContain('is-coach-hero')
  })

  it('keeps the social card visible when callers provide partial feature flags', () => {
    const markup = renderOverview({
      isAdmin: true,
      featureFlags: { smartCamera: false },
    })

    expect(markup).toContain('Chat')
    expect(markup).toContain('Sign in to train and stay connected together.')
  })

  it('keeps check-in, advice, smart notifications and more for today reachable', () => {
    const markup = renderOverview({ isAdmin: true })

    expect(markup).toContain('Today’s mood')
    expect(markup).toContain('Advice and notices')
    expect(markup).toContain('Add profile photo')
    expect(markup).toContain('id="overview-profile-photo-input"')
    expect(markup).toContain('Energy, steps, mood and movement')
    expect(markup).toContain('InfoOnTheGo Live')
    expect(markup).toContain('Today’s advice')
    expect(markup).toContain('Smarta notiser')
    expect(markup).toContain('class="overview-attention-grid"')
    expect(markup).toContain('More for today')
    expect(markup).toContain('Today’s meal plan')
    expect(markup).toContain('Last 7 days')
    expect(markup).toContain('class="overview-secondary-icon"')
  })

  it('uses text fallbacks instead of fake zero values when data is missing', () => {
    const markup = renderOverview({
      isAdmin: true,
      calorieGoal: undefined,
      caloriesToday: undefined,
      checkIn: {},
      currentWeight: undefined,
      healthScore: undefined,
      healthSnapshot: {
        date: '2026-08-11',
        weight: { current: null, dailyWeights: [] },
      },
      proteinGoal: undefined,
      proteinToday: undefined,
      reminderState: { reminders: [] },
      weights: [],
    })

    expect(markup).toContain('No weight')
    expect(markup).toContain('Log weight')
    expect(markup).toContain('0 kcal')
    expect(markup).toContain('No reminder')
    expect(markup).toContain('Chat')
  })

  it('shows social setup state while live backend is off', () => {
    const markup = renderOverview({
      isAdmin: true,
      featureFlags: { socialLive: false, socialUi: true },
      isAuthenticated: true,
    })
    expect(markup).toContain('Chat')
    expect(markup).toContain('No fake data is shown.')
    expect(markup).toContain('Add friend')
    expect(markup).toContain('Open chat')
    expect(markup).not.toContain('Ska vi träna ikväll')
  })

  it('keeps the more-for-today rows open while preserving collapsible details', () => {
    const markup = renderOverview({ isAdmin: true })

    expect(markup).toContain('Today’s meal plan')
    expect(markup).toContain('Last 7 days')
    expect(markup).toContain('Achievements')
    expect(markup).toContain('Health Prediction')
    expect(markup).toContain('<details')
  })
})

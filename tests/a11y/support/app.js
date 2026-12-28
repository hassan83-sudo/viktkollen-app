import { expect } from '@playwright/test'

// A11Y-8F: opens the real app in a deterministic, offline, signed-in state.
//
// - A fake Supabase session is seeded in localStorage (the project URL is the
//   local, never-started http://127.0.0.1:54321, so its storage key is
//   sb-127-auth-token). Every request to it is aborted, so no backend is
//   contacted and nothing depends on network timing.
// - Accessibility preferences can be preset (the same localStorage key the
//   app uses), so modes are applied from the first paint.
// - Speech synthesis can be replaced by a silent, observable stub.

export const supabaseUrl = 'http://127.0.0.1:54321'
const accessibilityPreferencesKey = 'viktkollen.accessibility.preferences.v1'

function seedSession([sessionJson, preferencesJson, preferencesKey]) {
  window.localStorage.setItem('sb-127-auth-token', sessionJson)
  if (preferencesJson) window.localStorage.setItem(preferencesKey, preferencesJson)
  else window.localStorage.removeItem(preferencesKey)
}

function fakeSession() {
  const now = Math.floor(Date.now() / 1000)
  const user = {
    app_metadata: { provider: 'email' },
    aud: 'authenticated',
    created_at: '2026-01-01T00:00:00.000Z',
    email: 'a11y@example.test',
    id: '00000000-0000-4000-8000-000000000001',
    role: 'authenticated',
    user_metadata: {},
  }
  return { access_token: 'a11y.test.token', expires_at: now + 360000, expires_in: 360000, refresh_token: 'a11y-refresh', token_type: 'bearer', user }
}

// Silent speech: records what would be spoken and fires the utterance events
// so the UI goes through its real speaking -> done states without audio.
export function silentSpeech() {
  const spoken = []
  let current = null
  const synthesis = {
    cancel() {
      if (current) {
        const utterance = current
        current = null
        utterance.onerror?.({ error: 'interrupted', utterance })
      }
    },
    getVoices: () => [],
    pause() {},
    paused: false,
    pending: false,
    resume() {},
    speak(utterance) {
      spoken.push(utterance.text)
      current = utterance
      setTimeout(() => utterance.onstart?.({ utterance }), 0)
    },
    get speaking() {
      return Boolean(current)
    },
    addEventListener() {},
    removeEventListener() {},
  }
  Object.defineProperty(window, 'speechSynthesis', { configurable: true, value: synthesis })
  window.__a11ySpokenTexts = spoken
  navigator.vibrate = () => true
}

export async function openApp(page, { preferences = null, clockAt = null, speech = false, reducedMotion = null } = {}) {
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  const session = fakeSession()
  await page.route(`${supabaseUrl}/**`, async (route) => {
    const url = route.request().url()
    if (url.includes('/auth/v1/')) {
      const body = url.includes('/auth/v1/user') ? session.user : session
      await route.fulfill({
        body: JSON.stringify(body),
        contentType: 'application/json',
        status: 200,
      })
      return
    }
    await route.abort()
  })
  // Accessibility specs cover the full admin Home/nav (Dagens läge, Coach,
  // InfoOnTheGo Live). Ordinary customers no longer have those surfaces (#236).
  await page.route('**/api/billing/capability', async (route) => {
    await route.fulfill({
      body: JSON.stringify({ billing_admin: true }),
      contentType: 'application/json',
      status: 200,
    })
  })
  await page.addInitScript(seedSession, [JSON.stringify(session), preferences ? JSON.stringify(preferences) : null, accessibilityPreferencesKey])
  if (speech) await page.addInitScript(silentSpeech)
  if (clockAt) await page.clock.install({ time: clockAt })
  // page.emulateMedia is used (not the reducedMotion context option) because
  // it also works with preinstalled Chromium revisions that ignore the latter.
  if (reducedMotion) await page.emulateMedia({ reducedMotion })
  await page.goto('/')
  await expect(page.locator('main.app-shell')).toBeVisible({ timeout: 30000 })
  await expect(page.locator('#app-section-home h1').first()).toBeVisible()
  // Home, Tips & Updates, Customer service and Settings are there for everyone.
  await expect(bottomNavLink(page, 'Settings')).toBeVisible({ timeout: 15000 })
  await expect(page.getByRole('region', { name: 'Today’s mood' })).toBeVisible()
  return { errors }
}

// A11Y-8G: bottom navigation links are named by their visible label
// (WCAG 2.5.3), so the label is also the accessible name.
export function bottomNavLink(page, label) {
  return page.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: label, exact: true })
}

// Visible Mer-hub folder that holds global search (settings.folders.settings).
export const accountAppFolderName = /^Account and app/

// Keyboard navigation to a main section via the real, user-facing entry point.
export async function goToSection(page, label, sectionId) {
  // Secondary sections are not bottom-navigation tabs. Open them through
  // the same visible entry points a user can activate from the app.
  if (sectionId === 'place') {
    await goToSection(page, 'Home', 'home')
    const button = page.locator('#app-section-home').getByRole('button', { name: 'Open location' })
    await button.focus()
    await page.keyboard.press('Enter')
  } else if (sectionId === 'redo') {
    await goToSection(page, 'Home', 'home')
    const button = page.locator('#app-section-home').getByRole('button', { name: 'Ready!', exact: true })
    await expect(button).toBeVisible()
    await button.focus()
    await page.keyboard.press('Enter')
  } else {
    const navLabel = label === 'Mer' ? 'Settings' : label
    const link = bottomNavLink(page, navLabel)
    await link.focus()
    await page.keyboard.press('Enter')
  }
  await expect(page.locator(`#app-section-${sectionId}`)).toHaveClass(/is-active/)
}

export async function openAccessibilityFolder(page) {
  await goToSection(page, 'Mer', 'more')
  const folder = page.locator('#app-section-more').getByRole('button', { name: /^Accessibility & aids/ })
  await folder.focus()
  await page.keyboard.press('Enter')
  await expect(page.locator('#app-section-more').getByRole('heading', { level: 1, name: 'Accessibility & aids' })).toBeVisible()
}

export async function horizontalOverflow(page) {
  return page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
}

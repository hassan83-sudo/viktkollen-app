import { describe, expect, it } from 'vitest'
import { detectInstalledWebAppMode, shouldBlockWebAppMode } from './webAppModeBlock.js'

const media = (active) => (query) => ({ matches: active.some((mode) => query.includes(`display-mode: ${mode}`)) })
const browserNav = { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Safari/604.1', standalone: false }

describe('installed web app mode detection', () => {
  it('blocks every installed display mode', () => {
    for (const mode of ['standalone', 'minimal-ui', 'window-controls-overlay', 'tabbed']) {
      expect(detectInstalledWebAppMode({ nav: {}, matchMedia: media([mode]), referrer: '' })).toBe(mode)
      expect(shouldBlockWebAppMode({ nav: {}, matchMedia: media([mode]), referrer: '' })).toBe(true)
    }
  })
  it('blocks iOS Home Screen web apps and Android trusted web activities', () => {
    expect(detectInstalledWebAppMode({ nav: { standalone: true }, matchMedia: media([]), referrer: '' })).toBe('ios-standalone')
    expect(detectInstalledWebAppMode({ nav: {}, matchMedia: media([]), referrer: 'android-app://se.appsonthego/' })).toBe('android-app')
  })
  it('does not block ordinary browser tabs or browser fullscreen', () => {
    expect(shouldBlockWebAppMode({ nav: browserNav, matchMedia: media(['browser']), referrer: 'https://www.google.com/' })).toBe(false)
    expect(shouldBlockWebAppMode({ nav: browserNav, matchMedia: media(['fullscreen']), referrer: '' })).toBe(false)
  })
})

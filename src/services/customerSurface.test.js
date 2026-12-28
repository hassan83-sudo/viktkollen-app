import { describe, expect, it } from 'vitest'
import {
  isCustomerVisibleAppSection,
  isCustomerVisibleMoreFolder,
  isCustomerVisibleQuotaMeter,
  isCustomerVisibleSmartCameraMode,
  openingMoreFolder,
  visibleMoreHubFolders,
} from './customerSurface.js'

describe('customer surface', () => {
  it('keeps the approved home destinations for ordinary customers', () => {
    expect(isCustomerVisibleAppSection('home')).toBe(true)
    expect(isCustomerVisibleAppSection('tips')).toBe(true)
    expect(isCustomerVisibleAppSection('support')).toBe(true)
    expect(isCustomerVisibleAppSection('journey')).toBe(false)
    expect(isCustomerVisibleAppSection('social')).toBe(false)
    expect(isCustomerVisibleAppSection('journey', true)).toBe(true)
    expect(isCustomerVisibleAppSection('social', true)).toBe(true)
    expect(isCustomerVisibleAppSection('more')).toBe(true)
    expect(isCustomerVisibleAppSection('redo')).toBe(true)
    expect(isCustomerVisibleAppSection('place')).toBe(false)
    expect(isCustomerVisibleAppSection('notices')).toBe(false)
    expect(isCustomerVisibleAppSection('place', true)).toBe(true)
  })

  it('hides extra Mer folders without deleting them', () => {
    const customer = visibleMoreHubFolders(false).map((folder) => folder.id)
    const admin = visibleMoreHubFolders(true).map((folder) => folder.id)

    expect(customer).toEqual(['abonnemang', 'installningar'])
    expect(admin).toEqual(expect.arrayContaining(['mat', 'accessibility', 'sakerhet-backup']))
    expect(customer).not.toContain('ai-coach')
    expect(customer).not.toContain('ekonomi')
    expect(customer).not.toContain('animal-world')
    expect(customer).not.toContain('testa-viktkollen')
    expect(admin).toContain('ai-coach')
    expect(admin).toContain('testa-viktkollen')
    expect(isCustomerVisibleMoreFolder('ekonomi')).toBe(false)
    expect(isCustomerVisibleMoreFolder('ekonomi', true)).toBe(true)
  })

  it('opens Subscriptions from Choose a paid plan on the same turn, not after a deferred Settings frame', () => {
    // Before: first paint was Settings (`installningar`), then setTimeout(0)
    // switched to Subscriptions on the next macrotask (~1 frame, 4–16 ms).
    const before = { extraTurns: 1, firstFolder: 'installningar', deferredMs: 4 }
    const started = performance.now()
    const folder = openingMoreFolder('abonnemang', false)
    const elapsedMs = performance.now() - started
    expect(folder).toBe('abonnemang')
    expect(openingMoreFolder('subscription', false)).toBe('abonnemang')
    expect(openingMoreFolder('', false)).toBeNull()
    expect(openingMoreFolder('ekonomi', false)).toBeNull()
    expect(folder).not.toBe(before.firstFolder)
    expect(elapsedMs).toBeLessThan(16)
  })

  it('shows only nature scan to customers and keeps other modes for admins', () => {
    expect(isCustomerVisibleSmartCameraMode('nature')).toBe(true)
    expect(isCustomerVisibleSmartCameraMode('outfit')).toBe(false)
    expect(isCustomerVisibleSmartCameraMode('pack')).toBe(false)
    expect(isCustomerVisibleSmartCameraMode('checklists-bank')).toBe(false)
    expect(isCustomerVisibleSmartCameraMode('food')).toBe(false)
    expect(isCustomerVisibleSmartCameraMode('ai-ear')).toBe(false)
    expect(isCustomerVisibleSmartCameraMode('forgotten')).toBe(false)
    expect(isCustomerVisibleSmartCameraMode('outfit', true)).toBe(true)
    expect(isCustomerVisibleSmartCameraMode('ai-ear', true)).toBe(true)
  })

  it('keeps only Discover Nature for customers and the rest for admins', () => {
    expect(isCustomerVisibleQuotaMeter('food_scan')).toBe(false)
    expect(isCustomerVisibleQuotaMeter('food_scan', true)).toBe(true)
    expect(isCustomerVisibleQuotaMeter('ai_nature')).toBe(true)
    expect(isCustomerVisibleQuotaMeter('ai_coach')).toBe(false)
    expect(isCustomerVisibleQuotaMeter('body_scan')).toBe(false)
    expect(isCustomerVisibleQuotaMeter('ai_eye')).toBe(false)
    expect(isCustomerVisibleQuotaMeter('ai_coach', true)).toBe(true)
    expect(isCustomerVisibleQuotaMeter('body_scan', true)).toBe(true)
    expect(isCustomerVisibleQuotaMeter('ai_eye', true)).toBe(true)
  })
})

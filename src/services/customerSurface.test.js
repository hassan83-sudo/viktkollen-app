import { describe, expect, it } from 'vitest'
import {
  isCustomerVisibleAppSection,
  isCustomerVisibleMoreFolder,
  isCustomerVisibleQuotaMeter,
  isCustomerVisibleSmartCameraMode,
  visibleMoreHubFolders,
} from './customerSurface.js'

describe('customer surface', () => {
  it('limits ordinary customers to Home, Support and the account area', () => {
    expect(isCustomerVisibleAppSection('home')).toBe(true)
    expect(isCustomerVisibleAppSection('support')).toBe(true)
    expect(isCustomerVisibleAppSection('support', true)).toBe(true)
    expect(isCustomerVisibleAppSection('journey')).toBe(false)
    expect(isCustomerVisibleAppSection('social')).toBe(false)
    expect(isCustomerVisibleAppSection('journey', true)).toBe(true)
    expect(isCustomerVisibleAppSection('social', true)).toBe(true)
    expect(isCustomerVisibleAppSection('more')).toBe(true)
    expect(isCustomerVisibleAppSection('redo')).toBe(false)
    expect(isCustomerVisibleAppSection('redo', true)).toBe(true)
    expect(isCustomerVisibleAppSection('place')).toBe(false)
    expect(isCustomerVisibleAppSection('notices')).toBe(false)
    expect(isCustomerVisibleAppSection('place', true)).toBe(true)
  })

  it('hides extra Mer folders without deleting them', () => {
    const customer = visibleMoreHubFolders(false).map((folder) => folder.id)
    const admin = visibleMoreHubFolders(true).map((folder) => folder.id)

    expect(customer).toEqual(['abonnemang', 'installningar'])
    expect(customer).not.toContain('mat')
    expect(customer).not.toContain('accessibility')
    expect(customer).not.toContain('sakerhet-backup')
    expect(admin).toContain('mat')
    expect(admin).toContain('accessibility')
    expect(admin).toContain('sakerhet-backup')
    expect(customer).not.toContain('ai-coach')
    expect(customer).not.toContain('ekonomi')
    expect(customer).not.toContain('animal-world')
    expect(customer).not.toContain('testa-viktkollen')
    expect(admin).toContain('ai-coach')
    expect(admin).toContain('testa-viktkollen')
    expect(isCustomerVisibleMoreFolder('ekonomi')).toBe(false)
    expect(isCustomerVisibleMoreFolder('ekonomi', true)).toBe(true)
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

  it('keeps food scan and AI nature meters for customers and the rest for admins', () => {
    expect(isCustomerVisibleQuotaMeter('food_scan')).toBe(true)
    expect(isCustomerVisibleQuotaMeter('ai_nature')).toBe(true)
    expect(isCustomerVisibleQuotaMeter('ai_coach')).toBe(false)
    expect(isCustomerVisibleQuotaMeter('body_scan')).toBe(false)
    expect(isCustomerVisibleQuotaMeter('ai_eye')).toBe(false)
    expect(isCustomerVisibleQuotaMeter('ai_coach', true)).toBe(true)
    expect(isCustomerVisibleQuotaMeter('body_scan', true)).toBe(true)
    expect(isCustomerVisibleQuotaMeter('ai_eye', true)).toBe(true)
  })
})

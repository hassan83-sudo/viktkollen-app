import { afterEach, describe, expect, it } from 'vitest'
import { canApplyAppUpdate, controllerChangeReloadAction } from '../registerServiceWorker.js'
import {
  appUpdateBlockReasons,
  beginAppUpdateBlock,
  isAppUpdateBlocked,
  resetAppUpdateGateForTests,
} from './appUpdateGate.js'

describe('app update gate', () => {
  afterEach(() => resetAppUpdateGateForTests())

  it('blocks reloads during scans, payments and unsaved work', () => {
    const releaseScan = beginAppUpdateBlock('scan')
    expect(isAppUpdateBlocked()).toBe(true)
    expect(appUpdateBlockReasons()).toEqual(['scan'])
    expect(canApplyAppUpdate({ activeElement: { tagName: 'BODY' } })).toBe(false)
    expect(controllerChangeReloadAction({
      activeElement: { tagName: 'BODY' },
      hadControllerAtStart: true,
    })).toBe('defer')
    releaseScan()

    const releasePay = beginAppUpdateBlock('payment')
    const releaseDraft = beginAppUpdateBlock('unsaved')
    expect(appUpdateBlockReasons().sort()).toEqual(['payment', 'unsaved'])
    releasePay()
    releaseDraft()
    expect(isAppUpdateBlocked()).toBe(false)
    expect(canApplyAppUpdate({ activeElement: { tagName: 'BODY' } })).toBe(true)
    expect(controllerChangeReloadAction({
      activeElement: { tagName: 'BODY' },
      hadControllerAtStart: true,
    })).toBe('now')
  })

  it('does not touch login storage or person-check policy', () => {
    const source = [
      beginAppUpdateBlock.toString(),
      canApplyAppUpdate.toString(),
    ].join('\n')
    expect(source).not.toMatch(/localStorage|indexedDB|sessionStorage|assertNoPersonInImage/)
  })
})

import { describe, expect, it } from 'vitest'
import {
  CAMERA_HEAT_PROBLEMS, PROBLEM_CODES, PROBLEM_WHEN_CODES, SCREENSHOT_MAX_BYTES,
  imageSignatureMatches, problemPriority, validateProblemReport,
} from './problemReport.js'

const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32, 1)])
const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(32, 2)])
const webp = Buffer.concat([Buffer.from('RIFF'), Buffer.from([0, 0, 0, 0]), Buffer.from('WEBP'), Buffer.alloc(32, 3)])

describe('problem report validation', () => {
  it('has the nine problems and nine times from the sprint, with no default', () => {
    expect(PROBLEM_CODES).toHaveLength(9)
    expect(PROBLEM_WHEN_CODES).toHaveLength(9)
    expect(validateProblemReport({ when: 'while_scanning' }).ok).toBe(false)
    expect(validateProblemReport({ problem: 'battery_drain' }).ok).toBe(false)
  })

  it('sets priority on the server from the problem type', () => {
    for (const problem of ['green_indicator_not_scanning', 'green_indicator_stays_on', 'camera_clicks_sounds', 'device_warmth', 'camera_not_working', 'battery_drain']) {
      expect(problemPriority(problem)).toBe('high')
    }
    for (const problem of ['freezes_crashes', 'scanning_problems', 'other']) expect(problemPriority(problem)).toBe('normal')
    expect(CAMERA_HEAT_PROBLEMS).toEqual(['green_indicator_not_scanning', 'green_indicator_stays_on', 'camera_clicks_sounds', 'device_warmth'])
  })

  it('keeps only known fields and limits their length', () => {
    const result = validateProblemReport({ problem: 'other', when: 'normal_usage', deviceModel: ' iPhone 17 Pro ', osVersion: 'iOS 26', runMode: 'hacker', priority: 'high', user_id: 'x' })
    expect(result).toEqual({ ok: true, screenshot: null, report: {
      problem: 'other', when: 'normal_usage', deviceModel: 'iPhone 17 Pro', osVersion: 'iOS 26', appVersion: '', runMode: 'unknown', browser: '',
    } })
    expect(validateProblemReport({ problem: 'other', when: 'normal_usage', deviceModel: 'x'.repeat(81) }).ok).toBe(false)
    expect(validateProblemReport({ problem: 'other', when: 'normal_usage', osVersion: 5 }).ok).toBe(false)
  })

  it('accepts PNG, JPEG and WebP screenshots whose bytes match the type', () => {
    for (const [type, bytes] of [['image/png', png], ['image/jpeg', jpeg], ['image/webp', webp]]) {
      expect(imageSignatureMatches(type, bytes)).toBe(true)
      expect(validateProblemReport({ problem: 'other', when: 'normal_usage', screenshot: { type, data: bytes.toString('base64') } }).ok).toBe(true)
    }
    expect(validateProblemReport({ problem: 'other', when: 'normal_usage', screenshot: { type: 'image/png', data: jpeg.toString('base64') } }).ok).toBe(false)
    expect(validateProblemReport({ problem: 'other', when: 'normal_usage', screenshot: { type: 'image/gif', data: png.toString('base64') } }).ok).toBe(false)
    expect(validateProblemReport({ problem: 'other', when: 'normal_usage', screenshot: { type: 'image/png', data: '<script>' } }).ok).toBe(false)
  })

  it('rejects a screenshot over 2 MB', () => {
    const big = Buffer.concat([png, Buffer.alloc(SCREENSHOT_MAX_BYTES, 0)])
    expect(validateProblemReport({ problem: 'other', when: 'normal_usage', screenshot: { type: 'image/png', data: big.toString('base64') } }))
      .toEqual({ ok: false, code: 'SCREENSHOT_TOO_LARGE' })
  })
})

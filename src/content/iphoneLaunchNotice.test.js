import { describe, expect, it } from 'vitest'
import { IPHONE_LAUNCH_NOTICE, iphoneLaunchNoticeCopy, isIosDevice } from './iphoneLaunchNotice.js'

describe('iPhone launch notice', () => {
  it('keeps the English launch wording', () => {
    const copy = iphoneLaunchNoticeCopy('en')
    expect(copy.title).toBe('Important information for iPhone users')
    expect(copy.paragraphs[0]).toContain('turn off Open as Web App')
    expect(copy.paragraphs[1]).toContain('under investigation')
    expect(copy.paragraphs.join(' ')).not.toMatch(/Apple|WebKit/)
    expect(copy.optionBrowser).toBe('Use directly in your browser')
    expect(copy.optionShortcut).toBe('Add a shortcut to your Home Screen')
  })

  it('has a Swedish version of the same facts', () => {
    const copy = iphoneLaunchNoticeCopy('sv-SE')
    expect(copy.title).toBe('Viktig information för iPhone-användare')
    expect(copy.paragraphs).toHaveLength(IPHONE_LAUNCH_NOTICE.en.paragraphs.length)
    expect(copy.missingToggle).toMatch(/Open as Web App/)
    expect(copy.paragraphs[3]).toMatch(/close InfoOnTheGo|stäng InfoOnTheGo/)
  })

  it('treats iPhone and iPad as iOS, not Android', () => {
    expect(isIosDevice({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Version/18.0 Mobile Safari/604.1' })).toBe(true)
    expect(isIosDevice({ userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) Chrome/131.0 Mobile Safari/537.36' })).toBe(false)
    expect(isIosDevice({ userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0 Safari/537.36' })).toBe(false)
  })
})

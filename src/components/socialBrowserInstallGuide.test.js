import { describe, expect, it } from 'vitest'
import { getSocialInstallPlatform } from './socialBrowserInstallGuide.js'

describe('social browser install guidance', () => {
  it.each([
    ['iPhone [FBAN/FBIOS;FBAV/500.0]', 'ios'],
    ['iPhone Instagram 350.0', 'ios'],
    ['Android 15 TikTok', 'android'],
    ['Android 15 musical_ly/38.0', 'android'],
    ['Android 15 [FB_IAB/FB4A]', 'android'],
    ['iPad Instagram 350.0', 'ios'],
    ['iPhone Snapchat/13.0', 'ios'],
    ['Android 15 LinkedInApp', 'android'],
    ['iPhone Line/14.0', 'ios'],
    ['iPhone Version/18.0 Mobile Safari/604.1', null],
    ['Android 15 Chrome/140.0 Mobile Safari/537.36', null],
    ['Windows NT 10.0 Facebook', null],
    ['', null],
  ])('detects %s as %s', (agent, expected) => {
    expect(getSocialInstallPlatform(agent)).toBe(expected)
  })

  it('recognises iPad desktop-style user agents only with touch', () => {
    expect(getSocialInstallPlatform('Macintosh Instagram', 5)).toBe('ios')
    expect(getSocialInstallPlatform('Macintosh Instagram', 0)).toBeNull()
  })
})

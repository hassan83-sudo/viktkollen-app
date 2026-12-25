import { describe, expect, it } from 'vitest'
import { getBrowserInstallDevice, getSocialInstallDevice, getSocialInstallPlatform } from './socialBrowserInstallGuide.js'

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

  it.each([
    ['Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Instagram 350.0', 0, 'iphone'],
    ['Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X) [FBAN/FBIOS]', 0, 'ipad'],
    ['Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Instagram 350.0', 5, 'ipad'],
    ['Mozilla/5.0 (Linux; Android 14; SM-S918B) Instagram 350.0', 0, 'samsung'],
    ['Mozilla/5.0 (Linux; Android 14; Pixel 8) TikTok', 0, 'android'],
    ['Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Version/18.0 Mobile Safari/604.1', 0, null],
  ])('names the device for the install steps: %s', (agent, touch, expected) => {
    expect(getSocialInstallDevice(agent, touch)).toBe(expected)
  })

  it.each([
    ['Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Version/18.0 Mobile/15E148 Safari/604.1', 0, 'iphone'],
    ['Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) CriOS/131.0 Mobile Safari/604.1', 0, null],
    ['Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Version/18.0 Safari/605.1.15', 5, 'ipad'],
    ['Mozilla/5.0 (Linux; Android 14; Pixel 8) Chrome/131.0 Mobile Safari/537.36', 0, 'android'],
    ['Mozilla/5.0 (Linux; Android 14; SM-S918B) SamsungBrowser/26.0 Chrome/122.0 Mobile Safari/537.36', 0, 'samsung'],
    ['Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0 Safari/537.36', 0, 'windows-chrome'],
    ['Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0 Safari/537.36 Edg/131.0', 0, 'windows-edge'],
    ['Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0', 0, null],
    ['Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Version/18.0 Safari/605.1.15', 0, 'mac-safari'],
    ['Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/131.0 Safari/537.36', 0, 'mac-chrome'],
  ])('picks the install guide for the ordinary browser %s', (agent, touch, expected) => {
    expect(getBrowserInstallDevice(agent, touch)).toBe(expected)
  })
})


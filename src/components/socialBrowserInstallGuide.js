// Only detect identifiable mobile in-app browsers, not ordinary social referrals.
export function getSocialInstallPlatform(userAgent = '', maxTouchPoints = 0) {
  const agent = String(userAgent)
  if (!/FBAN|FBAV|FB_IAB|FB4A|FB_IOS|FBIOS|Instagram|TikTok|musical_ly|BytedanceWebview|Aweme|Snapchat|LinkedInApp|Pinterest|Twitter|\bLine\//i.test(agent)) return null
  if (/iPhone|iPad|iPod/i.test(agent) || (/Macintosh/i.test(agent) && maxTouchPoints > 1)) return 'ios'
  if (/Android/i.test(agent)) return 'android'
  return null
}

// The device behind an in-app browser, so the install steps can name the right
// browser and menu: 'iphone', 'ipad', 'samsung' (Samsung Internet), 'android' (Chrome) or null.
export function getSocialInstallDevice(userAgent = '', maxTouchPoints = 0) {
  const platform = getSocialInstallPlatform(userAgent, maxTouchPoints)
  if (!platform) return null
  const agent = String(userAgent)
  if (platform === 'ios') return /iPad/i.test(agent) || /Macintosh/i.test(agent) ? 'ipad' : 'iphone'
  return /SamsungBrowser|SAMSUNG|\bSM-[A-Z0-9]/i.test(agent) ? 'samsung' : 'android'
}

// The device and browser for the install guide in ordinary browsers, matching
// the install guides in Tips & Updates. null when no guide fits (for example
// Firefox); the guide then shows only the general message.
export function getBrowserInstallDevice(userAgent = '', maxTouchPoints = 0) {
  const agent = String(userAgent)
  const touchMac = /Macintosh/i.test(agent) && maxTouchPoints > 1
  if (/iPad/i.test(agent) || touchMac) return /CriOS|FxiOS|EdgiOS/i.test(agent) ? null : 'ipad'
  if (/iPhone|iPod/i.test(agent)) return /CriOS|FxiOS|EdgiOS/i.test(agent) ? null : 'iphone'
  if (/SamsungBrowser/i.test(agent)) return 'samsung'
  if (/Android/i.test(agent)) return /Chrome\//i.test(agent) && !/Firefox|OPR\/|EdgA/i.test(agent) ? 'android' : null
  if (/Windows/i.test(agent)) {
    if (/Edg\//i.test(agent)) return 'windows-edge'
    return /Chrome\//i.test(agent) && !/OPR\/|Firefox/i.test(agent) ? 'windows-chrome' : null
  }
  if (/Macintosh/i.test(agent)) {
    if (/Chrome\//i.test(agent)) return /Edg\/|OPR\//i.test(agent) ? null : 'mac-chrome'
    return /Safari\//i.test(agent) && !/Firefox/i.test(agent) ? 'mac-safari' : null
  }
  return null
}


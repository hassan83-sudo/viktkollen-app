// Install guides, one per device and browser, shown one at a time in the
// Install or open InfoOnTheGo card. Files live in public/guides/. Nothing is
// loaded until the card is opened, and the video only when Play is pressed.
// tabletColumns: 3 when a three-column all-steps image exists for tablets.
// mediaVersion: added to the image and video address when the files change, so
// the app does not show a copy it has cached from before.
export const INSTALL_GUIDES = [
  { slug: 'iphone-ipad-safari', tabletColumns: 3, title: 'iPhone / iPad – Safari', mediaVersion: '20261227' },
  { slug: 'android-chrome', tabletColumns: 3, title: 'Android – Chrome' },
  { slug: 'samsung-internet', tabletColumns: 3, title: 'Samsung – Samsung Internet' },
  { slug: 'windows-chrome', title: 'Windows – Chrome' },
  { slug: 'windows-edge', title: 'Windows – Edge' },
  { slug: 'mac-safari', title: 'Mac – Safari' },
  { slug: 'mac-chrome', title: 'Mac – Chrome' },
  { slug: 'use-without-installation', title: 'Use without installation' },
]

// Preselects the guide for the device in use; the person can always choose another.
export function suggestedInstallGuide(nav = typeof navigator === 'undefined' ? null : navigator) {
  const ua = String(nav?.userAgent || '')
  const touchMac = /Macintosh/.test(ua) && Number(nav?.maxTouchPoints) > 1
  if (/iPhone|iPad|iPod/.test(ua) || touchMac) return 'iphone-ipad-safari'
  if (/SamsungBrowser/.test(ua)) return 'samsung-internet'
  if (/Android/.test(ua)) return 'android-chrome'
  if (/Windows/.test(ua)) return /Edg\//.test(ua) ? 'windows-edge' : 'windows-chrome'
  if (/Macintosh/.test(ua)) return /Chrome\//.test(ua) ? 'mac-chrome' : 'mac-safari'
  return INSTALL_GUIDES[0].slug
}

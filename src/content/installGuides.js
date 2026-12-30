// Install guides, one per device and browser, shown one at a time in the
// Install or open InfoOnTheGo card. Files live in public/guides/. Nothing is
// loaded until the card is opened, and the video only when Play is pressed.
// tabletColumns: 3 when a three-column all-steps image exists for tablets.
// steps: number of step images (<slug>-step-<n>.webp), cut from the all-steps
// image, shown one at a time with Previous and Next.
// mediaVersion: added to the image and video address when the files change, so
// the app does not show a copy it has cached from before.
export const INSTALL_GUIDES = [
  { slug: 'iphone-ipad-safari', steps: 6, tabletColumns: 3, title: 'iPhone / iPad – Safari', mediaVersion: '20261227' },
  { slug: 'android-chrome', steps: 5, tabletColumns: 3, title: 'Android – Chrome' },
  { slug: 'samsung-internet', steps: 6, tabletColumns: 3, title: 'Samsung – Samsung Internet' },
  { slug: 'windows-chrome', steps: 6, title: 'Windows – Chrome' },
  { slug: 'windows-edge', steps: 6, title: 'Windows – Edge' },
  { slug: 'mac-safari', steps: 5, title: 'Mac – Safari' },
  { slug: 'mac-chrome', steps: 6, title: 'Mac – Chrome' },
  { slug: 'use-without-installation', steps: 4, title: 'Use without installation' },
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

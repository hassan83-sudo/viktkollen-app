import { isWebAppModeBlockEnabled } from '../services/webAppModeBlock.js'

// Install guides, one per device and browser, shown one at a time in the
// Install or open InfoOnTheGo card. Files live in public/guides/. Nothing is
// loaded until the card is opened, and the video only when Play is pressed.
// tabletColumns: 3 when a three-column all-steps image exists for tablets.
// steps: number of step images (<slug>-step-<n>.webp), cut from the all-steps
// image, shown one at a time with Previous and Next.
// sizes: pixel size of the all-steps image (wide), and of the two-column
// (phone) and three-column (tablet) versions, so the page reserves the image's
// height before it loads and does not jump while scrolling.
// mediaVersion: added to the image and video address when the files change, so
// the app does not show a copy it has cached from before.
export const INSTALL_GUIDES = [
  { slug: 'iphone-ipad-safari', steps: 6, tabletColumns: 3, title: 'iPhone / iPad – Safari', mediaVersion: '20261231', sizes: { wide: [2400, 1300], phone: [812, 3054], tablet: [1205, 2156] } },
  { slug: 'android-chrome', installsWebApp: true, steps: 5, tabletColumns: 3, title: 'Android – Chrome', sizes: { wide: [2400, 1300], phone: [968, 3075], tablet: [1439, 2167] } },
  { slug: 'samsung-internet', installsWebApp: true, steps: 6, tabletColumns: 3, title: 'Samsung – Samsung Internet', sizes: { wide: [2400, 1300], phone: [812, 3068], tablet: [1205, 2175] } },
  { slug: 'windows-chrome', installsWebApp: true, steps: 6, title: 'Windows – Chrome', sizes: { wide: [2400, 1300], phone: [1592, 1771] } },
  { slug: 'windows-edge', installsWebApp: true, steps: 6, title: 'Windows – Edge', sizes: { wide: [2400, 1300], phone: [1592, 1787] } },
  { slug: 'mac-safari', installsWebApp: true, steps: 5, title: 'Mac – Safari', sizes: { wide: [2400, 1300], phone: [1592, 1765] } },
  { slug: 'mac-chrome', installsWebApp: true, steps: 6, title: 'Mac – Chrome', sizes: { wide: [2400, 1300], phone: [1592, 1770] } },
  { slug: 'use-without-installation', steps: 4, title: 'Use without installation', sizes: { wide: [2400, 1300], phone: [1202, 2175] } },
  { slug: 'safari-hide-toolbar', steps: 8, tabletColumns: 3, title: 'Safari – Hide Toolbar', mediaVersion: '20261231e', sizes: { wide: [2400, 1300], phone: [824, 3844], tablet: [1234, 2884] } },
]

// While installed web app mode is blocked (src/services/webAppModeBlock.js),
// guides that install InfoOnTheGo as a web app are not offered. The iPhone /
// iPad guide stays: it adds a Home Screen shortcut with Open as Web App off.
export function visibleInstallGuides(blocked = isWebAppModeBlockEnabled()) {
  return blocked ? INSTALL_GUIDES.filter((guide) => !guide.installsWebApp) : INSTALL_GUIDES
}

// Preselects the guide for the device in use; the person can always choose another.
export function suggestedInstallGuide(nav = typeof navigator === 'undefined' ? null : navigator, blocked = isWebAppModeBlockEnabled()) {
  const ua = String(nav?.userAgent || '')
  const touchMac = /Macintosh/.test(ua) && Number(nav?.maxTouchPoints) > 1
  if (/iPhone|iPad|iPod/.test(ua) || touchMac) return 'iphone-ipad-safari'
  if (blocked) return 'use-without-installation'
  if (/SamsungBrowser/.test(ua)) return 'samsung-internet'
  if (/Android/.test(ua)) return 'android-chrome'
  if (/Windows/.test(ua)) return /Edg\//.test(ua) ? 'windows-edge' : 'windows-chrome'
  if (/Macintosh/.test(ua)) return /Chrome\//.test(ua) ? 'mac-chrome' : 'mac-safari'
  return INSTALL_GUIDES[0].slug
}

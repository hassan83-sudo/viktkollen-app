// Customer-facing iPhone launch notice. English by default, Swedish when the
// app language is Swedish. The wording is the launch text; it does not change
// payment, camera or consumer-rights logic.
export const IPHONE_LAUNCH_GUIDE_HASH = '#tips-install-guide'

export const IPHONE_LAUNCH_NOTICE = Object.freeze({
  en: {
    title: 'Important information for iPhone users',
    paragraphs: [
      'When adding InfoOnTheGo to your Home Screen, please turn off Open as Web App.',
      'During testing, unexpected camera activity, clicking sounds and unusual device warmth have been observed in standalone web app mode. The cause is currently under investigation.',
      'We recommend using InfoOnTheGo directly in your browser or through a Home Screen shortcut with web app mode disabled.',
      'If you experience any of these issues, close InfoOnTheGo and contact Customer Service.',
    ],
    guideLink: 'Full picture and video guide',
    missingToggle: 'If Open as Web App is not shown, use InfoOnTheGo directly in your browser.',
    optionsTitle: 'Two ways to use InfoOnTheGo on iPhone',
    optionBrowser: 'Use directly in your browser',
    optionShortcut: 'Add a shortcut to your Home Screen',
    summary: 'Turn off Open as Web App on the Home Screen shortcut — or use Safari.',
  },
  sv: {
    title: 'Viktig information för iPhone-användare',
    paragraphs: [
      'När du lägger till InfoOnTheGo på hemskärmen, stäng av Open as Web App.',
      'Under tester har oväntad kameraaktivitet, klickljud och ovanlig värme i enheten observerats i fristående webbappsläge. Orsaken undersöks för närvarande.',
      'Vi rekommenderar att du använder InfoOnTheGo direkt i webbläsaren eller via en genväg på hemskärmen med webbappsläget avstängt.',
      'Om du upplever något av dessa problem, stäng InfoOnTheGo och kontakta kundtjänst.',
    ],
    guideLink: 'Utförlig bild- och videoguide',
    missingToggle: 'Om Open as Web App inte visas, använd InfoOnTheGo direkt i webbläsaren.',
    optionsTitle: 'Två sätt att använda InfoOnTheGo på iPhone',
    optionBrowser: 'Använd direkt i webbläsaren',
    optionShortcut: 'Lägg till en genväg på hemskärmen',
    summary: 'Stäng av Open as Web App på genvägen — eller använd Safari.',
  },
})

// While installed web app mode is blocked on every device
// (src/services/webAppModeBlock.js), the notice before a free trial, a
// purchase or an upgrade is shown on every device. The camera observations are
// from iPhone only; nothing here says they were seen on other devices.
export const WEB_APP_BLOCK_NOTICE = Object.freeze({
  en: {
    title: 'Important information about web app mode',
    paragraphs: [
      'Installed web app mode is temporarily unavailable on all devices. Please use InfoOnTheGo in your browser.',
      'During testing on iPhone, unexpected camera activity, clicking sounds and unusual device warmth have been observed in standalone web app mode. The cause is currently under investigation.',
      'Pausing installed web app mode is a preventive measure. It is not a guarantee against all camera issues.',
    ],
    iosShortcut: 'On iPhone and iPad, you can add a Home Screen shortcut with Open as Web App turned off.',
    contact: 'If you notice unexpected camera activity, clicking sounds or unusual warmth, close InfoOnTheGo and contact Customer Service.',
  },
  sv: {
    title: 'Viktig information om webbappsläget',
    paragraphs: [
      'Installerat webbappsläge är tillfälligt otillgängligt på alla enheter. Använd InfoOnTheGo i din webbläsare.',
      'Under tester på iPhone har oväntad kameraaktivitet, klickljud och ovanlig värme i enheten observerats i fristående webbappsläge. Orsaken undersöks för närvarande.',
      'Att pausa installerat webbappsläge är en förebyggande åtgärd. Det är ingen garanti mot alla kameraproblem.',
    ],
    iosShortcut: 'På iPhone och iPad kan du lägga till en genväg på hemskärmen med Open as Web App avstängt.',
    contact: 'Om du märker oväntad kameraaktivitet, klickljud eller ovanlig värme, stäng InfoOnTheGo och kontakta kundtjänst.',
  },
})

export function webAppBlockNoticeCopy(language) {
  const code = String(language || '').toLowerCase()
  return WEB_APP_BLOCK_NOTICE[code.startsWith('sv') ? 'sv' : 'en']
}

export function iphoneLaunchNoticeCopy(language) {
  const code = String(language || '').toLowerCase()
  return IPHONE_LAUNCH_NOTICE[code.startsWith('sv') ? 'sv' : 'en']
}

export function isIosDevice(nav = typeof navigator === 'undefined' ? null : navigator) {
  const ua = String(nav?.userAgent || '')
  const touchMac = /Macintosh/.test(ua) && Number(nav?.maxTouchPoints) > 1
  return /iPhone|iPad|iPod/.test(ua) || touchMac
}

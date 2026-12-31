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

export function iphoneLaunchNoticeCopy(language) {
  const code = String(language || '').toLowerCase()
  return IPHONE_LAUNCH_NOTICE[code.startsWith('sv') ? 'sv' : 'en']
}

export function isIosDevice(nav = typeof navigator === 'undefined' ? null : navigator) {
  const ua = String(nav?.userAgent || '')
  const touchMac = /Macintosh/.test(ua) && Number(nav?.maxTouchPoints) > 1
  return /iPhone|iPad|iPod/.test(ua) || touchMac
}

// Customer text for the "Camera indicator on iPhone" card in Tips & Updates
// (Important information). English by default, Swedish when the app language
// is Swedish. The visual guides themselves (public/guides/camera/) are in
// English, like the install guides.
export const CAMERA_GUIDE_MEDIA_VERSION = '20261230'
export const CAMERA_GUIDE_MODELS = Object.freeze(['face-id', 'home-button'])
export const CAMERA_GUIDE_TOPICS = Object.freeze(['reopen', 'control-center', 'restart'])
export const CAMERA_GUIDE_STEPS = 3

export const CAMERA_INDICATOR_COPY = Object.freeze({
  en: Object.freeze({
    title: 'Camera indicator on iPhone',
    summary: 'What the green indicator means',
    intro: [
      'The green indicator on your iPhone shows when the camera is being accessed.',
    ],
    stepsTitle: 'If the green indicator remains visible when you are not using the camera, try the following:',
    steps: [
      'Close and reopen InfoOnTheGo.',
      'Check Control Center to see which app is using or has recently used the camera.',
      'Restart your iPhone.',
      'If the issue continues, contact Customer Service.',
    ],
    contact: 'Contact Customer Service',
    visual: Object.freeze({
      title: 'Visual guides',
      model: 'Your iPhone',
      models: Object.freeze({ 'face-id': 'iPhone with Face ID', 'home-button': 'iPhone with a Home button' }),
      topics: Object.freeze({
        reopen: 'Close and reopen InfoOnTheGo',
        'control-center': 'Check the camera indicator in Control Center',
        restart: 'Restart your iPhone',
      }),
      allSteps: 'All steps',
      step: (n, total) => `Step ${n} of ${total}`,
      open: 'tap to open full size',
      stepByStep: 'View step by step',
      video: 'Video guide · about 30 seconds',
    }),
  }),
  sv: Object.freeze({
    title: 'Kameraindikatorn på iPhone',
    summary: 'Vad den gröna indikatorn betyder',
    intro: [
      'Den gröna indikatorn på din iPhone visar när kameran används.',
    ],
    stepsTitle: 'Om den gröna indikatorn fortsätter att synas när du inte använder kameran, prova följande:',
    steps: [
      'Stäng och öppna InfoOnTheGo igen.',
      'Öppna Kontrollcenter och se vilken app som använder eller nyligen har använt kameran.',
      'Starta om din iPhone.',
      'Om problemet kvarstår, kontakta kundtjänst.',
    ],
    contact: 'Kontakta kundtjänst',
    visual: Object.freeze({
      title: 'Bild- och videoguider',
      model: 'Din iPhone',
      models: Object.freeze({ 'face-id': 'iPhone med Face ID', 'home-button': 'iPhone med hemknapp' }),
      topics: Object.freeze({
        reopen: 'Stäng och öppna InfoOnTheGo igen',
        'control-center': 'Kontrollera kameraindikatorn i Kontrollcenter',
        restart: 'Starta om din iPhone',
      }),
      allSteps: 'Alla steg',
      step: (n, total) => `Steg ${n} av ${total}`,
      open: 'tryck för att öppna i full storlek',
      stepByStep: 'Visa steg för steg',
      video: 'Videoguide · cirka 30 sekunder',
    }),
  }),
})

export function cameraIndicatorCopy(language) {
  return String(language || '').toLowerCase().startsWith('sv') ? CAMERA_INDICATOR_COPY.sv : CAMERA_INDICATOR_COPY.en
}

// Address of a visual guide file, with the media version so a changed file is
// not taken from an old cache.
export function cameraGuideFile(name) {
  return `/guides/camera/${name}?v=${CAMERA_GUIDE_MEDIA_VERSION}`
}

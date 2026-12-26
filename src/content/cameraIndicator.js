// Customer text for the "Camera indicator on iPhone" card in Tips & Updates.
// English by default, Swedish when the app language is Swedish.
export const CAMERA_INDICATOR_COPY = Object.freeze({
  en: Object.freeze({
    title: 'Camera indicator on iPhone',
    summary: 'What the green indicator means',
    intro: [
      'The green indicator on your iPhone is a privacy feature that shows when the camera is being accessed.',
      'It is normal for the green indicator to appear when using the camera in InfoOnTheGo. The indicator does not necessarily mean that photos or videos are being recorded, saved or uploaded.',
    ],
    stepsTitle: 'If the green indicator remains visible after closing the camera:',
    steps: [
      'Close and reopen InfoOnTheGo.',
      'Check Control Center to see which app is accessing the camera.',
      'If the indicator remains visible, restart your iPhone.',
      'If the issue continues, contact Customer Service.',
    ],
    contact: 'Contact Customer Service',
  }),
  sv: Object.freeze({
    title: 'Kameraindikatorn på iPhone',
    summary: 'Vad den gröna indikatorn betyder',
    intro: [
      'Den gröna indikatorn på din iPhone är en integritetsfunktion som visar när kameran används.',
      'Det är normalt att den gröna indikatorn visas när du använder kameran i InfoOnTheGo. Indikatorn betyder inte nödvändigtvis att foton eller videor spelas in, sparas eller laddas upp.',
    ],
    stepsTitle: 'Om den gröna indikatorn fortfarande syns efter att du har stängt kameran:',
    steps: [
      'Stäng och öppna InfoOnTheGo igen.',
      'Öppna Kontrollcenter för att se vilken app som använder kameran.',
      'Om indikatorn fortfarande syns, starta om din iPhone.',
      'Om problemet kvarstår, kontakta kundtjänst.',
    ],
    contact: 'Kontakta kundtjänst',
  }),
})

export function cameraIndicatorCopy(language) {
  return String(language || '').toLowerCase().startsWith('sv') ? CAMERA_INDICATOR_COPY.sv : CAMERA_INDICATOR_COPY.en
}

// Text for the "New version available" card, English by default and Swedish
// when the app language is Swedish. Status messages from the update flow are
// written in English and translated here for display.
const STATUS_SV = Object.freeze({
  'Finish your current activity before updating.': 'Avsluta det du håller på med innan du uppdaterar.',
  'Checking for the latest version…': 'Söker efter den senaste versionen…',
  'Update failed. Please try again.': 'Uppdateringen misslyckades. Försök igen.',
  'Your app is up to date': 'Appen är uppdaterad',
  'Updating…': 'Uppdaterar…',
})

export const UPDATE_CARD_COPY = Object.freeze({
  en: Object.freeze({
    title: 'New version available',
    body: 'Updating usually takes just a few seconds. You can also update later.',
    bodyRequired: 'Updating usually takes just a few seconds.',
    updateNow: 'Update now',
    later: 'Later',
    status: (message) => message,
  }),
  sv: Object.freeze({
    title: 'Ny version tillgänglig',
    body: 'Uppdateringen tar oftast bara några sekunder. Du kan också uppdatera senare.',
    bodyRequired: 'Uppdateringen tar oftast bara några sekunder.',
    updateNow: 'Uppdatera nu',
    later: 'Senare',
    status: (message) => STATUS_SV[message] || message,
  }),
})

export function updateCardCopy(language) {
  return String(language || '').toLowerCase().startsWith('sv') ? UPDATE_CARD_COPY.sv : UPDATE_CARD_COPY.en
}

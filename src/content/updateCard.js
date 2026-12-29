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
    body: 'Updating usually takes just a few seconds. If you choose Later, the app will update automatically the next time you restart it.',
    updateNow: 'Update now',
    later: 'Later',
    requiredTitle: 'Update required',
    requiredBody: 'This update is needed to keep using InfoOnTheGo. Updating usually takes just a few seconds.',
    requiredWaiting: 'An important update is ready. It starts when you have finished your current payment or scan.',
    tryAgain: 'Try again',
    status: (message) => message,
  }),
  sv: Object.freeze({
    title: 'Ny version tillgänglig',
    body: 'Uppdateringen tar oftast bara några sekunder. Om du väljer Senare uppdateras appen automatiskt nästa gång du startar om den.',
    updateNow: 'Uppdatera nu',
    later: 'Senare',
    requiredTitle: 'Uppdatering krävs',
    requiredBody: 'Den här uppdateringen behövs för att du ska kunna fortsätta använda InfoOnTheGo. Uppdateringen tar oftast bara några sekunder.',
    requiredWaiting: 'En viktig uppdatering är klar. Den startar när du har avslutat din pågående betalning eller skanning.',
    tryAgain: 'Försök igen',
    status: (message) => STATUS_SV[message] || message,
  }),
})

export function updateCardCopy(language) {
  return String(language || '').toLowerCase().startsWith('sv') ? UPDATE_CARD_COPY.sv : UPDATE_CARD_COPY.en
}

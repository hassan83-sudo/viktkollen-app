import React from 'react'

/**
 * Informational purchase summary in the customer's market language.
 * This is not a substitute for the complete statutory consumer disclosures.
 * Keep payment eligibility controlled by billingCountries and the server.
 */
const notices = {
  ES: { lang: 'es', title: 'Información antes de comprar', body: 'Consulta el precio, la duración, la renovación y las condiciones de cancelación antes de confirmar el pago. El pago se procesa en coronas suecas (SEK).' },
  PT: { lang: 'pt', title: 'Informações antes da compra', body: 'Consulte o preço, a duração, a renovação e as condições de cancelamento antes de confirmar o pagamento. O pagamento é processado em coroas suecas (SEK).' },
  IT: { lang: 'it', title: 'Informazioni prima dell’acquisto', body: 'Verifica prezzo, durata, rinnovo e condizioni di annullamento prima di confermare il pagamento. Il pagamento viene elaborato in corone svedesi (SEK).' },
  FR: { lang: 'fr', title: 'Informations avant l’achat', body: 'Vérifiez le prix, la durée, le renouvellement et les conditions de résiliation avant de confirmer le paiement. Le paiement est traité en couronnes suédoises (SEK).' },
  GR: { lang: 'el', title: 'Πληροφορίες πριν από την αγορά', body: 'Ελέγξτε την τιμή, τη διάρκεια, την ανανέωση και τους όρους ακύρωσης πριν επιβεβαιώσετε την πληρωμή. Η πληρωμή γίνεται σε σουηδικές κορώνες (SEK).' },
  CY: { lang: 'el', title: 'Πληροφορίες πριν από την αγορά', body: 'Ελέγξτε την τιμή, τη διάρκεια, την ανανέωση και τους όρους ακύρωσης πριν επιβεβαιώσετε την πληρωμή. Η πληρωμή γίνεται σε σουηδικές κορώνες (SEK).' },
  HR: { lang: 'hr', title: 'Informacije prije kupnje', body: 'Prije potvrde plaćanja provjerite cijenu, trajanje, obnovu i uvjete otkazivanja. Plaćanje se obrađuje u švedskim krunama (SEK).' },
  BG: { lang: 'bg', title: 'Информация преди покупка', body: 'Проверете цената, срока, подновяването и условията за отказ преди потвърждаване на плащането. Плащането се обработва в шведски крони (SEK).' },
  CR: { lang: 'es', title: 'Información antes de comprar', body: 'Revise el precio, la duración, la renovación y las condiciones de cancelación antes de confirmar el pago. El pago se procesa en coronas suecas (SEK).' },
}

export default function CountryPurchaseNotice({ country }) {
  const notice = notices[country]
  if (!notice) return null
  return (
    <aside className="billing-country-disclosure" lang={notice.lang} aria-label={notice.title}>
      <strong>{notice.title}</strong>
      <p>{notice.body}</p>
    </aside>
  )
}

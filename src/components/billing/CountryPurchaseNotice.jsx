import React from 'react'

/**
 * Mandatory pre-purchase facts for the 12 payment countries:
 * price, currency, period, renewal, cancellation.
 * Payment eligibility stays in billingCountries and the server.
 */
const PRICE = 'SEK 12'
const PERIOD = '30 days'
const CURRENCY = 'SEK'

const notices = {
  ES: {
    lang: 'es',
    title: 'Información de compra',
    body: `Precio: ${PRICE} por ${PERIOD}. Cobro en coronas suecas (${CURRENCY}); el precio incluye IVA sueco. Compra única, sin renovación automática. Puedes cancelar en la app en cualquier momento, sin permanencia ni preaviso; el acceso continúa hasta el final del periodo pagado y no hay más cobros.`,
  },
  PT: {
    lang: 'pt',
    title: 'Informações de compra',
    body: `Preço: ${PRICE} por ${PERIOD}. Cobrança em coroas suecas (${CURRENCY}); o preço inclui IVA sueco. Compra única, sem renovação automática. Pode cancelar na app a qualquer momento, sem fidelização nem pré-aviso; o acesso continua até ao fim do período pago e não há novas cobranças.`,
  },
  IT: {
    lang: 'it',
    title: 'Informazioni di acquisto',
    body: `Prezzo: ${PRICE} per ${PERIOD}. Addebito in corone svedesi (${CURRENCY}); il prezzo include IVA svedese. Acquisto una tantum, senza rinnovo automatico. Puoi disdire nell’app in qualsiasi momento, senza vincoli né preavviso; l’accesso resta fino alla fine del periodo pagato e non ci sono ulteriori addebiti.`,
  },
  FR: {
    lang: 'fr',
    title: 'Informations d’achat',
    body: `Prix : ${PRICE} pour ${PERIOD}. Paiement en couronnes suédoises (${CURRENCY}) ; le prix inclut la TVA suédoise. Achat unique, sans renouvellement automatique. Vous pouvez résilier dans l’application à tout moment, sans engagement ni préavis ; l’accès continue jusqu’à la fin de la période payée, sans nouvel prélèvement.`,
  },
  GR: {
    lang: 'el',
    title: 'Πληροφορίες αγοράς',
    body: `Τιμή: ${PRICE} για ${PERIOD}. Χρέωση σε σουηδικές κορώνες (${CURRENCY})· η τιμή περιλαμβάνει σουηδικό ΦΠΑ. Εφάπαξ αγορά, χωρίς αυτόματη ανανέωση. Μπορείτε να ακυρώσετε στην εφαρμογή οποιαδήποτε στιγμή, χωρίς δέσμευση ή προειδοποίηση· η πρόσβαση συνεχίζεται μέχρι το τέλος της πληρωμένης περιόδου χωρίς νέα χρέωση.`,
  },
  CY: {
    lang: 'el',
    title: 'Πληροφορίες αγοράς',
    body: `Τιμή: ${PRICE} για ${PERIOD}. Χρέωση σε σουηδικές κορώνες (${CURRENCY})· η τιμή περιλαμβάνει σουηδικό ΦΠΑ. Εφάπαξ αγορά, χωρίς αυτόματη ανανέωση. Μπορείτε να ακυρώσετε στην εφαρμογή οποιαδήποτε στιγμή, χωρίς δέσμευση ή προειδοποίηση· η πρόσβαση συνεχίζεται μέχρι το τέλος της πληρωμένης περιόδου χωρίς νέα χρέωση.`,
  },
  HR: {
    lang: 'hr',
    title: 'Podaci o kupnji',
    body: `Cijena: ${PRICE} za ${PERIOD}. Naplata u švedskim krunama (${CURRENCY}); cijena uključuje švedski PDV. Jednokratna kupnja, bez automatskog obnavljanja. Možete otkazati u aplikaciji u bilo koj trenutku, bez obveze i otkaznog roka; pristup traje do kraja plaćenog razdoblja bez daljnje naplate.`,
  },
  BG: {
    lang: 'bg',
    title: 'Информация за покупка',
    body: `Цена: ${PRICE} за ${PERIOD}. Плащане в шведски крони (${CURRENCY}); цената включва шведско ДДС. Еднократно плащане, без автоматично подновяване. Можете да откажете в приложението по всяко време, без обвързаност и предизвестие; достъпът продължава до края на платения период без допълнително таксуване.`,
  },
  US: {
    lang: 'en',
    title: 'Purchase information',
    body: `Price: ${PRICE} for ${PERIOD}. Charged in Swedish kronor (${CURRENCY}). One-time purchase, no automatic renewal. Cancel in the app at any time with no contract or notice period; access continues until the paid period ends and there is no further charge.`,
  },
  AU: {
    lang: 'en',
    title: 'Purchase information',
    body: `Price: ${PRICE} for ${PERIOD}. Charged in Swedish kronor (${CURRENCY}). Australian GST is not added at checkout while sales stay below the existing GST registration threshold. One-time purchase, no automatic renewal. Cancel in the app at any time with no contract or notice period; access continues until the paid period ends and there is no further charge.`,
  },
  NZ: {
    lang: 'en',
    title: 'Purchase information',
    body: `Price: ${PRICE} for ${PERIOD}. Charged in Swedish kronor (${CURRENCY}). New Zealand GST is not added at checkout while sales stay below the existing GST registration threshold. One-time purchase, no automatic renewal. Cancel in the app at any time with no contract or notice period; access continues until the paid period ends and there is no further charge.`,
  },
  AR: {
    lang: 'es',
    title: 'Información de compra',
    body: `Precio: ${PRICE} por ${PERIOD}. Cobro en coronas suecas (${CURRENCY}). InfoOnTheGo no agrega IVA argentino en el pago; las entidades financieras argentinas pueden percibir IVA del 21 % según RG 4240/2018 (ARCA). Compra única, sin renovación automática. Podés cancelar en la app en cualquier momento, sin permanencia ni preaviso; el acceso sigue hasta el final del periodo pagado y no hay más cobros.`,
  },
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

export const PURCHASE_NOTICE_COUNTRIES = Object.freeze(Object.keys(notices))

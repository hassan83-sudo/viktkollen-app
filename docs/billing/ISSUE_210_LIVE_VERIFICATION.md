# Publicerad provperiod: kundflöde och gemensam skanningskvot

Datum: 2026-11-28. Miljö: `https://viktkollen-app.vercel.app`.

Ett separat, disponibelt e-post/lösenordskonto användes. Inga befintliga kundkonton, betalningsinstrument, SumUp-anrop eller förnyelser användes eller ändrades. De tidigare godkända databastesterna återkördes inte.

## Observerat i den publicerade appen

- Garderoben var låst före provstart och visade **Starta 30 dagar gratis**.
- Ett klick aktiverade `TRIALING` och öppnade garderoben direkt, utan betalningsformulär, kortuppgifter eller SumUp-navigering.
- Garderob, checklistor, egenvård och matkalender öppnades med det nya kontot. Servern gav `accessGranted: true` och `allowed` för motsvarande abonnemangsfunktioner.
- Serverns start var `2026-11-28T19:52:09.048046Z` och slut `2026-12-28T19:52:09.048046Z`. Alla skanningssvar använde samma period, som passerar månadsskiftet. Testet flyttade inte produktionsklockan eller några perioddatum.

## Riktiga analysanrop

Den första naturanalysen och första matanalysen utfördes via appens bilduppladdning. Resterande tillåtna analyser gick genom samma publicerade API:er med testkontots vanliga session och serverutfärdade bildsamtycken. Bilderna var projektets egna, icke-personliga testmotiv.

| Ordning | Analys | Publicerat svar | Gemensamt använt | Kvar |
| --- | --- | --- | --- | --- |
| 1 | AI Natur, appen | Slutfört AI-resultat | 1 | 4 |
| 2 | Mat, appen | Slutfört näringsresultat | 2 | 3 |
| 3 | AI Natur | HTTP 200 | 3 | 2 |
| 4 | Mat | HTTP 200 | 4 | 1 |
| 5 | AI Natur | HTTP 200 | 5 | 0 |
| Ytterligare naturförsök | AI Natur, även via appen | HTTP 429, ingen ny analys | 5 | 0 |
| Ny, tidigare oanalyserad matbild | Mat | HTTP 429, ingen ny analys | 5 | 0 |

Den publicerade kvotöversikten visade `limit: 5`, `used: 5`, `reserved: 0`, `remaining: 0` och `DENIED_QUOTA_EXCEEDED`. Nya autentiserade läsningar gav inte en ny gratiskvot.

## Hittade och avgränsat rättade fel

1. En kvotfråga för `ai.nature.identification` svarade `DENIED_UNKNOWN_FEATURE`, trots att analysen korrekt förbrukade `food.scan`. Läsadaptern använder nu samma bokföring, gräns och period för båda frågorna och behåller den efterfrågade funktionsetiketten. Inga reservationer eller kvotdata ändras av läsningen.
2. Naturvyn visade "AI Natur är inte tillgänglig just nu" när kvoten var slut. Natur-API:t ger nu ett uttryckligt besked om den gemensamma periodkvoten och markerar att omedelbar återförsökning inte hjälper. Klienten visar serverns säkra felmeddelande. Den korta anropsbegränsningen behåller sitt separata besked.

Verifiering av rättningarna: sju nya, riktade tester godkända (tre kvotläsningsfall med simulerade datakällor, ett serverfall utan AI-dispatch och tre klientfall). Inga tidigare databastester kördes. Bygge och diffkontroll godkända.

Ändrade kodfiler: `api/_shared/billing/quotaRead.js`, `api/_shared/aiNatureHttpHandler.js` och `src/features/ai-nature/aiNatureAnalysisService.js`. Tillhörande tester finns i `api/billing/user/durableReads.test.js`, `api/ai-nature-identification/index.test.js` och `src/features/ai-nature/aiNatureAnalysisService.test.js`.

Ingen databas-, SumUp-, betalnings- eller förnyelsemigration ingår i rättningen.

## Avslutad kontorensning 2026-11-30

Testkontot är borttaget efter en ny raderingsbekräftelse med det granskade,
oförändrade transaktionskommandot. Auth-identitet, sessioner, förnyelsetoken och
garderobsdata är borta. Testprovabonnemanget är CANCELED; oföränderliga
kvot-/revisionsposter behålls för det borttagna kontots tekniska UUID.
Det skyddade 12-kronorsabonnemangets, betalningsinstrumentets och förnyelsernas
kontrollsummor är oförändrade. Inga godkända tester återkördes.
Se [slutrapporten](../SPRINT_COMPLETION_20261130.md).

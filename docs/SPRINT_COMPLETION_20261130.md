# Slutrapport – produktionsköer och rensning av provkonto

Datum: 2026-11-30.

## Leverans och produktion

PR #214 är mergad till main med commit
`b01b1bd2646bfd449debca77aff88143cac4bc9b`.
Produktionsbygget `dpl_HNJNBkpArmkMzJWjpcwod3v9BSxH` för denna commit är READY.

Efter godkännanden installerades grundmigrationen
`20261129151000_support_queue_lanes.sql` och därefter exakt den granskade
`20261130083020_support_priority_queues.sql` i Production
(`bxmdlckrlwzdtcxnsqqr`). Grundmigrationen behövdes eftersom produktion saknade
den befintliga köklassificeringen. Inga nya funktioner byggdes i detta slutsteg.

SHA-256 för den granskade 3:1-migrationen:
`d418005bc2eff2aad923076820fa6c494da5f4e0684bd2cb701e0de0f0c4a630`.

Installerade funktionskroppar matchar exakt samma kontrollsummor som den granskade
filen och Staging. Det partiella täckande FIFO-indexet är giltigt/färdigbyggt,
triggern är aktiv och den delade 3:1-räknaren är initierad till 0.
Direkt åtkomst för webbläsarrollerna är fortsatt spärrad.

Den läsande produktionskontrollen gav:

- Publicerat kund-API: HTTP 200, `ok: true`.
- Administratörens installerade kö-RPC: `ok: true`, två köer, 50 ärenden per sida
  och kö, verkliga antal betalande/gratis/totalt `0/0/0`.
- Befintliga ärenden: oförändrat antal 0 och kontrollsumma
  `d751713988987e9331980363e24189ce` före/efter.
- Befintliga funktioner för åtkomst, massutskick och supportaviseringar:
  oförändrade kontrollsummor före/efter.

De tomma produktionsköerna användes inte för att simulera tre avslut och en
gratistur. De 17 redan godkända kötesterna, inklusive skalningsprovet med
100 001 ärenden, kördes inte om. Installationskontroller och läsande
produktionskontroll kompletterar den tidigare verifieringen.

## Testkontot rensat

Det senast granskade `DO $cleanup$`-kommandot kördes oförändrat efter en ny
raderingsbekräftelse. Testkontots UUID var
`99b9aa15-16e9-48de-be65-70b8e5af07e6` och testprovabonnemangets ID
`60fe1f3a-1305-4e11-9fd9-89063f00c064`.

Kommandots identitets- och relationsspärrar samt kontroller av övriga kunder,
abonnemang, betalningsinstrument och förnyelser passerade. Hela kommandot kördes
som en transaktion med felutlöst återställning vid avvikelse.

Efterkontrollen visade:

| Objekt för testkontot | Resultat |
| --- | --- |
| Auth-användare | 0 |
| Inloggningsidentiteter | 0 |
| Sessioner | 0 |
| Förnyelsetoken | 0 |
| Garderobsdata | 0 |
| Testprovabonnemang | CANCELED |
| Planbokföring | plan.free |

Oföränderliga kvot-/revisionsposter för verkliga AI-anrop behålls som historik
kopplad till det borttagna testkontots tekniska UUID. De är inte ett aktivt konto.
Tillfälliga lokala testuppgifter och kontoskript togs bort.

## Skyddat abonnemang och förnyelse

Abonnemang `3ad2bfcf-431b-42c4-9c8f-bf32c6cff0c1` är fortfarande ACTIVE.
Kontrollsummorna före produktionsinstallation, efter rensning och från den
ursprungliga verifieringen är identiska:

| Skyddat objekt | MD5 |
| --- | --- |
| 12-kronorsabonnemang | `ff5d274b9e1d6f4191f82336d96d0d23` |
| Betalningsinstrument | `1447996829629bde8bba2c673e6e8339` |
| Förnyelseposter | `d751713988987e9331980363e24189ce` |

Lagrad period slutar fortfarande `2026-12-02T12:31:32.39Z`; den tidigare
planerade förnyelsen den 3 december berördes inte. Inga SumUp-anrop,
betalningar eller förnyelser initierades. Betalningssystemets kod,
provperiodens villkor och skanningskvoter ändrades inte.

## Kvarstående begränsning

Ingen blockerare för denna sprint återstår. PR #214:s automatiska
tillgänglighetskontroll rapporterade tre tidigare kända fel i
`confirmDialog.test.jsx` och `labelInName.test.jsx`; de lämnades orörda eftersom
de ligger utanför köleveransen. Ingen omkörning startades i detta slutsteg.

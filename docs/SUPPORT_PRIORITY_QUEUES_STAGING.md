# Prioriterade kundtjänstköer – Staging

Datum: 2026-11-30. Projekt: `armtslzspuebmlysnooq` (Staging).

Den uttryckligen granskade och godkända migrationen
`supabase/migrations/20261130083020_support_priority_queues.sql` installerades
endast i Staging. Filens SHA-256 är
`d418005bc2eff2aad923076820fa6c494da5f4e0684bd2cb701e0de0f0c4a630`.
Innehållet ändrades inte efter godkännandet.

Grundmigrationen `20261129151000_support_queue_lanes.sql` fanns redan på main
och installerades tidigare i Staging. Supabase-verktyget registrerade dessa två
installationer med versionerna `20261130083833` (`support_queue_lanes`) respektive
`20261130093115` (`support_priority_queues`). Ingen produktionsmigration utfördes.
Merge till main installerar inte SQL-migrationer automatiskt; produktionsdatabasen
behöver ett separat godkänt installationssteg.

## Köbeteende

- Två separata köer för aktuellt betalande kunder respektive gratis/provkonton.
- Äldsta ärendet först inom varje kö, med ärende-ID som stabil skiljeregel.
- Servern beräknar könummer från 1, verkliga antal och 50 ärenden per sida och kö.
- Köplats och antal uppdateras efter svar/avslut och genom befintlig 30-sekunderspollning.
- En tom sista sida flyttas automatiskt till sista giltiga sidan.
- Serverns delade räknare väljer tre betalande turer följt av en gratistur när båda
  köerna väntar. Den valda kön visas först. Administratörens befintliga möjlighet
  att hantera ett enskilt ärende manuellt finns kvar; ingen automatisk besvarande
  eller tvångstilldelning införs.
- Massutskick och statusändringar inom väntande läge förbrukar ingen tur.
- Kundens köposition visas utan att andra kunders identiteter eller ärenden lämnas ut.

Klassificeringen läser aktuella abonnemang som en gemensam mängd i stället för
en abonnemangsfråga per ärende. Ett partiellt täckande index stöder FIFO-läsningen.
Endast sidans ärendetrådar returneras.

## Befintliga funktioner bevarade

Installationen raderade eller uppdaterade inga ärenderader. Stagings befintliga
ärende hade samma innehåll före och efter: antal `1`, MD5
`195478c87e18f461f2ef494bac6a6f1c`.

Kontrollsummor före/efter var identiska för:

| Objekt | MD5 |
| --- | --- |
| Kundkommandots befintliga skrivgren, normaliserat blankutrymme | `82596152abc56e2e656947cc71434e0f` |
| Administratörskommandots befintliga skrivgren, normaliserat blankutrymme | `1ec945c18ddce559d8edc4786ad0eb86` |
| `support.paid_eligible` | `8ce2101969fffbf33ceb49ba0035913b` |
| `support.queue_is_paid` | `c27fe574cee968f893705ff79590e169` |
| `support.bulk_delay_notice` | `f37e05aa5adeacdbfd2db25bf8f58688` |
| `support.claim_pending_alerts` | `ee65639d4c2a932346659707d774ba37` |

Befintliga funktionsgrants och RLS på ärendetabellen var oförändrade. De nya
köobjekten är åtkomliga för `service_role`; `anon` och `authenticated` saknar
direkt åtkomst. Kundtjänstens angivna öppettider och svarstider ändrades inte.

## Installationsverifiering efter godkännande

Enbart läsande kontroll av installerade databasobjekt och kontrollsummor utfördes.
Inga testärenden skapades och inget befintligt ärende besvarades, avslutades eller
ändrades för verifieringen.

- `support_waiting_fifo_covering`: giltigt och färdigbyggt, rätt kolumner och villkor.
- Det ersatta indexet `support_waiting_created` är borttaget; inga data togs bort.
- `support_queue_turn`: aktiv trigger med rätt funktion och händelse.
- `support.queue_turn`: exakt den initierade raden, `paid_since_free = 0`.
- Installerade funktionskroppar matchar den godkända filen:

| Funktion | MD5 av funktionskroppen |
| --- | --- |
| `waiting_queue` | `35d1d6b3151d9a9a48d3a316104dd3d3` |
| `advance_queue_turn` | `9bc5c33e37edb731d4c0927aeaca49e0` |
| `customer_command` | `1de37c3df2f25acdacffd5ce09f3ecca` |
| `admin_command` | `c6931dcf0cefc7c7060bb8d33b9187fd` |

Supabases säkerhetskontroll gav samma befintliga fynd som före installationen;
inga nya fynd infördes. Befintliga fynd utanför denna ändring lämnades orörda.

## Tidigare godkänd verifiering – inte återkörd efter godkännandet

17 riktade kötester godkända: PostgreSQL-köer, API-sidparametrar och kövyn.
Skalningsprovet använde 100 001 ärenden och 10 002 kunder i en lokal PGlite-databas;
första listläsningen tog 787 ms. Detta är ett lokalt mätvärde, ingen utlovad
produktionstid. Frågeplanen verifierade mängdbaserad klassificering och FIFO-index.

Efter installationen kördes endast bygg-, lint- och diffkontroll för leveransen,
utöver de läsande installationskontrollerna ovan. De 17 testerna kördes inte om.

## Betalningssystem och produktionsmiljö

Migrationen skriver endast i `support` och läser abonnemang för köplacering.
Inga betalningsfunktioner, SumUp-anrop, förnyelsejobb eller abonnemang ändras.
Inga databasoperationer utfördes i produktionsprojektet under installationen.
Det skyddade 12-kronorsabonnemanget och förnyelsen den 3 december berördes därför
inte av denna Staging-installation.

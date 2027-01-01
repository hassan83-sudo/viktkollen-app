# Nature Scan – internt underlag för integritetsskydd
Status: separat Preview-sprint. Ingen ändring av kundernas informationssidor, sociala inlägg eller Production. Publicera inte en skyddsbeskrivning som inkluderar den lokala kontrollen innan den är driftsatt och verifierad.

## Verifierat i Production före sprinten
- Naturanalysen kräver godkännande (eller giltigt sparat godkännande för aktuell leverantör) och serverutfärdad bildbunden samtyckestoken.
- AI:n instrueras att inte identifiera en verklig människa som huvudmotiv. Blockerat eller osäkert naturresultat förbrukar ingen skanning. Kontrollen sker efter uppladdning.
- Den befintliga lokala människokontrollen används i matskanning och tidigare AI Natur, men saknades i nuvarande Nature Scan.
- Appen har skydd mot videoanrop före användaraktivering i webbläsare som stöder userActivation, frigör registrerade appägda kamerastreams vid livscykelhändelser och städar tillfälliga filinput när ett kameraförsök avslutas. Detta garanterar inte att iOS interna kameraresurser frigörs.
- Spärren mot upprepade obesvarade kameraförsök är ett separat Preview-spår, inte inkluderat i denna sprint.

## Denna ändring
Nature Scan återanvänder den befintliga lokala persondetektorn för den exakta kodade bilden innan samtyckestoken begärs eller bild skickas. Detekterad person, misslyckad kontroll eller avbruten kontroll stoppar uppladdningen. Ingen kvotreservation uppstår för dessa lokala stopp. Befintlig modell/serverkontroll, kameraåtkomst, samtyckesdialog, betalningar, kvoter och Service Worker förändras inte. Endast nödvändiga felmeddelanden kan visas.

## Begränsningar och inför lansering
- Automatisk detektering är statistisk och kan både missa personer och felaktigt blockera bilder utan människor eller närbilder av en hand. Se SCAN_PERSON_PROTECTION.md.
- Lokal kontroll görs på enheten. Den identifierar inte människors identitet. Den befintliga serverkontrollen är inte en garanti mot alla människor i bakgrunden och sker först efter uppladdning.
- Modeller och WASM hämtas från appens egen origin. Första kontrollen kan ta längre tid; den får inte automatiskt förbikopplas vid laddningsfel.
- Verifiera riktiga enheter i Preview före produktionsintegration (Safari, Chrome och Edge på iPhone samt Android). Den lokala kontrollen ändrar inte iOS hantering av hemskärmsikoner.
- Inga nya kundtexter eller Facebook-inlägg i denna sprint.

## Underlag vid kundfrågor (först efter driftsättning och verifiering)
InfoOnTheGo är utformad för att identifiera naturmotiv, inte personer. Vid Nature Scan kontrolleras bilden lokalt för människor innan den skickas för AI-analys. När kontrollen upptäcker en person eller inte kan genomföras stoppas uppladdningen. AI-analysen har också en regel mot personidentifiering. Automatisk detektering är inte felfri; undvik därför att fotografera människor och använd en bild utan personer. Blockerade naturresultat förbrukar ingen skanning. Appen har dessutom skydd för kamerahanteringen, men kan inte styra operativsystemets interna kameraresurser.

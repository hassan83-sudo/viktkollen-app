# Byxpassform – väntar på visuell granskning

Gren: `feature/wardrobe-pants-fit`, bas `451917f` (Cursors implementation).
Ingen merge till main är gjord eller godkänd för denna rättning.

## Orsak och ändring

Den tidigare konstruktionen lät två fulla höftskal överlappa, multiplicerade
kroppens bredd med både ease och bildens breddförhållande och smalnade benen
efter dockans vader/anklar. En separat grenremsa återanvände dessutom tyg från
ett utfyllt mellanrum i originalfotot.

Byxorna har nu två sammanfogade halva höftpaneler som öppnar i två ben vid
grenen. Gemensamma mittsömmar ersätter överlappande innerväggar och den separata
grenremsan. Benens knä-, vad- och fållvidd utgår från plaggets proportioner med
en minsta frigång mot kroppen. Kurvorna har mjuka övergångar och ytterkonturen
begränsas av de oförändrade armarnas fria utrymme.

UV-mappningen följer uppmätta opaka bildkonturer rad för rad. Den undviker att
sampla mellanrummet mellan benen. Originalpixlarna för Byxor/Jeans fylls inte
längre över med blandat grentyg. Klassificeringen behåller slim, regular och
loose, men låter inte en bred rise ensam klassificera smala ben som loose.

Dockornas kroppsgeometri, kameran, rotationen, klädlagringen och övriga
plaggkonstruktioner har inte ändrats. Inga bibliotek eller AI-tjänster har lagts
till. Detta är en geometrisk förhandsvisning, inte en fysisk CLO-tygsimulering.

## Verifiering

Enbart fem nya tester i `wardrobePantsPattern.test.js` kördes:

- Alla tre passformer håller frigång mot båda dockornas armar.
- Fållvidderna skiljer mellan slim, regular och loose och krymper inte till ankeln.
- Sammanfogade kanter är slutna, utom de avsiktliga öppningarna vid midja/fåll.
- Texturkoordinater ligger på originalets opaka tyg; källpixlarna ändras inte.
- Bred rise felklassificerar inte ett avsmalnande ben som loose.

Resultat: 5 godkända. Tidigare godkända tester kördes inte om. Produktionsbygge,
riktad ESLint och diffkontroll godkända. Befintlig varning om stora byggchunkar
kvarstår; inga beroenden ändrades.

## Faktiska renderade vyer

Lokal förhandsvisning: http://127.0.0.1:5282/pants-fit-preview.html

Den använder samma `mountWardrobe3D`, geometri, textur- och rotationsshader som
garderoben. Sex vyer visas samtidigt: kvinna/man, framifrån/sida/bakifrån.
Slim, regular och loose har även granskats i dessa faktiska WebGL-vyer.

Förvalt originalmotiv är ett märkt kontrollplagg med väv, fickor och sömmar.
De bifogade referensbilderna innehöll inga byxor. Därför görs inget påstående
om att kontrollplagget är ett foto av användarens sparade plagg. En lokal
originalbild kan väljas i förhandsvisningen utan nätverksanrop eller sparning.
Som tidigare används samma frontfoto även på baksidan; inget verkligt bakfoto
eller dold plaggdetalj återskapas.

Förhandsvisningsfiler och de faktiska skärmbilderna finns lokalt i
`pants-fit-preview.html`, `pants-fit-preview.js` och `pants-fit-review/`.
De är inte produktionsfunktioner och ingår inte i appbygget. Servern lämnas igång.
Visuellt godkännande krävs före merge till main.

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

## Uppföljning från 779c593 – 2026-12-02

Övre panelens vinkelparametrisering är omfördelad så att lårens främre punkter
redan ligger framför låret före grendelningen. Den stora triangulära utspänningen
från gylfen ersätts av en kortare, sammanhängande övergång. Övre panelen upptar
tre fjärdedelar av respektive ring, och den återstående interna mittsömmen
utelämnas som tidigare ovanför grenen. UV-koordinaterna följer samma nya paneler.

Midjan har sänkts 7,2 modell-enheter jämfört med 779c593. Befintliga kroppsrader
under den lägre linningen visas så att inget glapp uppstår. Inga kroppsformer,
armar, huvuden, kamerainställningar eller rotationsfunktioner har ändrats.
En liten variation i plaggets djup ger mjukare fall och knäveck utan att ändra
bredden över höft, knä eller fåll.

Fyra nya tester i `wardrobePantsDrape.test.js` är godkända. Måttreferenser i
`fixtures/pants-779c593.json` är hämtade från just 779c593 och jämför de tre
passformerna på båda dockorna. Testerna verifierar lägre midja med oförändrade
bredder, minskad främre utspänning vid grenen, korrekt kroppstäckning under
linningen med orörda arm-/huvuddelar och begränsad variation i djupet.
Tidigare godkända tester, inklusive de fem från förra delsteget, kördes inte om.
Bygge, riktad ESLint och diffkontroll är godkända.

Visuell granskning använder nu ett riktigt jeansfoto:
[Jeans.jpg, Oktaeder, Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Jeans.jpg),
public domain. Mattbakgrunden är frilagd lokalt för förhandsvisningen; inga
tygpixlar har AI-genererats och inga betal-/AI-tjänster används. Originalfotot
med bakgrund finns lokalt i `pants-fit-review/jeans-original-photo.jpg`.
Förhandsvisningens lokala friläggning ändrar inte appens bildhantering eller
användarens sparade kläder. Baksidan återanvänder fortfarande frontfotot och
är inte ett påstående om hur verkliga bakfickor ser ut.

Faktiska sexvyer finns i `pants-fit-review/jeans-after-six-views.jpg`.
Före-jämförelsen använder exakt 779c593 med samma foto och finns i
`pants-fit-review/jeans-before-779c593.jpg`. Enskilda vyer heter
`jeans-v2-{woman,man}-{front,side,back}.png`.
Den lokala förhandsvisningen på port 5282 är igång i bakgrunden och öppnar
jeansfotot som standard. Inget är mergat till main.

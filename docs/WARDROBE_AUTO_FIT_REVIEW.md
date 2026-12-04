# Gemensam automatisk plaggpassform – visuell granskning återstår

Gren: `feature/wardrobe-auto-fit`, bas: `114876c` från main.
Ingen merge eller produktionspublicering är gjord.

## Genomförande

- Nytt lokalt mät- och anpassningslager i `wardrobeAutoFit.js`.
  Kontur, proportioner, längd och vidd läses från fotots alfamask.
  Profilerna används endast för rendering och skrivs inte till garderoben.
- Godkänd tröjgeometri och dess fotomätning används direkt, oförändrade.
  Hela `wardrobeShirtFit.js` är oförändrad.
- Godkänd byxgeometri används direkt. Normal hellängd är identisk med
  tidigare. En tydligt kortare kontur beskär samma mönster vid rätt höjd;
  grenen och dockans proportioner komprimeras inte.
- Shorts beskär samma godkända byxmönster. Bara de täckta delarna av dockans
  ben döljs, så underbenen fortfarande syns.
- Jackor, kappor, klänningar och kjolar anpassar sina befintliga skal med
  fotots kontur och proportioner. Kroppsfrigång begränsar minsta mått.
  Ärmar återanvänder den befintliga fotomappningen.
- Skor mäts var för sig efter den befintliga parsepareringen. Silhuetten
  styr längd, vidd, höjd och texturens koordinater. Ett osäkert par behåller
  sin befintliga modell. Strumpor och underkläder omfattas inte av det nya
  mätlagret.
- Färger, mönster och tryck kommer från originalpixlarna. De nya modellerna
  använder inte den gamla pixelreparationen vid grenen.
- Ingen ny tjänst, API, AI-körning eller dependency. Dockornas källgeometri,
  rotation, UI och lagringen av sparade plagg är oförändrade.

## Verifiering

Bara den nya filen `wardrobeAutoFit.test.js` har körts. De första åtta
testerna passerade efter att sko- och byxlängdsanpassningen färdigställts.
De skyddar routing, bevarad tröj-/byxmodell, oförändrade bildpixlar,
konturdriven längd och vidd, shorts med synliga underben, tygkoordinater,
individuella skor och beskurna byxor med oförändrat övre mönster.

En sista riktad körning omfattade den ändrade routingen och en ny kontroll
av kombinationen klänning/beskurna byxor: **2 godkända, 7 överhoppade**.
Totalt har samtliga **9 nya tester** passerat över dessa körningar.
Tidigare godkända testsamlingar
för tröjor, byxor, rotation och övriga funktioner har inte körts om.

Slutlig riktad ESLint, `git diff --check` och produktionsbygget passerade.
`wardrobeShirtFit.js` och `wardrobeStorage.js` är binärt oförändrade mot main.
Bygget ger den befintliga
varningen om stora chunkar.

## Gemensam lokal förhandsvisning

`http://127.0.0.1:5282/auto-fit-preview.html`

Nio val: kortärmad, långärmad, byxor, shorts, jacka, kappa, klänning, kjol
och skor. Varje val har båda dockorna framifrån, från sidan och bakifrån.
Knappen **Visa gemensam översikt** samlar faktiska renderade frontvyer.
HTML, JS och referensbilder ligger lokalt utanför versionshanteringen och
ingår inte i produktionsbygget. HTTP för HTML och JS verifierat med 200.

Referensfoton: [Clothing dataset](https://github.com/alexeygrigorev/clothing-dataset),
CC0, samt jeansfotot av Oktaeder (public domain) från föregående granskning.
Granskningsfotona har en lokal konturmask som behåller originalets RGB-pixlar.
Appens befintliga friläggning används fortfarande i själva appflödet.

## Kvarstående visuell kontroll och begränsningar

Webbläsarblockeringen från den första körningen är löst. Uppföljningen
nedan omfattar faktiska renderade vyer. Merge till main inväntar fortfarande
användarens visuella godkännande.

Ett enda foto anger inte absoluta mått eller verkligt djup. Mätningen ger
proportioner med säker frigång på den befintliga dockan, inte fysisk
tygsimulering. Baksidan återanvänder samma foto. En dold baksida, verklig
hälkonstruktion, huva eller annan dold geometri kan inte återskapas från
silhuetten. Foton utan tillförlitligt separerad kontur behåller den
befintliga modellen. De frilagda granskningsfotona verifierar inte appens
friläggning av godtyckliga mörka bakgrunder.

## Kategorirättningar efter visuell granskning av `325dff7`

- **Jacka:** den gamla breda halsringen och rörärmarna ersätts i det mätta
  ytterplagget med anrop till den godkända tröjans `shirtShellRings` och
  `shirtSleeveRings`. Originalfunktionerna är oförändrade. Bålens fotopanel
  separeras från sammanhängande ärmrader, så ärmarna inte breddar skalet
  eller sträcks över bröstet. Axelkupan använder ärmens eget tyg.
- **Kappa:** samma isydda ärmar, med handledslångt slut när fotot inte ger
  säker kort ärm. Skalet provas mot de faktiska byx-/innerplaggsytorna,
  inklusive diagonala punkter mellan maxbredd och maxdjup.
- **Klänning:** median över ett smalt konturband stabiliserar fållens mått.
  Enstaka smala kantpixlar får inte dra ihop nederkanten. Vidd ger inte
  samtidigt ett uppblåst djup. Bål och ben kontrolleras även där dockans
  nedre bål fortsätter under höftleden.
- **Kjol:** hela tvärsnittet av de två förskjutna benen och bålen måste
  ligga innanför tyget, inte bara axlarnas största radier.
- **Skor:** vertikala foton mappas häl till häl och tå till tå. Tätare ringar
  täcker de verkliga fot- och tåytorna. Häl och tå sluts. Fotots centrala
  hälöppning/innersula läggs inte på utsidan; en sammanhängande remsa från
  den synliga ytterkanten används där. Även trianglarnas inre UV-punkter
  kontrolleras, så interpolation inte passerar genom innersulan.

Rättningar beror på plaggkategori, kontur och geometri. Inga bild-id:n,
referensbildsmått eller fotofärger finns i produktionslogiken.

### Ny verifiering

`wardrobeFitCorrections.test.js` innehåller **9 nya kontroller**, samtliga
godkända över riktade körningar. Endast kontroller berörda av efterföljande
rättningar kördes igen under utvecklingen. De tidigare godkända filerna
`wardrobeAutoFit.test.js`, `wardrobeShirtFit.test.js` och
`wardrobe3dFit.test.js` har inte körts om.

En separat jämförelse mot exakt `325dff7` gav identiska SHA-256 för
positioner, normaler, UV, index och meshmetadata i kortärmat, långärmat,
jeans och shorts på båda dockorna (8 fall). Tröjmodulen, dockornas
källgeometri, kameran, rotationen och lagringen av sparade plagg är inte
ändrade.

Den befintliga lokala förhandsvisningen är uppdaterad. Nio kategorival med
sex vinklar finns kvar. **Visa korrigerade kategorier** samlar de fem
rättade kategorierna på båda dockorna; skovalet visar också en närbild.
Faktiska före-/efterbilder och detaljvyer finns lokalt i `auto-fit-review`.
Inga konsolfel observerades i slutvyn. Ingen merge till main är gjord.

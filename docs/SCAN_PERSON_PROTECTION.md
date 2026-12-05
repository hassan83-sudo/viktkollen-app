# Människoblockering i Matskanning, AI Natur och Digital garderob

Mergad till main (#219). Handdetekteringen rättades på grenen
`fix/scan-hand-detection` (se "Händer och kläder" nedan).

## Två skyddslager

1. **Lokal kontroll före uppladdning** (`src/services/imageSafety/`).
   Kontrollen körs på enheten innan något samtycke begärs och innan någon bild
   skickas eller sparas, i Matskanning (`nutritionPhotoAnalysisProvider.js`),
   AI Natur (`AiNaturePanel.jsx`) och Digital garderob (`wardrobePhoto.js`).
   Garderoben har ingen serveruppladdning; där stoppas bilden före lokal
   bearbetning och lagring. Kontrollen använder befintliga `@mediapipe/tasks-vision`
   0.10.35 (samma låsta version som Kroppsscanningen, utan telemetri) och tre
   Apache-2.0-modeller från Google MediaPipe, som serveras från appens egen origin:
   - EfficientDet-Lite0 int8 (COCO): endast klassen `person`, tröskel 0,50.
   - BlazeFace short range float16: bara ansiktsrutor, tröskel 0,65. Kontrollen
     görs på hela bilden och på fyra överlappande delar, så att små ansikten hittas.
   - Selfie Multiclass 256×256 (hår, ansiktshud, kroppshud, kläder). Den laddas
     bara när en stor personruta saknar ansikte, och avgör om rutan bara är en
     hand eller ett plagg (se "Händer och kläder").

   SHA-256 för alla tre modellerna är låsta i koden och kontrolleras av testerna.
   Bara ett ja/nej-svar sparas: inga ansiktspunkter, utsnitt, masker eller
   identifiering. WASM-filerna delas med Kroppsscanningen, som inte är ändrad.
   Biblioteket och de två detektorerna (4,8 MB) laddas först när en bild skannas.
   Segmenteraren (16 MB) hämtas bara i fall med en stor personruta utan ansikte.
   Huvudpaketet växer med cirka 1 kB.

   **Kontrollen blockerar i två fall:**
   - Om en människa syns visas "Bilden innehåller en människa. Välj en bild utan
     människor."
   - Om kontrollen inte kan genomföras stoppas uppladdningen och ett eget
     meddelande visas. Det gäller till exempel om WebAssembly saknas, om modellen
     eller WASM-filen inte går att ladda inom 20 sekunder, om bilden inte går att
     avkoda, eller om analysen kraschar.

2. **Serverkontroll** (`api/_shared/personInImageCheck.js`). Det befintliga
   analysanropet svarar också `containsPerson`. Det görs alltså inget extra
   AI-anrop. Vid `true` returnerar servern HTTP 422 `PERSON_DETECTED` med samma
   text, både som JSON och i strömmat svar. Analysresultatet skickas inte.

## Ingen kvotförbrukning

En servervägran rapporteras till den befintliga mätningslivscykeln som
`DISPATCHED_CONFIRMED_FAILURE_NOT_BILLABLE`. Det tillståndet fanns redan men
användes inte. Livscykeln gör då `rollback` av reservationen i stället för
`commit`. Testerna visar att `food.scan` och `ai.nature.identification`
fortfarande står på 0 efter en vägrad bild och på 1 efter en godkänd bild.

En lokal blockering når aldrig servern och förbrukar därför ingen kvot. I
Digital garderob sparas inte heller någon bild när kontrollen blockerar.
Tokenkostnaden för en servervägran loggas som vanligt i AI-gatewayen för
kostnadsskyddet. Varken betalningssystemet, kvotgränserna eller Kroppsscanningen
har ändrats.

## Policy

Ett ansikte, ett huvud, en kropp eller en stor del av en kropp räknas som en
människa. Det gäller även personer i bakgrunden och personer på en skärm, en
affisch eller ett foto.

Händer, fingrar eller en öppen handflata som bara håller eller bär maten,
frukten, svampen, naturföremålet eller plagget räknas inte som en människa,
varken lokalt eller i serverkontrollen.

## Händer och kläder

Detektorernas trösklar är oförändrade (person 0,50, ansikte 0,65). Ändringen
gäller bara personrutor som når tröskeln utan att något ansikte gör det:

- En personruta som täcker minst 30 % av bilden segmenteras. Den räknas som
  en hand som håller motivet om den har:
  - under 1 % ansiktshud,
  - under 5 % hår,
  - under 25 % kläder,
  - under 40 % kroppshud.
- **Endast Digital garderob:** en sådan ruta räknas som ett plagg utan bärare om
  den har under 1 % ansiktshud, under 5 % hår och under 3 % kroppshud,
  oavsett mängden tyg. Ett burit plagg visar bärarens händer, armar eller hals.
  Matskanning och AI Natur har inte det undantaget.
- Mindre rutor, alla ansikten, rutor som inte kunde segmenteras och varje ruta
  som inte uppfyller villkoren blockerar som förut. En människa i bakgrunden
  bredvid en hand blockerar alltså fortfarande.

Handlandmärkesmodellen prövades först men hittar inte en handflata som håller
något, och levereras därför inte.

## Verifiering

### Första kalibreringen (rättad redovisning)

Tabellen i den tidigare versionen av dokumentet stämde inte. Kalibreringen
omfattade 26 riktiga foton från Wikimedia Commons, som granskades visuellt:

| Grupp | Resultat |
|---|---|
| Med människa (12): porträtt, profil, selfie, grupp, rygg, svartvitt foto, vandrare långt bort, barn, kvinna som äter, barn bakom ett äpple, flicka med hund, man | 12 av 12 blockerade |
| Utan människa (11): mat (4), fågel, katt, schimpans, svamp, träd, äng, skylt | 11 av 11 släppta |
| Hand som håller hamburgare | släppt (person 0,36) |
| Blåbär i öppen handflata | blockerad (person 0,79), falsklarm |
| Marmorstaty | blockerad (person 0,93) |

### Handrättningen

Samma 26 foton plus nya riktiga foton (Wikimedia Commons och CC0-datasetet
"Clothing dataset") kördes i Chromium med de riktiga modellerna, varje bild
granskad visuellt. Totalt ingick 92 bilder, varav 40 plant fotograferade plagg.
En sökträff som visade sig vara explicit raderades utan att användas.

Handbilderna är riktiga foton, i flera fall beskurna så att bara handen och
föremålet syns, som när någon håller något nära kameran.

| Grupp | main | Efter rättningen |
|---|---|---|
| Människor (23): de 12 från första kalibreringen och 11 nya, bland annat bålar bakom handen (ekollon, druvor, banan), person med katt, matlagning, marknad, fiskare, man i t-shirt, flicka med korg, folkmassa och plaggvisning | 23 blockerade | 23 blockerade (även med garderobsregeln) |
| Händer och handflator med bär, jordgubbar, druvor, hamburgare, banan, äpple, ekollon och snäcka (11) | 9 blockerade | 4 blockerade |
| Plagg som hålls på galge (2) | 2 blockerade | 0 blockerade i garderoben |
| Plant fotograferade plagg (40) | 11 blockerade | 3 blockerade i garderoben (11 i skanning, som tidigare) |
| Utan människa (16), inklusive staty, palm och katalogsida | 1 blockerad (statyn) | 0 blockerade |

- **Prestanda:** laddning 0,3–0,9 s och 110–350 ms per bild med SIMD. Utan SIMD,
  och med avkodning via `<img>` (den reservväg äldre enheter använder), blev
  utslagen desamma på cirka 0,5–0,6 s per bild.
- **Nätverk:** inga externa anrop gjordes; allt hämtades från egen origin.
- **Tester:** `handPersonDecision.test.js` innehåller nio tester med de uppmätta
  värdena. Alla människofall blockerar fortfarande, och händer och plagg släpps.
  Segmenteraren laddas bara vid behov, och om den inte kan laddas blockerar
  kontrollen. Trösklarna och modellens SHA-256 är oförändrade.
- **Övriga körda tester:** testerna för lokal kontroll, uppladdningsspärr,
  garderobsspärr och serverkontroll (kvot 0 vid vägran) passerade, 33 av 33.
- **Lint och bygge:** ESLint för de ändrade filerna och produktionsbygget passerade.

## Begränsningar

- **Statistisk detektering:** både lokal kontroll och serverkontroll kan missa
  personer som är mycket små, kraftigt skymda, i stark motljus eller mörker, i
  ovanliga vinklar, eller som är tecknade eller stiliserade. En delvis dold
  person och en vandrare långt bort fick 0,59 mot tröskeln 0,50.
- **Händer som fortfarande blockeras:** fyra av elva handbilder blockeras ännu:
  - extrem närbild där huden fyller bilden (äpple i hand, 73 % hud),
  - handflata med ekollon, där 1,3 % lästes som ansiktshud,
  - jordgubbar framför personens egen tröja (43 % kläder, en bål syns),
  - snäcka i hand med fötterna i bild.

  Gränserna kan inte lättas mer utan att släppa riktiga personer: en kvinna som
  äter (2,6 % ansikte) och ett barn bakom en banan (1,3 % ansikte) skulle då
  passera.
- **Plagg:** i Matskanning och AI Natur kan plagg ge en personruta och blockeras
  (11 av 40 plagg). I Digital garderob blockeras 3 av 40, där bakgrunden
  (hudfärgad soffa eller trägolv) lästes som hud.
- **Garderobsregeln:** en helt täckt person (huva, handskar, ingen synlig hud)
  som fyller bilden bakifrån och saknar ansikte kan släppas i Digital garderob.
  Ingen sådan bild fanns i testerna, och undantaget gäller inte Matskanning och
  AI Natur.
- **Människolika motiv:** skyltdockor, dockor och människolika teckningar eller
  affischer kan blockeras. Statyn i testerna släpps numera.
- **Djuransikten:** schimpansen (0,56) och katten (0,50) låg under
  ansiktströskeln 0,65 men inte långt ifrån. Apor kan ge falsklarm.
- **Ansiktsmodellen är för kort avstånd:** små ansikten fångas främst av
  persondetektorn och den överlappande indelningen.
- **Serverkontrollen:** den bygger på AI-modellens bedömning och är därför inte
  garanterad. Den körs efter uppladdningen. Om den lokala kontrollen missar en
  person har bilden därför redan nått servern och AI-leverantören innan den vägras.
- **Riktiga enheter är inte testade:** iPhone (Safari och hemskärms-PWA) och
  Android (Chrome) är inte verifierade på riktiga enheter, bara i Chromium på
  dator. Kroppsscanningen, som använder samma bibliotek, har samma kvarstående
  enhetsverifiering. Första användningen laddar cirka 16 MB (WASM och modeller),
  och segmenteraren ytterligare 16 MB första gången den behövs. Allt cachas sedan. På långsamt mobilnät kan 20-sekundersgränsen slå till, och
  då blockeras uppladdningen.
- **Bildorientering:** EXIF-rotation hanteras av webbläsarens avkodning.

# Människoblockering i Matskanning, AI Natur och Digital garderob

Gren: `feature/scan-person-protection`, uppdaterad mot `243b87d` (main).
Inte mergad till main. Väntar på godkännande.

## Två skyddslager

1. **Lokal kontroll före uppladdning** (`src/services/imageSafety/`).
   Kontrollen körs på enheten innan något samtycke begärs och innan någon bild
   skickas eller sparas, i Matskanning (`nutritionPhotoAnalysisProvider.js`),
   AI Natur (`AiNaturePanel.jsx`) och Digital garderob (`wardrobePhoto.js`).
   Garderoben har ingen serveruppladdning; där stoppas bilden före lokal
   bearbetning och lagring. Kontrollen använder befintliga `@mediapipe/tasks-vision`
   0.10.35 (samma låsta version som Kroppsscanningen, utan telemetri) och två
   Apache-2.0-modeller från Google MediaPipe, som serveras från appens egen origin:
   - EfficientDet-Lite0 int8 (COCO): endast klassen `person`, tröskel 0,50.
   - BlazeFace short range float16: bara ansiktsrutor, tröskel 0,65. Kontrollen
     görs på hela bilden och på fyra överlappande delar, så att små ansikten hittas.

   SHA-256 för båda modellerna är låsta i koden och kontrolleras av testerna.
   Bara ett ja/nej-svar sparas: inga ansiktspunkter, utsnitt eller
   identifiering. WASM-filerna delas med Kroppsscanningen, som inte är ändrad.
   Biblioteket och modellerna (4,8 MB) laddas först när en bild skannas.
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

Händer och fingrar som bara håller i maten, svampen eller djuret räknas inte i
serverkontrollen. Den lokala kontrollen kan dock blockera närbilder där handen
täcker en stor del av bilden (se Begränsningar).

## Verifiering

Testerna kördes i Chromium (dator) med de riktiga modellerna mot 26 riktiga foton
från Wikimedia Commons, som granskades visuellt. Två av sökträffarna visade sig
inte innehålla någon människa och räknas som bilder utan människor.

| Grupp | Resultat |
|---|---|
| Med människa (13): porträtt, profil, selfie, grupp, rygg, svartvitt foto, vandrare långt bort, barn, kvinna som äter, barn i bakgrunden, flicka med hund | 13 blockerade |
| Utan människa (13): mat (5), fågel, katt, schimpans, svamp, träd, äng, skylt | 13 släppta |
| Hand som håller hamburgare | släppt (person 0,36) |
| Blåbär i öppen handflata | blockerad (person 0,79), falsklarm |
| Marmorstaty | blockerad |

- **Prestanda:** laddning 0,3–0,9 s och 110–350 ms per bild med SIMD. Utan SIMD,
  och med avkodning via `<img>` (den reservväg äldre enheter använder), blev
  utslagen desamma på cirka 0,5–0,6 s per bild.
- **Nätverk:** inga externa anrop gjordes; allt hämtades från egen origin.
- **Tester:** 19 nya tester passerade, fördelade på `personCheck.test.js` för
  båda routes, `localPersonDetection.test.js` och `uploadPersonGuard.test.js`.
- **Befintliga tester:** de berörda testfilerna gav 85 godkända och 17
  misslyckade av 102, exakt samma som på main. De 17 felen fanns redan och
  gäller promptlängd, portionskontroll, leverantörstester som stannar vid
  samtyckesspärren och svarsmockar utan `headers`.
- **Lint och bygge:** ESLint för de ändrade filerna och produktionsbygget passerade.

## Begränsningar

- **Statistisk detektering:** både lokal kontroll och serverkontroll kan missa
  personer som är mycket små, kraftigt skymda, i stark motljus eller mörker, i
  ovanliga vinklar, eller som är tecknade eller stiliserade. En delvis dold
  person och en vandrare långt bort fick 0,59 mot tröskeln 0,50.
- **Händer:** en öppen handflata som fyller bilden kan klassas som person och
  blockeras lokalt. En hand som håller maten i kanten av bilden släpps oftast
  igenom. Pose-verifiering prövades men missade riktiga personer bakifrån, i
  profil och i grupp, och används därför inte.
- **Människolika motiv:** statyer, skyltdockor, dockor och människolika
  teckningar eller affischer blockeras ofta.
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
  som sedan cachas. På långsamt mobilnät kan 20-sekundersgränsen slå till, och
  då blockeras uppladdningen.
- **Bildorientering:** EXIF-rotation hanteras av webbläsarens avkodning.

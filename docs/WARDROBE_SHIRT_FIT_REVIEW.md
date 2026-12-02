# Tröjpassform – väntar på visuell granskning

Gren: `feature/wardrobe-shirt-fit`, bas `20fbbe8` (main med godkända byxor).
Ingen merge till main är gjord eller godkänd för denna ändring.

## Orsak

Tröjan var en uppskalad kopia av dockans bål som slutade 5 enheter under
midjan, så att ett band av dockan syntes ovanför byxorna. Axeln bildades av en
vågrät ärmkupa bredvid ett platt bålskal, vilket gav fyrkantiga axlar. Ärmarna
följde armen med bara ca 0,3 enheters frigång. Fotot lades på en rektangel som
för lådformade plagg bara omfattade de mittersta 44 % av bredden. Ärmarna fick
en fyrkantig urklippsruta i stället för ärmens kontur.

## Ändring – separat plagggeometri, som för byxorna

Ny modul `wardrobeShirtFit.js` för kortärmade och långärmade tröjtyper
(`T-shirt`, `Pikétröja`, `Blus`, `Tröja` med flera). Linne, BH, klänning,
jacka och väst använder sina tidigare konstruktioner.

- **Axlar:** ett sammanhängande kroppsskal. Axelkupan är en cirkelbåge runt
  armens överdel, med en mjuk axelsluttning in mot kragen. Ärmen är isydd och
  börjar inne i skalet, så armhålssömmen syns som en naturlig kurva.
- **Ärmar:** vidd efter passform (slim 0,75, regular 1,25, loose 1,9 enheter)
  och efter fotots ärmöppning. Ärmen sitter tätt under armen och har luft
  ovanpå. Långa ärmar behåller vidden till armbågen, smalnar mot manschetten,
  samlas lätt ovanför den och slutar strax över handen.
- **Längd och bredd:** tröjans längd i förhållande till bröstbredden, bredden
  i nio nivåer från armhåla till fåll samt armhålans höjd mäts i fotots
  kontur. En kort, lådformad tröja slutar vid höften. En lång, smal tröja når
  ner mot grenen, men aldrig förbi byxornas gren.
- **Tygfall:** under bröstet faller fram- och bakstycket mjukt in mot kroppen.
  Lätta vertikala veck ökar mot fållen och mer för loose. Vid armbågen finns
  ett veck. Under armarna pressas tyget in i stället för att gå genom armen.
- **Hals, bröst, midja, handleder:** rundhalsringning som ligger på bröstet och
  aldrig viker sig. Ringningen ligger alltid utanför dockans hals och axlar.
  Midjan har ease utanför kroppen och utanför byxlinningen. Manschetten har
  frigång mot handleden.
- **Automatisk passform:** `slim`, `regular` och `loose` klassas från bredd mot
  längd, midjans avsmalning och fållens vidd. Kort eller lång ärm avläses från
  ärmlängden i fotot när armhålan är tydlig. Annars gäller plaggtypen.
- **Foto, färger, mönster, sömmar och krage:** framstycket följer fotots egen
  kontur rad för rad med båglängd. Ärmarna följer ärmens axel och vidd i
  fotot. Axelkupan tar ärmens tyg, så tryck på bröstet inte dras ut över
  axlarna. Källpixlarna ändras inte. Baksidan återanvänder som tidigare
  frontfotot spegelvänt.
- **Lager:** under en jacka eller väst hålls tröjan innanför ytterplagget, och
  ärmarna ligger närmare armen.

Byxornas, skornas, dockornas och jackans geometri, kameran, rotationen och
sparade kläder är oförändrade. Inga bibliotek, AI-tjänster eller nätverksanrop
har lagts till. Detta är en geometrisk förhandsvisning, inte en fysisk
tygsimulering.

## Verifiering

Bara de sju nya testerna i `wardrobeShirtFit.test.js` kördes, och alla sju
passerade:

1. Axelkonturen från krage till arm har ingen skarp vinkel (< 24° per steg)
   och täcker armens överdel, för båda dockorna och alla passformer.
2. Ärmvidden ökar från slim till regular till loose. Ärmen börjar inne i
   skalet och ligger utanför armen nedanför axelkupan.
3. Längd och fållbredd följer fotots kontur. En lång tröja blir längre än en
   lådformad, och en utsvängd fåll blir vidare.
4. Slim, regular och loose klassas automatiskt, liksom kort eller lång ärm.
   Den avlästa ärmen styr om dockans armar visas.
5. Kragen har rätt frigång mot halsen och viker sig inte. Skalet ligger utanför
   dockan och byxlinningen, och manschetten slutar vid handleden.
6. Alla texturkoordinater på kropp och ärmar landar på fotots tyg (> 97 %),
   och ränder förblir vågräta. Fotots pixlar ändras inte.
7. Byxor, dockor, skor och jacka är identiska med och utan tröja, och tröjan
   håller sig innanför en jacka.

Riktad ESLint för de ändrade filerna och produktionsbygget passerade. De
befintliga ESLint-felen i `SmartCameraObjectBank.jsx` och varningen i
`SmartCameraLiveView.jsx` finns redan på main. Varningen om stora byggchunkar
kvarstår. Inga beroenden har ändrats.

### Tidigare godkända tester som påverkas (inte omkörda)

Två påståenden i `wardrobe3dFit.test.js` beskriver den gamla geometrin. Deras
värden kontrollerades med en separat beräkning; själva testerna kördes inte om:

- *fits a sweater outside the torso*: kräver tröjbredd vid axellinjen
  < 1,12 × dockans axel (17,92). Den rundade axelkupan som täcker armen ger
  19,90. Detta följer direkt av beställningen om naturliga axlar.
- *splits a sweater into chest, back and sleeves*: 144 av 2 750
  ärmkoordinater (5 %) ligger strax utanför den gamla ärmrektangeln, eftersom
  ärmen nu följer ärmens kontur i stället för rektangeln.

### Övertagande efter `f97e84d`

Axelgeometrin är bevarad. Det gamla måttet mot enbart bålens axel har
ersatts med ett mått mot överarmens faktiska ytterkontur: skalet måste
täcka armen och får ha högst två enheters extra axelvidd. Samma duplicerade
axelpåstående i byxtestets avslutande tröjkontroll använder den fysiska
gränsen; inga byxpåståenden har ändrats och byxtestet har inte körts om.

Ärmmappningen hade ett verkligt fel: den raka axeln mot fotots yttersta hörn
kunde lämna tyget, och en påtvingad minimividd lade då UV-koordinater på
bakgrunden eller framstycket. Mätningen söker nu det sammanhängande
tygintervallet tvärs ärmaxeln, använder dess mitt och håller sig innanför
dess kanter. Saknade ändprover hämtas från närmaste giltiga tygintervall.
Geometrins axlar, tygfall och ärmkonstruktion är bevarade.

De gamla rektangelgränserna för ärmtexturen finns kvar. Dessutom kontrolleras
varje ärmkoordinat på båda dockorna mot verklig ogenomskinlig ärmvävnad på
rätt sida av fotot. Minsta UV-utbredning förhindrar att en enda upprepad
säker pixel klarar testet. En separat diagnos av den gamla fixturen visade
66 bakgrundsträffar och 82 träffar på fel panel före rättningen, noll efter.

Endast de två berörda testerna kördes: **2 godkända, 9 överhoppade** i
`wardrobe3dFit.test.js`, filtrerade med
`-t "fits a sweater outside the torso|splits a sweater into chest"`.
Claudes sju redan godkända tester och övriga tidigare tester kördes inte om.

Den faktiska visuella granskningen omfattar tolv WebGL-vyer: kortärmad
T-shirt med tryck och långärmad blå tröja med tryck, båda dockorna framifrån,
från sidan och bakifrån. Samma fria originalfoton som ovan används.
Granskningsbilderna är lokala och ingår inte i produktionskoden.

Riktad ESLint för den rättade modulen och testfilen samt `npm run build`
passerade efter övertagandet. Bygget ger fortsatt den befintliga varningen
om stora chunkar. Förhandsvisningen rapporterade inga konsolfel.
Endast feature-grenen pushas; main och Production inväntar visuell acceptans.

## Faktiska renderade vyer

Den lokala förhandsvisningen (`shirt-fit-preview.html`/`.js`) använder samma
`mountWardrobe3D`, mätning, geometri och shader som garderoben. Den visar båda
dockorna framifrån, från sidan och bakifrån. Filerna är inte
produktionsfunktioner och ingår inte i appbygget.

Riktiga tröjfoton, alla från Alexey Grigorevs *Clothing dataset*
(github.com/alexeygrigorev/clothing-dataset), licens CC0 1.0:

| Foto | Bild-id | Avläst |
|---|---|---|
| Röd T-shirt | `e396a61a-8045-4565-a6f1-a89cd5aab7f3` | kort ärm, loose |
| T-shirt med tryck | `fbb96cbf-6fd6-43e1-bd41-20606dfc1339` | kort ärm, regular |
| Blå långärmad med tryck | `d9e84490-185d-48f9-ac16-4ef3360616d5` | lång ärm, slim |
| Randig långärmad | `36b4e957-021d-4a48-aaea-25dff54e162c` | regular, ärm enligt typ |

Bakgrunden är frilagd lokalt för förhandsvisningen. Inga tygpixlar har
genererats, och appens bildhantering är oförändrad. Före-vyerna är renderade
med exakt main (`20fbbe8`), samma foton och samma kamera.

## Kända begränsningar

- Med ett enda frontfoto är baksidan frontfotot spegelvänt, som tidigare.
- Om ärmarna är vikta över bålen i fotot (den randiga tröjan) syns ärmarna
  också på bålens tyg. Ärmarnas mönster sträcks ut efter den synliga delen.
  Ett foto med utbredda ärmar ger bäst resultat.
- Text i tryck på baksidan blir spegelvänd, eftersom baksidan återanvänder
  frontfotot.

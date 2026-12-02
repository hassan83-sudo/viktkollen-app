# AI Natur – referensfoton från Wikimedia Commons

Gren: `claude/serene-thompson-9g0tbi`, bas `ab902cb` (main).
Inte mergad till main. Väntar på godkännande.

## Utgångsläge

På main fanns redan en referensbild, men bara för kategorin träd och bara från
iNaturalist (`TreeReferencePhoto`). Övriga kategorier visade ingen bild.

## Ändring

`natureReferencePhoto.js` hämtar ett riktigt fotografi från Wikimedia Commons
för varje artkategori: träd, blomma, växt, bär, frukt, grönsak, svamp, fågel,
insekt, djur, fisk och övrigt. `AiNaturePanel.jsx` visar det bredvid
analysresultatet, med fotograf, licens med länk och länk till filen på Commons.

- **Matchning:** exakt vetenskapligt namn (Wikidata P225), efter att
  auktorsnamn som "L." och "spp." tagits bort. Uppslaget görs inom det rike
  som passar kategorin: växter, svampar eller djur. Därför ger homonymen
  *Prunella* järnsparv för fågel och brunört för blomma. I kategorin
  "övrigt" används bara ett namn som är entydigt.
- **Bildval:** först artens huvudbild (P18) och därefter filer direkt i artens
  egen Commons-kategori (P373). Båda är bilder av samma taxon.
- **Bara riktiga, krediterbara foton:** JPEG eller WebP. Inga SVG, PNG,
  illustrationer, planscher, herbarier, kartor eller målningar. Licensen måste
  vara CC0, CC BY, CC BY-SA eller public domain, utan begränsningar. Kräver
  licensen kreditering måste fotografen vara känd. Bilden laddas från
  `upload.wikimedia.org`.
- **Ingen felaktig ersättningsbild:** inget foto visas om arten saknas, är
  tvetydig eller bara har teckningar, för sten och mineral (som saknar taxon),
  eller vid nätverks- och hastighetsfel efter ett tyst omförsök.
- **Träd:** iNaturalist-vägen från main används fortfarande, men bara när
  Commons saknar ett godkänt foto.

Skanningskvoter, betalning, samtycke och analysfunktionen är oförändrade.
Inga beroenden har lagts till. Bara det vetenskapliga namnet skickas till
Wikimedia, aldrig användarens bild.

## Verifiering

- Sex nya tester i `natureReferencePhoto.test.js` passerade. De täcker
  namnnormalisering, rike per kategori, kreditering, att teckningar och
  okrediterade filer hoppas över, att licenser filtreras, homonymer, sten,
  okänd art samt 429/503 med ett omförsök.
- Livetest mot Wikidata och Commons, en art per kategori. Alla bilder
  kontrollerades visuellt och visade rätt art: ek, tusensköna, blåbär, äpple,
  broccoli, flugsvamp, nyckelpiga, rödräv, lax, järnsparv och brunört. Ek som
  fågel och en påhittad art gav ingen bild.
- ESLint för `src/features/ai-nature` och produktionsbygget passerade.
- Tre befintliga fel i `aiNatureAnalysisService.test.js` (mockat svar utan
  `headers.get`) finns redan på main och berör inte denna ändring.

Från utvecklingsmiljöns delade IP svarar Commons ibland 429. Det gäller inte en
enskild användare i appen. Om det ändå händer visas ingen bild.

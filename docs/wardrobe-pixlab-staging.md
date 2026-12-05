# Digital garderob – PixLab på Staging

Separat gren: `codex/wardrobe-pixlab-staging`. Ingen merge till main.
Vercel-projekt: `viktkollen-app`, endast Preview för denna gren.

Grenens Preview-miljö behöver:

- `VITE_WARDROBE_PIXLAB_ENABLED=true` (publik funktionsflagga).
- `WARDROBE_PIXLAB_ENABLED=true` (serverflagga).
- `PIXLAB_API_KEY` (serverhemlighet, aldrig VITE-prefix).
- Befintlig Preview-konfiguration för Supabase-inloggning (URL och anon-nyckel).

Flöde: lokal människokontroll → metadatafri PNG → autentiserad serverroute →
ett multipart POST till `https://api.pixlab.io/bgremove` → inline PNG → lokal
förminskning med bevarad alfa → förhandsvisning → uttryckligt Spara → befintlig
garderob och 3D-renderare. Sparade plagg bearbetas inte automatiskt.

Ingen automatisk retry, länkföljning eller kreditpåfyllning. Providerfel och
nycklar returneras eller loggas inte. Bilder lagras inte av vår server.
PixLabs egen hantering omfattas av deras villkor. Bilden skickas bara efter
att användaren valt den i det beskrivna fotoflödet.

Serverrouten är avstängd i Production även om en flagga skulle bli fel.
Den använder befintlig inloggningsverifierare, men inga betalnings-, abonnemangs-
eller skanningskvotfunktioner. En separat processlokal burstgräns begränsar
anrop till 10 per användare/timme och samtidiga identiska anrop samordnas inom
processen. Detta är inte en global kvot eller distribuerad kostnadsgräns.
Routen går via befintlig `api/ai`-dispatch och en Vercel-rewrite. Antalet
serverfunktioner ökar inte (Hobby-planens gräns behålls).

De tre godkända riktiga PixLab-testerna körs inte om. Nya integrationstester
använder mockad provider. En kontroll av avstängd/oautentiserad Staging-route
förbrukar inga PixLab-anrop. Full liveverifiering kräver servernyckeln och en
separat godkänd bild; den ska inte beskrivas som genomförd utifrån mocktester.

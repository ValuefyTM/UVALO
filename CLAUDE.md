# UVALO — app.uvalo.ro

Repo: `ValuefyTM/uvalo` (fost `ValuefyTM/tools`).

Platformă SaaS pentru evaluatori imobiliari (fostă „VALUEFY Tools”). Modulul principal este **Localizatorul cadastral**
(hartă cu parcele/clădiri din exporturile ANCPI, căutare după nr. cadastral/topo/adresă, export PDF/Word/PNG, GPS).
Operatorul platformei (din 13 oct 2026): **IDEONA ANALYTICS S.R.L.**, CUI 46573375, J2022003536355, Str. Circumvalațiunii nr. 33,
Timișoara (`COMPANY` în `src/components/LegalPage.tsx`). UVALO e un produs separat de site-ul și CRM-ul VALUEFY.

## Reguli de lucru

- **Răspunde în română.** Utilizatorul apreciază o propunere scurtă (design/abordare) înainte de funcții mari,
  dar adesea cere să treci direct la implementare.
- **Credențialele nu se scriu niciodată în chat sau în cod** — stau în Cloudflare (secrets/vars ale workerului)
  și în GitHub (Actions secrets). Dacă lipsește ceva, spune ce secret trebuie pus și unde.
- **Datele de plan nu se șterg la actualizare**: la un export nou se adaugă/modifică doar ce e nou; parcelele
  care lipsesc din exportul nou rămân (marcate intern `"o":1`), dar **fără marcaj vizibil** pe hartă.
- **Copiile bazei de producție se anonimizează implicit** (nume, emailuri, telefoane).
- Mesajele de commit în română, scurte, la obiect. Push pe `main` = deploy în producție (vezi mai jos).
- După schimbarea de branch: `rm -rf .next/types` dacă `tsc` dă erori ciudate.
- **Fără VALUEFY în platformă** (texte, antete de export, logo, emailuri): contactul afișat este `office@uvalo.ro`;
  antetul exporturilor (amplasament, comparabile) = numele evaluatorului + legitimația, nu numele firmei.
  Excepții: identificatorii tehnici
  (`vf_tools`, `valuefy-tools-db`, `valuefy-anexa-*`, redirecționarea `tools.valuefy.ro`, scurtătura veche ștearsă de instalator).

## Stack

- Next.js 16 (App Router) pe **Cloudflare Workers** prin **OpenNext** (`@opennextjs/cloudflare`).
- Bază de date **D1** `valuefy-tools-db` (binding `DB`) — separată de CRM (`valuefy-db`). Migrații în `migrations/`.
- `worker.ts` = intrarea workerului (wrangler `"main"`), un strat peste aplicația OpenNext:
  - `OLD_HOSTS` (implicit `tools.valuefy.ro`) → **301** către `APP_URL`, păstrând calea și query-ul; `/api/` NU se
    redirecționează (CRM-ul VALUEFY îl folosește încă);
  - `SITE_HOSTS` (implicit `uvalo.ro,www.uvalo.ro`) = **site-ul de prezentare**: `/` servește pagina `/site` a aplicației,
    fișierele ei trec (`SITE_FILES`: `/_next/`, `/site/`, `/word/prezentare/`, logo, iconițe), orice altă cale → **302** la aceeași cale în aplicație;
  - șterge `x-forwarded-*` (linkurile din emailuri se construiesc doar din `APP_URL`/Host — `src/lib/site.ts`).
- Fără framework CSS: totul în `src/app/globals.css`. Paginile din `AppShell` folosesc toată lățimea (`.content` max. 1800 px; Colaborări fără limită proprie). Brand: fundal închis `#141414`, auriu `#E0AD4F`.
  **Fontul platformei = Plus Jakarta Sans** (variabil, servit din `public/fonts/` — latin + latin-ext pentru ș/ț, licență OFL; `--font` în
  `globals.css`, `@font-face` și în `localizare-data/*.html`, `public/word/src/taskpane.css`, panoul din `word.ts`, paginile din `route.ts`;
  `/fonts/` trece și pe `INSP_HOSTS` / `SITE_HOSTS`). Excepții păstrate pe Verdana: exporturile PDF / PNG / Word (canvas, docx) și emailurile.
  Site-ul de prezentare (`.ld*`) rămâne pe Manrope + Sora. În atributele `style="…"` fontul se scrie cu ghilimele simple.
  Logo-uri în `public/uvalo-*.svg` (lockup alb, simbol, vertical ink, logo text); favicon `src/app/icon.svg`;
  iconițe PWA `public/loc-icon-*.png`.

## Structură

- Meniul (`AppShell`), cu iconițe (`NavIcon`, conturul auriu la pagina curentă): **Acasă**, **Inspecții** (pe locul 2, pentru toți cei cu modulul,
  cu contorul auriu = inspecțiile mele de azi neterminate), **Colaborări** (pentru cine are acces în modul curent), **Instrumente**
  (`/instrumente`, toate instrumentele pe o pagină, grupate „Pe platformă” și „În Word și în browser”; paginile instrumentelor aprind „Instrumente”),
  apoi **În curând**: Analize de piață.
  Pe telefon: Acasă, Colaborări, Instrumente, Contul meu.
- `src/app/` — pagini: `login`, `solicita-cont`, `invitatie`, `cont`, `firma` (panoul firmei), `admin/*`
  (firme, utilizatori, solicitări, recomandări, activitate, tablou ANEVAR, planuri), `mentenanta`, `localizare`.
- `src/app/api/` — `auth`, `account`, `org`, `admin/*`, `localizare/*` (data, geocode, centroid, manifest, sw, track-js…),
  `request`, `invite`, `referral`, `track`, `avatar`.
- `src/lib/` — `auth.ts` (coduri pe email, sesiuni cookie `vf_tools` host-only; **limite de încercări** — migrația 0042 `auth_fails`, `failCount` /
  `addFail`: codul din email are 5 încercări pe cod, dar și **max. 10 coduri greșite pe zi pentru un cont** (peste toate codurile cerute) și 30 pe oră de la o
  adresă IP → 429 cu `TOO_MANY`; butonul „Intră în cont” din emailul cu codul rămâne valabil, ca nimeni să nu poată bloca proprietarul; un cod
  expirat / epuizat nu se numără; **după un cod corect** (și după codul / QR-ul de conectare al telefonului) răspunsul dă și `go` = un link de
  autentificare de 2 minute (`handoffLink`, rând `notify` în `auth_codes`) pe care pagina îl deschide imediat (`/login/link`, trece și pe `INSP_HOSTS`): cookie-ul
  se pune și printr-o încărcare de pagină, ca la butonul din email — unele telefoane / aplicații instalate nu păstrau cookie-ul cererii din fundal și cereau
  din nou emailul), `guard.ts` (acces pagini/API +
  mentenanță), `access.ts`/`orgs.ts` (firme, locuri, planuri), `plans.ts` (pipeline planuri), `maintenance.ts`,
  `email.ts` (Resend), `gmaps.ts`, `site.ts`, `track.ts`, `crypto.ts` (inclusiv `cleanPhone`).
- `localizare-data/` — Localizatorul: HTML static (`index.html`, cu lista `UATS` inline: key/name/county/v/n/nb/bb/
  hull/date) + date per UAT. Servit de `src/app/localizare/route.ts`, care injectează scripturile (export, tracking,
  PWA, notice) și redirecționează la mentenanță. `export.js` = export PDF/Word/PNG + căutare mai multe numere.
  `scripts/copy-localizare.mjs` îl copiază în build.
  Selectorul Județ are toate cele 42 de județe (`ALL_J`), Timiș preselectat: „Cu planuri cadastrale” / „Fără planuri”. Un județ fără planuri
  deschide fereastra `#np` (`noPlan`): coordonate Stereo 70 scrise (`parse70`, un punct pe rând; ordinea X/Y după județ, `orient70`/`JUDC`)
  sau CF / plan citit cu AI (`/api/amplasament/plan`, folosește `_place.swap`; doar cu modulul `amplasament`, `window.UVALO_DOC.ai` injectat
  de rută) → conturul pe aceeași hartă (`docL`) + cardul din `#out` (suprafață, GPS, „Analiză amplasament” prin `uvalo-doc`). Evenimente
  `no_plan_county`, `stereo_locate`.
  **Export CAD** (10 nov 2026): în fișa parcelei, lângă KML / GeoJSON, butonul **„DXF (CAD)”** (`dxf(p)` în `index.html`): fișier DXF AutoCAD R12
  (`AC1009`, text; se deschide în AutoCAD / BricsCAD / ZWCAD și se salvează ca DWG de acolo — DWG e format binar proprietar, nu se scrie în browser):
  conturul parcelei ca POLYLINE închisă pe stratul `PARCELA`, construcțiile pe `CONSTRUCTII` (cu eticheta C1 · mp), punctele numerotate pe `PUNCTE`
  (POINT + TEXT), „Nr. cad. …” și „S = … mp - UAT” pe `TEXT`, la centrul parcelei. Coordonate Stereo 70 în metri: în CAD X = est (Y Stereo), Y = nord
  (X Stereo); `p.s[k] = [Y(E), X(N)]`. Eveniment `localizare`/`export` cu `{fmt: 'dxf'}`.
  Pe telefon: harta 72svh, butonul ⤢ (`#full`) = hartă pe tot ecranul (`body.mapFull`), pornită automat de „Locația mea” și oprită la
  „×”; acolo, parcela atinsă dă butonul „Vezi fișa ↓” (`toOut`). Bara GPS e compactă: stare + ×, o linie de detalii, acțiuni pe un rând.
  **Straturi Timișoara** (în panoul Straturi, oprite implicit): „Cartiere Timișoara” (contur alb punctat + nume, ascunse sub zoom 13)
  și „Zone de impozitare Timișoara” (A–D colorate, HCL 620/25.11.2025, cu legendă). Datele în `localizare-data/straturi/timisoara.json`
  (în subdosar, ca `copy-localizare` să nu le ia drept UAT), servite de `/api/localizare/strat/<uat>`, încărcate la prima bifă sau la
  deschiderea Timișoarei; nu răspund la click (pane `strPane` sub parcele). Fișa parcelei din Timișoara arată „Cartier” și „Zonă de impozitare”
  (punctul central în poligon, `zoneInfo`). Refacere din GeoJSON-urile WGS84: `python3 tools/straturi/convert.py <dosar> localizare-data/straturi/timisoara.json`
  (`cartiere_timisoara_2024.geojson`, `zone_impozitare_timisoara_2026.geojson`, `cartiere_x_zone_procent.csv`).
  **Grila notarială 2026** (bifa „Grilă notarială 2026”, oprită implicit): zonele din Studiul de piață al CNP Timișoara (Romprice, nr. 4100/10.12.2025)
  — Timișoara 0–5, Dumbrăvița A–E, Giroc + Chișoda, Ghiroda, Moșnița Nouă + Veche + Urseni, Șag, Săcălaz, Dudeștii Noi, Jimbolia A–D (`GR_UATS`).
  Zonarea din studiu e **pe străzi** (anexele 21–31, cu tronsoane pe numere poștale / intersecții / pare-impare), deci stratul = străzile OSM colorate
  pe zone + suprafețele zonelor; **tooltip-ul `grHov`** urmează cursorul pe toată suprafața (`map.on('mousemove', grHover)`): zona, localitatea,
  prețurile principale (`grValues().short`) și strada + tronsonul când cursorul e la ≤ 15 m de o stradă zonată; suprafețele zonelor (grilă de 15 m, zona străzii zonate celei mai apropiate la ≤ 220 m, vectorizată și
  rotunjită). Fișa parcelei: „Zonă notarială 2026” + teren €/mp + strada după care s-a încadrat (centrul parcelei în poligon; > 120 m = „estimat”)
  + „Toate valorile minime” (apartamente, case, comercial, extravilan din `grila-valori.json`); blocul apare **doar cu stratul pornit**
  (`grilaRefresh()` la bifă). **„Calculează valoarea de grilă”** (`gcOpen`, fereastra `#gc`): tipul bunului (teren / casă / apartament / spațiu
  comercial / industrial / hotel-pensiune), câmpurile preluate din plan (suprafața parcelei, amprenta construcțiilor ca Sc parter), prețurile
  din `grPrices()` și regulile studiului în `gcCalc()`: teren > 5.000 mp (Timișoara, −30% zonele 1–3 / −65% zonele 4–5) sau > 3.000 mp
  (localități, −20% A–B / −80% C–E), drum −85%, spații verzi −70%, extravilan (8 €/mp Timișoara; €/ha pe localitate × categorie), casa pe
  niveluri și perioade (localități: mansardă/subsol 50%), anexe, apartament pe camere / Su (Scd : 1,25) / mansardă −10% / subsol −30% + garaj
  și boxă, spațiu comercial > 200 mp −20%, restaurant −20%, lemn/PVC −50%, industrial și hotel pe Scd; „Copiază rezumatul”. Date: `localizare-data/straturi/grila-<uat>.json`
  (`/api/localizare/strat/grila-<uat>`, încărcate la bifă sau la deschiderea UAT-ului; `applyGrila()` și din `loadUat`).
  Refacere: `tools/grila/` — `parse_streets.py` (textul anexelor din `pdftotext -layout` → `data/anexe-strazi.json`), `valori.py` (tabelele
  transcrise → `data/valori.json`), `overpass.py` (străzile OSM pe dale + adresele; oglinzile `overpass.private.coffee` / `kumi.systems`,
  `overpass-api.de` refuză IP-urile cloud), `build.py <anexe> <valori> <dosar osm> localizare-data <out>` (potrivire nume cu aliasuri `ALIAS`,
  spina străzii = cel mai lung drum prin rețea, tăierea tronsoanelor, raster → poligoane; cere `.open-next/assets/_localizare/c/` din build);
  `data/raport.json` = nepotrivirile (străzi lipsă din OSM, mai ales în Moșnița / Urseni) și tronsoanele estimate. La un studiu nou se refac
  `anexe-strazi.json` + `valori.json` și se rulează din nou.
- `tools/dxf/convert.py` — convertorul DXF ANCPI → date localizator (ezdxf, shapely, pyproj; Stereo70 → WGS84).
  Citește stratul `T_A1S1_<UAT>_<data>` și `*constructii*`; face **merge** cu datele existente.
  `--entry <key>` reface intrarea din `UATS` (versiune sha1[:10], dată, județ).

## Analiza amplasamentului (`/amplasament`)

- Pagina: `localizare-data/amplasament.html` (servită de `src/app/amplasament/route.ts`, modulul `amplasament`, în toate
  planurile prin migrația 0012). Intrări: `?uat=&nr=` (bara de pe pagina de start → „Analiză amplasament”, butonul din
  fișa parcelei din localizator), `?adr=` (adresă/coordonate), `?lat=&lng=`. Nr. negăsit → cere adresa; dacă adresa
  cade pe o parcelă din planuri, o identifică (WGS84 → Stereo 70 prin iterații Newton).
  Căutare după adresă (formularul din pagina goală `#addrF`, `?adr=`, „nr. negăsit”): dacă în jurul punctului (250 m) există parcele
  din planurile localizatorului → fereastra `#pickDlg` cu harta satelit și parcelele, evaluatorul alege parcela (cea de sub punct e preselectată)
  sau „Doar zona”; fără plan în zonă → starea `#noplan`: încărcarea planului de amplasament pentru reconstrucția parcelei sau „Continuă doar
  cu analiza zonei”. Evenimente `pick_open`, `pick_parcel`, `no_plan`.
- Calculele parcelei se fac în browser, din datele localizatorului (`/api/localizare/data/<uat>`): formă, regularitate,
  deschidere (laturi fără vecin înscris la ≤ 25 m de axul străzii OSM), adâncime, orientare, construcții, POT, vecini.
  Intravilanul NU se deduce (limita din plan e incompletă) — îl completează evaluatorul.
- `/api/amplasament/osm`: Overpass (OpenStreetMap), dotări 1,5 km, străzi, drumuri principale, factori negativi,
  localități; cache în worker o săptămână. Var opțională `OVERPASS_URL`.
- `/api/amplasament/text`: textul „Descrierea amplasamentului” cu Claude (`@anthropic-ai/sdk`, `claude-opus-5-5`,
  fallback server-side), variante scurt/detaliat/academic + promptul utilizatorului; cifrele din răspuns sunt verificate
  față de date (`unverified`). Secret worker: **`ANTHROPIC_API_KEY`**. Limitele se setează în Admin → Instrumente.
- Fără plan în localizator: `/api/amplasament/plan` — evaluatorul încarcă planul de amplasament și delimitare (PDF/poză,
  max. 15 MB; pozele se micșorează în browser), Claude îl citește cu structured output (nr. cadastral, CF, suprafețe,
  inventar de coordonate Stereo 70, construcții, vecini, adresă). Pagina reface parcela din coordonate (X=N, Y=E; le
  întoarce dacă ies din România), verifică suprafața față de cea scrisă pe plan și ia vecinii din planul ANCPI dacă UAT-ul
  există. Fără coordonate → formular manual (suprafață, deschidere, adâncime, formă, poziție, construcții). Limită 30/zi.
  Acceptă și **extrasul CF** (coordonatele din tabelul „Lungime segmente”) și planuri **fără inventar, dar cu caroiaj** (`sursa_coordonate =
  caroiaj` → `puncte_estimate`, aduse la suprafața de pe plan cu `fitArea`, marcate „estimate ±1–2 m”). Ordinea X/Y se decide în pagină
  (`orientPts`): varianta care cade în România, iar dacă amândouă, cea mai apropiată de UAT-ul din document (bb din localizator, apoi
  centrul județului din `JUD`, apoi geocodare; decide doar la diferență > 0,15°). Extrasele CF scriu „X / Y” cu **Y (est) întâi** →
  la CF, în caz de dubiu, se inversează implicit (Argeș pus greșit lângă Sibiu înainte de corecție).
  Nr. cadastral găsit și în localizator → `p.anc` (conturul ANCPI, suprafața, distanța maximă între contururi): pe harta zonei și în fig. 2
  conturul din document roșu, cel ANCPI albastru punctat, cu legendă; în caseta planului „coincid” sub 0,5 m.
  Merge și în județe fără plan în localizator. Fig. 2 (plan de situație) arată numerele punctelor, lungimile laturilor și vecinii de pe planul încărcat.
- Adresele în format de act („Jud. Cluj, UAT Cluj-Napoca, Loc. …, Str TRAIAN VUIA, Nr. 21-23”, și cele citite din CF) se desfac
  (`parseAddr`/`addrVariants` în amplasament.html) în stradă + număr + localitate + județ; se încearcă pe rând formulările curate, apoi originalul.
- Căutare după **coordonate Stereo 70** (`parseStereo`, în amplasament și în localizator): „X 476000 Y 210500” sau „476000, 210500”.
- Deschiderea: doar laturi aproape paralele (< 30°) cu o stradă OSM la ≤ 25 m; altfel „neidentificată automat”, cu
  laturile fără vecin înscris și dreptunghiul încadrator (nu se ghicește frontul).
- Index UAT-uri (`_localizare/c/index.json`) conține acum și `v` (versiunea datelor) și `bb`.
- **Bara de pe Acasă** (varianta A din canvas, `src/components/QuickSearch.tsx`): un rând — titlu + `heroMeta` + „Deschide harta”, câmpul `.quickField` cu
  butonul „CF / plan” în interior (și drag & drop peste câmp), Localizează, Analiză amplasament; sub el exemple (`quickEx`) sau rezultatul citirii
  pe o linie (`docLine`). „CF / plan” doar cu modulul `amplasament`: fișierul merge la
  `/api/amplasament/plan`, care întoarce acum și `_place` (`placeDoc` în `src/lib/cadastre.ts`, conversia în `src/lib/stereo70.ts`: ordinea X/Y,
  GPS, UAT-ul din localizator în care cade, `inPlan` = nr. cadastral găsit în planul lui). Cardul arată ce s-a citit, „identificat în planul
  cadastral” și „localizat după Stereo 70”, cu „Vezi pe harta cadastrală” (doar unde există plan) și „Analiză amplasament” (datele trec prin
  `sessionStorage` `uvalo-doc` → `/amplasament?doc=1`, fără a doua citire AI). Bara acceptă și Stereo 70 („X 476000 Y 210500”).
- Exportul PDF al analizei (pagini A4 desenate pe canvas, `buildPages`): textul descrierii e aliniat stânga-dreapta (`pagesFromText`; ultimul rând al
  paragrafului la stânga), rândurile „- …” devin listă cu buline, punctuația rămâne lipită de bold / marcaje, cuvintele mai lungi decât rândul se taie;
  tabelele (`drawTable`) rup textul lung pe mai multe rânduri (`wrapLines`), fără „…”.
- Exportul Word al analizei = aceeași așezare ca PDF-ul: hărțile una lângă alta (tabel de așezare fără chenar), sub fiecare tabelul ei
  (cu două tabele; altfel tabelul pe toată lățimea), apoi descrierea.
- Harta zonei din amplasament: straturi „Hartă” / „Satelit” (Esri, ales în `localStorage` `amp-base`, folosit și la exportul PNG/PDF/Word);
  „Vezi în localizator ↗” (`locLink`) când parcela e în planul ANCPI sau punctul cade într-un UAT cu plan.
- Documentul încărcat: UAT-ul se ia și după poziție (`uatAt`, bb), ca vecinii ANCPI să apară și când CF-ul numește altfel localitatea.
  `parcele_vecine` (schema AI: parcelele vecine desenate în CF / plan, cu nr. cadastral, colțuri estimate) → `p.extN`, desenate punctat în fig. 2
  doar unde localizatorul nu are planul zonei.

## UVALO pentru Word (`/word`, modulul `word`)

- Add-in Word instalat **fără Microsoft Store** (preluat din add-in-ul VALUEFY Anexe, care mergea pe server local
  `https://localhost:3001`). Tab „UVALO” în Word: **Anexă foto**, **Anexă documente**, **Instrumente**.
- Panourile: `/word/anexe?mode=photo|pdf` (HTML în `localizare-data/word-anexe.html`, scripturile + pdf.js în
  `public/word/`), `/word/instrumente` (listă de instrumente, cele web se deschid în browser). Acces = `locatorAccess("word")`;
  nelogat → `/login?next=…` chiar în panou (cookie-ul `vf_tools` merge în Word desktop; Word pe web nu e suportat).
- `src/lib/word.ts`: `ADDIN_ID` (nu se schimbă), manifestul generat cu originea curentă (`/word/manifest.xml`),
  instalatorul Windows `/word/instaleaza.cmd` (descarcă manifestul în `%LOCALAPPDATA%\UVALO\Word`, îl înregistrează în
  `HKCU\…\WEF\Developer`, scoate add-in-ul vechi VALUEFY) și `/word/dezinstaleaza.cmd`. Pentru o firmă întreagă:
  Microsoft 365 admin center → Aplicații integrate → manifestul. Mac: manifestul în `…/com.microsoft.Word/Data/Documents/wef`.
- Schimbările din panouri ajung imediat la toți; un buton nou în tab = manifest nou (`MANIFEST_VERSION`) și reinstalare.
- Blocurile inserate păstrează etichetele vechi `valuefy-anexa-*`, ca „Înlocuiește anexa existentă” să le recunoască.
- Folosire în `events` (`module = 'word'`: `pane`, `insert_photo`, `insert_pdf`); în toate planurile prin migrația 0013.
- Admin → Instrumente → UVALO pentru Word: comutator pentru tot add-in-ul + „Funcții” (Anexă foto / Anexă documente /
  Comparabile separat; cheile `word.photo` / `word.pdf` / `word.comps` în `off`, lista `FEATURES` din `src/lib/tools.ts`).
- Butonul **Comparabile** (manifest 1.1): panoul `/word/comparabile` deschide `/comparabile?word=1` într-o fereastră mare
  (Office dialog). Acolo `public/word/src/comps-bridge.js` adaugă „Inserează în raport”: harta PNG + rândurile tabelului
  trimise prin `messageParent` pe bucăți de 30 000 de caractere; panoul (`comps-pane.js`) le inserează la cursor (imagine
  + tabel Word, WordApi 1.3).
- **„Setări captură”** (`public/word/src/cap-width.js`, blocul `#capBox` în panourile „Comparabile din Chrome” și „Comparabile”): pagina (A4 portret /
  peisaj / Letter / altă lățime), marginile stânga / dreapta (cm) și cât din lățimea dintre margini ocupă captura (30–100%), cu schița paginii;
  `UVALO_CAP.widthPt()` = lățimea imaginilor inserate (centrate, proporții păstrate). Păstrate în `localStorage` `uvalo-word-cap` (rezervă în memorie).
- Anexele păstrează lucrul la închiderea panoului: fișierele și lista (ordine, bife, descrieri, titluri) în IndexedDB
  `uvalo-anexe` (per mod, 12 ore); „Golește” șterge tot.
- **Anexă foto → „Din inspecții”** (`public/word/src/insp-pick.js`, butonul `#btnInsp`, fereastra `#inspDlg`; doar cu modulele `word` + `inspectii`):
  `GET /api/word/inspectii` = **administratorii biroului** (și operaționalii, asociații făcuți administratori — `firmOrgs`) văd toate inspecțiile firmei,
  **un evaluator doar pe cele făcute de el** (`assignee_id` = el; nu și cele pregătite pentru alții; aceeași regulă în `/api/word/inspectii/<id>`), cu fotografii sau cu fișa începută (lucru / gata / pred), căutare locală.
  „Adaugă pozele (N)” → `GET /api/word/inspectii/<id>` (`photos` + `cats` = ordinea categoriilor din `photoCategories`) → fiecare poză descărcată din
  `/api/inspectii/file/<id>` (4 deodată) ca `File` numit „001 Categorie (cod).jpg” (ordinea: categoriile fișei, apoi celelalte, „Altele” la urmă; în fiecare,
  după oră), cu `_desc` = categoria (legenda) și `_taken` = ora de pe telefon → `AnexaApp.addFiles` (apoi aranjare / inserare ca de obicei).
  „Inserează fișa” → `?sheet=1` → `sheetHtml()` din `src/lib/word-insp.ts` (imobilul, grupele cu răspunsuri fără cele `pdf: false`, încăperile cu
  finisaje, constatările, locația GPS; tabele cu chenar subțire, fără font, ca să ia fontul documentului) → `insertHtml(…, "After")` la cursor.
  Evenimente `word`: `insp_photos`, `insert_sheet`.
- Anexă documente: „Restrânge paginile / Arată paginile” și ▸/▾ pe fiecare document (`doc.folded`, păstrat în sesiune);
  documentele se mută trăgându-le de mânerul ⠿.
- Pagina `/word`: prezentare (hero + cele două unelte cu capturi din `public/word/prezentare/*.webp`), tab-uri
  Prezentare / Instalare / Versiuni (`src/components/WordTabs.tsx`, `#instalare`, `#versiuni`). Capturile se refac cu
  Playwright din panourile reale, cu poze și PDF-uri demonstrative (fără date reale).
- Pagini publice (fără cont, merg și în mentenanță): `/confidentialitate` și `/termeni` (`src/components/LegalPage.tsx`,
  datele firmei în `COMPANY`). Legate din login, invitație, `/word`, panourile Word; `SupportUrl` din manifest =
  `/termeni#contact`. Le cere Microsoft Marketplace. La o schimbare de prelucrare (furnizor nou, date noi) se actualizează.
- **Versiuni**: `WORD_VERSIONS` în `src/lib/word.ts` (cea mai nouă prima; afișată în panouri și pe `/word#versiuni`).
  La fiecare schimbare vizibilă se adaugă o intrare; `manifest: true` = s-au schimbat butoanele, cere reinstalare
  (și `MANIFEST_VERSION` crește).

## UVALO pentru Chrome (`/chrome`, modulul `chrome`)

- Extensia Chrome (Manifest V3) pentru capturi de anunțuri ca comparabile, preluată de la VALUEFY și rebranduită:
  sursa în `extensions/chrome/` (sidepanel.js = captură CDP feliată pe A4, export Word/PDF; `uvalo.js` = contul UVALO,
  statistici, „Trimite în Word”). Arhiva descărcabilă `public/chrome/uvalo-chrome.zip` se reface cu
  `npm run chrome:zip` după orice schimbare (și crește `version` din `manifest.json` + `CHROME_VERSIONS` în `src/lib/chrome.ts`).
- **Datele de contact** (`pageRevealContacts` în `sidepanel.js`, bifa `revealContacts`): selectoare cunoscute + text / aria-label / title pe butoane
  și pe elemente simple (apasă strămoșul clickabil) + numere ascunse („07xx xxx xxx”); elementul e adus în vedere și primește pointer/mouse/click
  (imobiliare.ro activează butoanele abia vizibile); a doua trecere dacă nu apare niciun număr; numerele apărute doar în ferestre / bare fixe (pe care
  `pageHideFloating` le ascunde) înlocuiesc numărul mascat din pagină cu aceleași prime cifre (imobiliare.ro: `[data-cy='contact-phone']` → fereastra
  `phone-reveal-modal`; „0788 ... ...” din `phone-cta-headline` devine numărul), altfel intră în nota `#uvalo-contact-note` sus în pagină; după primul număr nou
  nu se mai apasă nimic, iar fereastra primește Escape. După fiecare apăsare se așteaptă numărul (≤ 3,5 s), iar „Apelează / Sună” și linkurile `tel:`
  nu se apasă (porneau apelarea → „Debugger is not attached”). `cdp()` se reatașează singur la tab dacă debugger-ul s-a desprins (refăcând emularea din `emuOf`). Panoul arată rezultatul („date de contact afișate” / „nu am găsit butonul”).
- **„⚙ Export Word”** (blocul `#wordSet` din `sidepanel.html`, `state.settings.word` = `{page: a4p|a4l|let, left, right, pct}`, `wordSet()` în `sidepanel.js`):
  pagina, marginile stânga / dreapta (cm; sus / jos rămân 1,27 cm) și procentul din lățimea dintre margini → `buildDoc` (mărimea, orientarea, marginile
  secțiunii) și `buildItemBlocks` (lățimea imaginilor, centrate; înălțimile maxime ale feliilor din înălțimea utilă). Implicit = exportul vechi (A4, 1,27 cm, 100%).
- Instalare: „Încarcă extensia neîmpachetată” (fără Chrome Web Store deocamdată). Pagina `/chrome`: prezentare,
  instalare, versiuni; capturi în `public/chrome/prezentare/`.
- Contul: la deschiderea panoului `GET /api/chrome/status` cu cookie-ul `vf_tools` (401 → ecran „Conectează-te la UVALO”,
  care deschide `/login?next=/chrome?conectat=1`; 403 plan; 503 mentenanță; fără rețea → merge local).
- „Trimite în Word”: `POST /api/chrome/batch` (lista), `PUT /api/chrome/batch/<id>/<item>/<idx>` (fiecare imagine JPEG,
  ≤ 1,9 MB, recomprimată în extensie), `POST …/<id>/done`. Stocare în D1 (`chrome_batches`, `chrome_slices`, migrația
  0015), o trimitere per persoană, ștearsă după 7 zile. În Word: panoul `/word/chrome` („Comparabile din Chrome”, din
  Instrumente și din panoul Comparabile) → `public/word/src/chrome-pane.js` inserează la cursor. Funcție separată
  `word.chrome` în admin. Dacă volumul crește, imaginile se pot muta în R2.
- Evenimente: `chrome` (`open`, `capture`, `export`, `send_word`), `word` (`chrome_open`, `insert_chrome`).

## Site-ul de prezentare (uvalo.ro → `/site`)

- Numele afișat: „Platforma evaluatorilor autorizați din România” (titlul paginii, OG, subsol, login).
- `src/app/site/page.tsx` (publică, indexabilă, merge și în mentenanță) după canvasul „UVALO — Landing Colaborări”: hero Colaborări,
  cum funcționează, analize de piață „În curând” (raport pilot Deta), instrumentele (localizator, amplasament, comparabile, Word cu galerie
  `SiteGallery`, Chrome), firme/birouri, CTA „Creează cont gratuit” (`/solicita-cont`). Fără pricing. Stiluri `.ld*` în `globals.css`,
  fonturi Sora + Manrope (Google Fonts), imagini în `public/site/`. Linkurile spre aplicație = `origin()` (APP_URL).
- `uvalo.ro` și `www.uvalo.ro` trebuie adăugate ca custom domains pe workerul `tools` ca site-ul să apară.
- Hero-ul e un slider (`src/components/HeroSlider.tsx`, `SLIDES`): Colaborări („NOU ÎN UVALO”) și Inspecții („ÎN CURÂND”, „Gata cu hârtiile.”,
  fereastră de browser + ramă de telefon din `public/site/inspectii-web.webp` / `inspectii-mob.webp`). Se schimbă doar textul și imaginea;
  butoanele și nota (`actions`) rămân fixe. Trece singur la 7 s (oprit la hover/atingere, `prefers-reduced-motion`), file + săgeți, swipe.
  Pe telefon textul slide-urilor inactive e ascuns (fără gol). Stiluri `.ldSlides`, `.ldDots`, `.ldDuo`, `.ldBrowser`, `.ldPhone`.
- **Pagina aplicației de inspecții**: `uvalo.ro/aplicatie-inspectie` (`worker.ts` o rescrie pe `SITE_HOSTS` la `/site/inspectii`; `/aplicatie` → 301
  spre ea; pe app host e la `/site/inspectii`), `src/app/site/inspectii/page.tsx`, publică, canonical `https://uvalo.ro/aplicatie-inspectie`,
  OG `public/site/inspectii-social.png`.
  Hero cu rama browser + telefon (`.ldDuo`) și lista `.ldChecks`; „Cum funcționează” (web → telefon → web, `.ldStep` cu eticheta `.ldWhere`);
  panourile „Pe teren” / „Pe web”; „Ce face aplicația” (secțiune închisă, bannerul `.ldBanner` + carduri `.ldCardDark`); **„Disponibilă azi”**
  (instalare din browser, pașii `.ldSteps`) lângă **„În curând în App Store și Google Play”** (pastilele `.ldStore`, fără badge-urile oficiale;
  mențiunea mărcilor în subsol); trust + CTA. Linkuri din landing: meniu, subsol și slide-ul Inspecții (`more` în `HeroSlider`, `.ldMore`).
  Când aplicațiile native apar, pastilele devin linkuri spre magazine.
- Bannere de promovare Inspecții: `public/site/inspectii-banner.png` (1600×900) și `inspectii-social.png` (1200×628, OG/LinkedIn): capturi reale
  cu date demonstrative fictive.

## Acasă nouă (dashboard, `src/components/HomeDash.tsx`)

- După canvasul „UVALO — Acasă: două propuneri noi” (https://claude.ai/artifact/NZ3Xcckz3Ah2PAPk2US1Zi), **varianta B „Panoul de lucru”** (6 nov 2026; planșa
  „B · fără activitate” = stările goale). Acces după **mod** (Admin → Instrumente → Acasă nouă, `app_settings` `acasa_mode`, API `/api/admin/acasa`,
  `c.homeNew` în `context()`); `src/app/page.tsx` o arată în loc de pagina veche. Ceilalți văd pagina veche. Stiluri `.hb*` (+ `.hdSeg`, `.hdTag`, `.hdNum`,
  `.hdChip`, `.hdAv`, `.hdLegend`, `.hdCal`, fereastra `.hdModal*` / `.hdInst*`, păstrate din prima variantă).
- **Banda închisă de sus** = antetul `AppShell dark` (salutul după oră + linia „Vineri, 6 noiembrie 2026 · Timiș · 3 inspecții azi, una în lucru acum · 2 de
  rezolvat”; în `actions`: pastila telefonului `HdPhone` — „iPhone conectat · semnal … · push activ” sau, punctat, „Telefon neconectat · Conectează →”, ambele
  deschid fereastra cu QR (`InstallModal`, `pair_code`) —, clopoțelul `InspBell`, avatarul `.hbAv` spre `/cont`) + `hero` (prop nou în `AppShell`, `.topHero`,
  continuă antetul): `QuickSearch` cu „CF / plan” în câmp, Localizează, Analiză amplasament, „+ Inspecție nouă” (`insp`), „Recente” / exemplele.
- **Sub bandă**, `.hbGrid` 7/12 + 5/12 (cardurile de pe același rând au aceeași înălțime; `.push` = lipit de marginea de jos):
  **Inspecții** (`HdInsp`: titlu + comutatorul Hartă / Calendar + „Toate →”; etichetele `.hdTag` azi / pe teren acum / săptămâna asta / de programat cu
  „+ Inspecție nouă” în dreapta — doar când există inspecții deschise; harta `.hbMap` 300 px pe toată lățimea (`MapView bare`), sub ea rândurile `.hbRow`
  cu primele 6 nefinalizate: număr = pinul, adresa, starea, tipul, inspectorul (dacă nu sunt eu), ora + ziua sau „Programează”; rândul atins aprinde pinul;
  fără inspecții: harta estompată `.hbMap.ghost` cu placemark-ul „Nicio inspecție programată” și blocul „Pregătește prima inspecție” cu Inspecție nouă (auriu) +
  „Conectează telefonul” (`HdPhone variant="btn"`); fără modulul Inspecții, cardul = „Ultimele imobile căutate”) și **Colaborări** (mesajul necitit `.hbMsg`
  cu „Răspunde” → `?view=chat&conv=`, anunțurile din zonă cu avatar, tip, termen, onorariu, distanță și „Detalii”, anunțul meu, rândul punctat „+ Postează un
  anunț” (`?compose=1`), rândul „Mesaje · N conversații”; fără profil: „Lucrări de la colegi, în zonele tale” + „Deschide Colaborările” + „N colegi îl folosesc
  deja” (`activatedCount`); cu profil dar fără anunțuri: „Postează un anunț” + „Zonele mele”; fără modul: aici stă „Necesită atenția ta”).
- **Rândul comprimat** `.hbRow2` (carduri `.hbCard.cp`): **Necesită atenția ta** (`TodoCard`: fișe întoarse, solicitări refuzate → „Realocă”, fișe de verificat,
  solicitări fără răspuns, fără dată → „Programează”, cereri noi la anunțul meu, mesaje necitite, răspunsuri noi de la suport; gol = bifa verde „Nimic de
  rezolvat”), **Luna ta** (finalizate / timp mediu / fotografii în `.hbKp`, barele `.hbBars` pe 8 săptămâni, cifrele gri `.zero` + „Statisticile apar după prima
  inspecție finalizată”; fără Inspecții: imobile deschise / analize AI / localități cu plan), **Activitate recentă** (`.hbLog`: ora sau ziua + textul —
  `phoneNotifs`, notificările Colaborări, ultimele localizări; gol = „Încă nimic aici”).
- **Banda de instrumente** `.hbTools` jos: chip-uri `.hbTool` — Localizator cadastral (N UAT), Localizator Comparabile, Word și Chrome („instalat” după `events`,
  altfel pastila „Instalează”), Suport tehnic (contorul auriu `supportUnread` sau „tichet nou”), „Analize de piață · în curând” (punctat), „Toate instrumentele →”.
  Fără carusel (`HdTools` a fost șters), fără cifrele zilei, fără cardul „În curând”. Pe telefon totul pe o coloană (`@media 979px`), grila 7/12 cade sub 1100 px.

## Feedback (buton în dreapta jos)

- `public/feedback.js` (vanilla, stiluri proprii `uvfb-*`): în `AppShell` și injectat de rutele `localizare`, `amplasament`,
  `comparabile` (nu în fereastra Word). Atribute `data-bottom` / `data-bottom-mobile` pentru barele fixe (meniul de jos pe
  telefon, scara hărții). Trimite la `/api/feedback` (tip problemă / idee / altceva, text, pagina, acord de răspuns; max. 10/oră),
  salvat în tabelul `feedback` (migrația 0017), email către super-admini. Admin → Feedback (`/admin/feedback`): filtre,
  stare nou / în lucru (`citit`) / răspuns (`raspuns`) / rezolvat, notă internă, „Email” (în afara platformei); contorul de noi în meniul admin.
- **Suport tehnic** (`/suport`, migrațiile 0044 + 0045, logica în `src/lib/support.ts`, UI după capturile utilizatorului, 5 nov 2026): sesizările
  persoanei (tot tabelul `feedback`, deci și cele din butonul flotant) sunt **conversații ca un chat** cu echipa UVALO (`feedback_replies`: `staff = 1`
  = echipa) cu **subiect** (`feedback.subject`, altfel prima linie — `ticketTitle()`) și **imagine / captură** (R2 `FILES`, chei `support/…`, JPG / PNG /
  WebP / GIF ≤ 6 MB, micșorată în browser la ≤ 1600 px — `shrinkImage` în `src/components/Support.tsx`; servită de `/api/suport/img/<f|r>/<id>` doar
  proprietarului și super-adminilor). Totul **centrat pe pagină, pe 70% din lățime** (`.spWrap`: 70%, max. 1200 px, min. 640 px; pe telefon 100%), cu fonturile obișnuite ale platformei (14 px). Linkul **„Suport tehnic”** stă în bara laterală, sub
  Recomandă și deasupra cardului „Contul meu” (`.meSupport`), cu contorul auriu = conversații cu răspuns nedeschis (`supportUnread`: `status` răspuns /
  rezolvat și `updated_at` > `user_seen_at`). Pagini: `/suport` = „Conversațiile mele” (rânduri `.spRow`: iconiță, subiect, ora / data, starea Deschis /
  În lucru / Răspuns / Rezolvat — `SUPPORT_STATUS` —, „Răspuns nou”) + butonul mare auriu **„+ Tichet nou”**; `/suport/nou` = `TicketForm` (Subiect,
  Mesaj, „Atașează o poză (opțional)”, „Trimite”) → `POST /api/feedback` (multipart cu `subject`, `image`) → conversația; `/suport/<id>` = chatul (`Chat`
  în `src/components/SupportChat.tsx`: bulele mele negre la dreapta, ale echipei la stânga pe crem cu „ECHIPA UVALO”, separatoare pe zile, ora în bulă,
  imaginea în bulă) + bara de scris jos (`Composer`, lipicioasă: buton de imagine, „Scrie un mesaj…”, Enter trimite, buton rotund auriu) →
  `POST /api/suport/<id>` (starea revine la `nou`, email super-adminilor; `ticket()` marchează `user_seen_at`). Admin: `/admin/feedback/<id>` = același chat
  (bulele echipei la dreapta, numele pe fiecare) + `Composer staff` → `POST /api/admin/feedback/<id>/reply` (`replyTicket`: starea `raspuns` — rămâne
  `rezolvat` dacă era —, `updated_at`, email persoanei cu link spre `/suport/<id>` dacă a acceptat răspuns pe email); deschiderea în admin trece `nou` →
  `citit`. Lista din admin arată subiectul, „cu imagine”, numărul de mesaje, „Deschide și răspunde”. **Butonul flotant** (`feedback.js`, „Tichet nou”:
  subiect opțional + mesaj) creează același tichet și trimite spre conversația din `/suport/<id>`. `merge.ts` acoperă `feedback_replies` și `survey_answers`.

## Chestionarul de feedback (`src/lib/survey.ts`, `src/components/Survey.tsx`)

- După canvasul „UVALO — Chestionar de feedback” (https://claude.ai/artifact/PQ283jXco3N2fWf3nNFTSW): **obligatoriu, o singură dată**, 5 pași:
  (1) NPS 0–10 (singurul răspuns obligatoriu) + motivul; (2) instrumentele (`SURVEY_TOOLS`, cheia = modulul din `events`) „Nu l-am folosit” / 1–5 stele,
  precompletat: cele fără acțiuni sunt bifate nefolosite, la celelalte se arată numărul de acțiuni; (3) „Ce ți-ar fi util” — cel mult 3, în ordinea
  bifării (indexul în lista `wants` din setări, `DEFAULT_WANTS`) + „Altceva”; (4) probleme (+ textul, cu mențiunea instrumentelor notate sub 3),
  frecvență, dispozitiv, „ce te-a făcut să te întorci”; (5) preț pe lună, model (evaluator / birou / credite), „ar plăti separat”, „Putem vorbi 15 min?”
  cu telefonul; final „Mulțumim” + `Referral variant="button"`. Etichetele în `SURVEY_LABELS`.
- **Cui îi apare** (`surveyFor`): modul pornit, nu super-admin, nu în „Vezi ca utilizatorul”, **nu cei adăugați în firme** (membri cu rol `member` — evaluatori în birou, operaționali — și asociații cu `office_links` active: angajați / colaboratori), cel puțin `min_actions` rânduri în `events` (implicit 60 — 12 nov 2026, migrația 0046 a ridicat și setarea salvată; înainte 30),
  nu a completat chestionarul curent, nu s-a atins `stop_n` / `stop_at`. La prima eligibilitate se face rândul în `survey_answers` (`actions` = câte
  acțiuni avea); fiecare „Continuă” salvează pasul (`POST /api/survey {step, answers}` → `saveSurvey`, chei din `KEYS`), deci revine unde a rămas.
  **Pe web**: `AppShell` cheamă `surveyFor` și pune `SurveyModal` (`.svBg`, nu se poate închide) peste orice pagină; **pe telefon**: `/api/m/state`
  dă `survey`, iar `MobileApp` arată `Survey full` pe tot ecranul (doar online) înainte de orice altceva. Stiluri `.sv*`; `.btnPri` = butonul auriu.
- **La completare** (pasul 5) super-adminii primesc email „Chestionar completat · nume · nota N (· vrea să fie sunat)” cu toate răspunsurile
  (`notifyAdmins`, `surveyLines`). Evenimente `home`/`survey_step`, `survey_done`.
- **Admin → „Chestionar”** (secțiune proprie în meniul admin, 9 nov 2026; `/admin/feedback/chestionar` redirecționează; API `/api/admin/survey`,
  stiluri `.sq*`), cu sub-navigația `SurveyNav` (Statistici / Răspunsurile / Setări) și chip-urile chestionarelor (activul + cele anterioare, `?id=`):
  **`/admin/chestionar`** = statisticile, **întrebare cu întrebare**, din `surveyDetail()` în `survey.ts` (intră și răspunsurile parțiale, la întrebările
  la care au ajuns; fiecare cifră are „cine” = persoanele din spate, cu nota lor, link spre Activitate): KPI-uri (complete + rata de finalizare, NPS cu
  promotori / pasivi / detractori, nota medie 0–10, media stelelor instrumentelor, câți vor să fie sunați, prețul cel mai ales), **parcursul** (câți au
  ajuns la fiecare pas), histograma notelor 0–10 + împărțirea detractori / pasivi / promotori, motivele ordonate de la nota mică la cea mare,
  instrumentele cu media, numărul de note, „nefolosit” și distribuția stelelor 1–5 (cu cine a dat sub 3), dorințele ponderate 3-2-1 cu de câte ori
  pe locul 1 / 2 / 3 + „Altceva”, problemele + textele, frecvența, dispozitivul, motivul revenirii, prețul, modelul, „ar plăti separat”, tabelul celor
  care vor să fie sunați (telefon, notă, preț); **`/admin/chestionar/raspunsuri`** = tabelul persoanelor (motivul + „Toate răspunsurile”);
  **`/admin/chestionar/setari`** = `SurveyAdmin`: setările (`app_settings` `survey` = `{id, on, min_actions, stop_n, stop_at, wants, started_at}`;
  `on` implicit oprit → se pornește din admin), **„+ Chestionar nou”** = id nou (`YYYY-MM`, apoi data) → toți eligibilii îl primesc din nou,
  răspunsurile vechi rămân la id-ul vechi. „Exportă CSV” pe fiecare pagină (`?csv=1[&id=]`, `surveyCsv`, separator `;`). `surveyStats` rămâne pentru
  cifrele vechi. Emailul de completare trimite la `/admin/chestionar`.

## Cine e online (Admin → Panou)

- `public/presence.js` (în `AppShell`, `AdminShell` și injectat lângă `feedback.js` în localizator / amplasament /
  comparabile): un `POST /api/ping` pe minut cât pagina e vizibilă → `sessions.last_seen_at` + `sessions.last_page`
  (migrația 0018) și `users.last_seen_at`. Panoul: „Online acum” = sesiuni cu semnal în ultimele 3 minute, grupate pe
  persoană, cu pagina (UAT și nr. cadastral în localizator), dispozitivul și orașul; plus ultimele 15 minute și azi.

## Platforma ca aplicație pe calculator (PWA, `app.uvalo.ro`, doar desktop)

- Manifestul `/api/app/manifest` (`id` `/`, `start_url` `/?app=1`, `scope` `/`, iconițele `loc-icon-*`) e legat din `AppShell` **doar pentru
  user-agent de calculator** (`isPhoneUa` în `src/lib/ua.ts`; ruta răspunde 404 telefoanelor, `Vary: User-Agent`): pe telefon se instalează doar
  aplicația de inspecții (`inspectii.uvalo.ro`), iar `/admin` își păstrează manifestul propriu („UVALO Admin”). Fără service worker (Chrome / Edge
  nu îl mai cer la instalare). În meniu, sub cardul de profil, butonul **„Instalează pe calculator”** (`AppInstall`, `.appInstall`) apare doar când
  browserul oferă instalarea (`beforeinstallprompt`: Chrome / Edge, neinstalată încă); Safari pe Mac nu dă evenimentul (acolo: Fișier → „Adaugă în Dock”).

## UVALO Admin pe telefon (PWA, `/admin`)

- Zona de admin se instalează ca aplicație separată, **„UVALO Admin”**: `src/app/admin/layout.tsx` (manifest `/api/admin/manifest`, public; `id` `/admin`,
  `start_url` `/admin?app=1`, `scope` `/` ca autentificarea să rămână în aplicație; `appleWebApp`, `viewportFit: cover`). Fără service worker.
- Pe Panou cardul `AdminInstall` (`src/components/AdminInstall.tsx`, `detect()` din `InstallHint`): calculator → QR spre `/admin`; iPhone → Partajează →
  „Adaugă pe ecranul principal” (doar Safari); Android → butonul „Instalează” sau meniul ⋮. Ascuns în aplicația instalată și 30 de zile la „×”
  (`localStorage` `adm-install-off`).
- Pe telefon (≤ 979 px): meniul de jos `.admNav` cu iconițe — Panou / Conturi / Activitate / Solicitări (contor auriu) + Meniu (restul paginilor);
  pe Panou întâi cifrele (2 pe rând, `.admKpis`), mentenanța fără explicație; formularele de filtre (`.tabFilters`: Utilizatori, Tablou) arată doar
  căutarea + „Mai multe filtre” / „Filtre (N)” (`FilterFold` în `ClientBits`, după hidratare); antetul ține cont de bara de stare (`safe-area-inset-top`).

## Admin → Activitate (`/admin/activitate`)

- Fără filtru: „Cei mai activi utilizatori” (top 5 pe 30 de zile, `topUsers`, fără modulul `admin`, cu instrumentul preferat) și
  „Cele mai folosite instrumente” (`toolUsage`: acțiuni, persoane, ultima folosire, doar modulele din `TOOLS`), apoi graficul și tabelele.
- `?user=<id>` (selectorul de sus sau click pe top): statisticile persoanei — `userTotals` (acțiuni, locul în clasament, zile active,
  autentificări, prima/ultima acțiune), graficul ei, instrumentele, acțiunile, localitățile, parcelele și jurnalul doar al ei
  (`topActions`/`topTargets` primesc acum și `userId`).

## Firme și abonamente (Admin → Firme)

- Accesul unei persoane depinde de **firmă**: `orgBlock()` în `access.ts` → „Contul firmei este suspendat” (`status ≠ active`) sau „Abonamentul firmei a expirat
  pe …” (`orgs.valid_until` < azi); cu blocaj, contul rămâne „Activ” în Utilizatori, dar fără module (mesajul galben pe Acasă). Aprobările noi se dau fără termen.
- **„Prelungește toate firmele expirate · N”** (`ExtendExpired` în capul listei din `/admin/firme`, `POST /api/admin/orgs {action: "extend_expired"}`): firmele
  active cu `valid_until` trecut primesc `valid_until = NULL` (fără termen), într-un `batch`, cu audit `org.extend` pe fiecare + `org.extend_all`.

## Filtre în admin (Utilizatori, Tablou ANEVAR)

- `/admin/utilizatori`: filtre GET (caută, județ, stare, tip cont, firmă, activitate, ordonare) și „Grupează pe județe” (`grup=judet`,
  rânduri-antet cu totaluri). „Unește două conturi” primește mereu lista completă. `/admin/tablou`: același `grup=judet` (`TablouFilter.grup`).

## Emailuri de cont

- **Acordurile la crearea contului** (migrația 0034): în „Solicită cont” (`RequestForm`) și la activarea invitației (`AcceptForm`) bifa obligatorie
  „Am citit și accept Termenii și condițiile și Politica de confidențialitate” (butonul rămâne inactiv fără ea; verificată și pe server:
  `account_requests.terms_at`, `users.terms_at`) și bifa opțională, nebifată implicit, „Vreau să primesc pe email noutățile UVALO, când lansăm
  instrumente noi” (`account_requests.newsletter` → precompletată la activare; `users.newsletter` + `newsletter_at`). În „Contul meu” cardul
  `NewsletterCard` o pornește / oprește (`PATCH /api/account {newsletter}`). Confidențialitatea (secț. 7) o menționează (consimțământ, lit. a).
  La unirea conturilor rămâne pornită dacă unul o avea.

- Aprobarea unei solicitări de cont (`approve` în `requests.ts` → `invite(..., approved = true)`) trimite „Solicitarea ta de cont UVALO a fost
  aprobată” + „Activează contul”, fără numele celui care a aprobat; retrimiterea invitației detectează singură solicitarea aprobată.
  Invitațiile în firmă păstrează „X te-a invitat”. Saluturile folosesc `greetName()` (numele din Tablou, scris cu majuscule → „Ionescu Maria”).

## Unirea a două conturi (Admin → Utilizatori → „Unește două conturi”)

- `src/lib/merge.ts` (`/api/admin/users/merge`): contul care rămâne își păstrează emailul și preia de la celălalt numele,
  legitimația, județul, specializările, telefonul, poza (unde le are); firmele (rolul mai mare), sesiunile, evenimentele,
  auditul, recomandările, Chrome, Colaborări, colegii asociați (`peer_links`), setările care numesc persoana. Totul într-un `db.batch` (tranzacție), apoi
  contul vechi se șterge; copia lui rămâne în `audit_log` (`user.merge`). Un tabel nou cu `REFERENCES users` → adaugă-l aici.

## Ștergerea unui cont (Admin → Utilizatori → „Șterge contul”)

- `deleteUser` în `src/lib/merge.ts` (`DELETE /api/admin/users/<id>`), pentru email greșit: șterge sesiunile, codurile de autentificare,
  apartenențele, invitațiile deschise, Chrome, datele din Colaborări și firma individuală (dacă nu are alți membri/invitații), apoi contul;
  persoana poate cere din nou cont (legitimația devine liberă). Nu merge pe super-admini și pe propriul cont. Un tabel nou cu `REFERENCES users` → și aici.
- Persoana NU își șterge contul, ci îl **închide**: „Contul meu” → „Închide contul” (`CloseAccount`, `DELETE /api/account` cu
  `{confirm: email, reason, note}` → `closeAccount` în `merge.ts`): `users.status = 'closed'`, `closed_at`, `close_reason` (migrația 0019),
  sesiunile revocate (nu șterse), istoricul rămâne, locul din firmă se eliberează, în Colaborări fără notificări și anunțurile active arhivate.
  Refuzat pentru super-admini și administratorul unic al unei firme cu colegi. Admin → Utilizatori, Stare „Au renunțat” (și în Tablou);
  „Reactivează” sau o nouă solicitare de cont cu același email îl fac din nou activ. `status 'closed'` se tratează ca `disabled` la locuri/solicitări.

## Birou de evaluare (`/cont` → `/firma`)

- În testare, per cont: Admin → Utilizatori → „Permite birou” / „Retrage birou” (`users.office_allowed`, migrația 0021; `setUserStatus`
  `office_on|off`; filtrele „Cu funcția de birou” și „Au cerut funcția de birou”). `c.office` = super-admin sau `office_allowed`.
- Fără permisiune: în „Contul meu” cardul „În curând · în testare” + „Anunță-mă când se lansează” (`/api/interest`, cheia `birou`).
- Cu permisiune: „Activează funcția de birou” → `OfficeForm` (denumire, bifa membru corporativ + nr. autorizație, descriere, logo ≤ 300 KB,
  micșorat în browser) → `POST /api/account/office` → `saveOffice` (`src/lib/office.ts`): firma pe care o administrează persoana (altfel una
  nouă, cu ea titular) primește detaliile (`orgs.corporate/corp_no/description/logo/office_at`), minimum `OFFICE_SEATS` = 5 locuri, `is_office = 1`
  → `/firma?nou=1`. „Firma mea” nu e în meniu: apare în bara laterală sub cardul de profil, în același bloc (`.meStack`/`.meOffice`,
  cu logo-ul), doar cu `officeActive(c)`. Pagina: `OfficeHeader` (logo `/api/org/logo/<id>`, editare) + `MembersPanel` (invitații pe email,
  inclusiv colaboratori fără legitimație ANEVAR). `OFFICE_READY` nu mai există.

- Membrii unui birou (nu administratorii) nu pot activa funcția de birou: cardul „Membru în X” + „Vreau să ies din birou” (`OfficeLeave`):
  doar evaluatori — legitimația se verifică în Tablou (există, nu e pe alt cont, numele se potrivește) → `office_leaves` (migrația 0022),
  email către administratorii biroului; în „Firma mea” `LeaveRequests`: „Scoate din birou și creează cont individual” (`decideLeave`: membership
  `removed`, firmă individuală nouă cu persoana titular, `anevar_no`/județ/specializări din Tablou, email) sau „Respinge”.
- **Asocieri** (etapa 1 din planul birou ↔ evaluatori; migrația 0029 `office_links`, logica în `src/lib/links.ts`, API `/api/office/links`):
  evaluatori cu **cont propriu** legați de un birou **fără să ocupe locuri**; mai târziu, la pricing, consumă creditele biroului.
  **Tipurile de oameni din birou** (așa apar și în fereastra „Pe cine inviți?”): **Evaluator în birou** = membru, lucrează doar prin birou și nu
  face alte inspecții (ocupă un loc); **Operațional** = fără legitimație, vede și introduce inspecțiile firmei, nu face inspecții (ocupă un loc);
  **Angajat asociat** (`kind = angajat`) = evaluator care face evaluări și pe cont propriu sau cu alte firme, primește inspecțiile biroului
  **automat, fără acceptare**; **Colaborator asociat** (`kind = colaborator`) = primește o **solicitare** pentru fiecare inspecție și o acceptă
  înainte să i se aloce (migrația 0031 `inspections.assign_state`: `pending` la atribuire → acțiunile `accept` (NULL) / `decline` (`declined`,
  `assignee_id` golit, inspecția revine biroului: „Refuzată · alege altcineva” în listă); cât e `pending`, programarea / fișa sunt blocate;
  jurnal + notificare „Solicitare de inspecție”; pe telefon starea „Solicitări” (mov, prima în listă) și în detaliu Refuz / Accept).
  Textele nu mai spun unde apar inspecțiile pe telefon: totul e în Acasă.
  **Vizibilitatea inspecțiilor**: un asociat vede doar inspecțiile primite (și cele create de el); bifa **„Administrator”** la un angajat asociat
  (migrația 0032 `office_links.admin`, acțiunea `admin`; doar `kind = angajat`, se pierde la trecerea în colaborator) îi dă toate inspecțiile
  biroului: `c.linkAdmin` (în `context()`) → `firmOrgs(c)` în `insp.ts` (biroul propriu pentru administrator / operațional + birourile care l-au
  făcut administrator) → lista (fila „Ale firmei”), fișa, editarea, realocarea (`canPrepare`); `team(db, c, orgId)` listează oamenii biroului
  inspecției, nu ai firmei proprii.
- **Acces per utilizator în birou** (migrația 0041 `memberships.modules`, listă de chei separate prin virgulă; NULL = tot planul): în „Firma mea” →
  Utilizatori, pe fiecare **membru** (evaluator în birou sau operațional; nu pe titular / administratori, care au mereu tot planul) butonul
  **„Acces: …”** (`AccessDialog` în `OfficeLinks.tsx`, `ToolsPick`: „Toate instrumentele biroului” / „Doar instrumentele bifate”; Colaborări apare
  doar la evaluatori) → `PATCH /api/org/members {user, modules: string[] | null}` → `setModules` în `orgs.ts` (refuză pe titular / administratori
  și pe propriul cont; audit `member.modules`). Lista posibilă = `orgTools(org)` din `access.ts` (`MEMBER_TOOLS`: modulele planului + Inspecții +
  Colaborări). Fereastra „+ Invită” are același bloc pentru „Evaluator în birou” (fără bifa Administrator) și „Operațional” (`inviteMember` scrie
  `modules` pe membership). Aplicarea: `contextOf()` ia `m.modules` din membership și, pentru `role = member`, păstrează în `c.modules` doar
  cheile din listă (după ce s-au adăugat Colaborări / Inspecții după mod) → meniul, Acasă, Instrumente, paginile și API-urile (toate verifică
  `c.modules`) ascund / refuză restul. Promovarea la administrator golește lista. Caz tipic: asistent fără legitimație doar cu Localizatorul.
- **Operațional → evaluator**: în „Contul meu”, cei fără legitimație au cardul „Datele tale” (nume și telefon editabile — `PATCH /api/account`;
  poza și emailul ca toți) și butonul **„Am devenit evaluator”** (`POST /api/account/legit`); administratorul biroului are „Adaugă legitimația”
  la operaționali în „Firma mea” (`POST /api/org/legit`). Ambele → `claimLegit()` în `office.ts`: legitimația există în Tablou, nu e pe alt cont,
  numele contului are un cuvânt comun cu cel din Tablou → `anevar_no`, nume, județ, specializări din Tablou; persoana devine „Evaluator”.
  Evaluatorii își pot schimba doar telefonul (numele vine din Tablou). Doar evaluatorii
  (`anevar_no`); cei fără legitimație rămân membri cu rol **Operațional** (eticheta din „Firma mea”: Evaluator / Operațional, după `anevar_no`;
  văd și introduc inspecțiile firmei, nu fac inspecții). Stări: `invited` (biroul invită după email sau legitimație) / `requested` (evaluatorul cere
  din „Contul meu” → „Asociază-te cu o firmă”, căutare după nume `searchOffices`, deocamdată doar cu `c.office`) → `active` → `ended` (oricare parte;
  după încheiere vede doar în citire ce a făcut pentru birou — etapa 3); `declined` / `cancelled`. Un singur link deschis per birou și persoană
  (index unic parțial). Emailuri la invitație, cerere, acceptare/aprobare, încheiere. UI: în „Firma mea” un singur panou „Utilizatori” (`OfficePeople`, `#asocieri`; doar super-admini și birouri cu funcția activă —
  `officeActive`; altfel vechiul `MembersPanel`), grupat: Cereri de asociere, Administratori, Evaluatori, Operaționali (membri, ocupă locuri),
  Angajați asociați, Colaboratori asociați, Invitații în așteptare; „+ Invită” deschide fereastra cu tipul (Evaluator în birou / Operațional /
  Angajat asociat / Colaborator asociat), apoi formularul potrivit și `MyLinks` în „Contul meu” (invitații primite, active, cereri, încheiate). `merge.ts` acoperă tabelul.
  Avatarele (`UserAv` în `src/components/UserAv.tsx`: poza contului sau inițialele) apar lângă oameni în „Firma mea”, „Cine o face”,
  coloana „Cine o face” din lista de inspecții și notificări. Membrii existenți NU se transformă în asociați. Grupurile din panou au culori proprii (`.op-admin/eval/ops/angajat/colaborator/inv/req`),
  iar cei invitați care n-au intrat apar doar la „Invitații în așteptare”.
- **Etapa 2 — inspecțiile pe web** (`src/lib/insp.ts`): `isOps(c)` = membru fără legitimație într-un birou (nu e super-admin) → nu face inspecții
  („Eu” ascuns și refuzat la salvare), nu are nevoie de telefon conectat; `firmView(c)` = operaționalii și administratorii biroului văd
  **toate inspecțiile firmei** (`org_id`): pentru administrator firma e chiar contul lui → „Ale mele” le cuprinde și pe ale firmei;
  operaționalul are fila „Ale firmei” (fără „Ale mele” / „Făcute pentru colegi”), acces la fișă / editare / retrimitere /
  link public prin `canPrepare()`. „Cine o face” → „Cineva din birou” = `team(c)`: membrii cu legitimație (în birou; în firmele fără birou toți
  colegii, ca înainte) + asociații activi, grupați Evaluatori / Angajați / Colaboratori (`TeamPick` în `InspForm`), cu disponibilitatea
  (`busy` = inspecțiile lor programate și neterminate, din orice firmă, doar ora): liber / N inspecții în ziua aleasă / „ocupat atunci” la
  suprapunere / următoarea. `assignee_kind` rămâne `office` și pentru asociați (Acasă vs Colaborări pe telefon se decide în etapa 3 după `office_links.kind`).
- **Etapa 3 — telefonul**: `myAssigned` marchează fiecare inspecție cu `place` (`collab` = de la un birou unde persoana e colaborator,
  altfel `home`), `firm` (numele firmei când nu e a persoanei) și `ro` (asocierea cu firma s-a încheiat → doar citire, **și pentru ce a creat
  chiar persoana pentru acea firmă**: cele nefinalizate dispar, cele finalizate rămân; `lockedFor()` blochează pe server acțiunile, editarea,
  fișierele și „Preia din RLV”; pe web insigna „DOAR CITIRE” în locul butoanelor, pe telefon nota din detaliu). **Toate inspecțiile stau în
  Acasă**: filtrul `.mbOwn` Toate / Ale mele / De la firme (doar când există de la firme), lista rămâne grupată pe stări; cardurile de la
  firme au alt fundal (`.byFirm.collab` mov, `.byFirm.staff` verde) și tag-ul firmei în colțul de sus (`.mbFirm`, absolut, fără să schimbe
  mărimea cardului). Migrația 0030 `orgs.staff_create`: bifa „Angajații pot crea inspecții pentru birou de pe telefon” (grupul Angajați din
  „Firma mea”, acțiunea `staff_create`) → `phoneFirms()` în `/api/m/state` (`firms`) → la „Inspecție nouă” pe telefon „Pentru: Contul meu /
  Firma X” (`for_org` la `/api/m/new`, verificat; `saveInspection(..., { orgId })`). Creditele pe birou vin la pricing.
- **Tab-ul Colaborări pe telefon** (16 dec 2026, rescris după canvasul de revizuire UX/UI al Colaborărilor, planșele MobileFeed / MobileDetail /
  MobileMine; `src/components/mobile/MobileCollab.tsx`, același API `/api/colaborari` ca pe web, deci același mod / acces; stiluri `.mc*`):
  `/api/m/state` dă `collabOn` (modulul în `c.modules`), `collabNew` (notificările Colaborări necitite = bulina aurie de pe „Colaborări” din meniul de jos,
  actualizată și de tab prin `onCount`) și `app` (`origin()`, pentru linkurile spre web); fără acces → „În curând”. **Toată navigarea e în istoricul
  aplicației**: vederea `{v: "collab", c: CView}` (`CView = {tab, mt, hl, sub}`; `tab` = feed / mine / chat / new, `mt` = posts / req / done, `sub` = ecranul
  deschis peste tab: anunț `post`, conversație `conv`, zona `zone`, notificări `notifs`, editare `edit`, profilul unui coleg `profile`), deci Înapoi-ul
  telefonului închide ecranul de deasupra; cât e deschis un ecran `sub`, meniul de jos se ascunde. Starea se ține în `localStorage` `collab-state`
  (apare imediat, apoi se reîmprospătează; la 30 s cât e deschis tab-ul), anunțurile salvate în `collab-saved`; la întoarcerea dintr-un ecran se
  reîncarcă starea și se revine la poziția din listă. **Anunțuri**: chip-urile În zonele mele · N / Toate / Cele mai apropiate / Salvate · N (semnul de
  salvare e sus în ecranul anunțului), cardul (tip, termen
  colorat, titlu, localitatea · distanța, buget / de stabilit, autorul, „Văzut” = cardurile ≥ 60% pe ecran, trimise câte câteva cu acțiunea `seen`) →
  **ecranul anunțului** (`PostScreen`: bara lipicioasă `.mcTopBar`, rândurile Unde / Termen / Buget / Lucrare, descrierea, autorul cu „Profil”, harta zonei
  spre Google Maps, pașii cererii mele; jos `.mbFoot`: mesajul pentru autor + la prima cerere chip-urile experienței (`YEARS`), rândul „în afara zonei” cu
  „Adaug județul”, „Vreau detalii”; „doar mă uit” → ecranul zonei, apoi cererea). **Ale mele** (`Mine`, chip-urile Postările mele / Cereri trimise /
  Finalizate): pașii anunțului, întrebarea de expirare („Lucrarea s-a rezolvat?” → Marchează finalizată / Prelungește / Arhivează), nota de arhivare
  automată, colegul ales + inspecția, candidații (`Cand`: profilul, mesajul, „Deschide conversația”, „Nu de data asta”, „Alege”), „Marchează finalizată”
  cu „Cum a mers?” (`Review`), „Prelungește” (termen nou); cererile trimise cu pașii lor (`ReqSteps`) și „Retrage”; finalizatele cu nota dată.
  **Mesaje** (`Convs`, „Doar necitite”) → **chatul** (`ChatScreen`): bara `.mbBar` cu „Sună” (după deschiderea conversației), banda cu anunțul și starea,
  după o lucrare finalizată împreună banda `.mcTie` „Ați finalizat N lucrări împreună” + „Asociază-te cu X” (invitație la colegi asociați,
  `/api/inspectii/colegi`; ascunsă dacă sunteți deja colegi), separatoare pe zile, mesajele grupate, „Văzut”, acțiunile rapide
  Propune o oră (`slot`, cardul cu Acceptă / Propune altă oră) · Trimite CF / plan (`/api/colaborari/file`, pozele micșorate la 2400 px; „se atașează la
  inspecție”) · Trimite adresa (`addr`, cu harta), polling la 8 s. **+ Postează** (`PostForm`, și editarea `EditScreen`). Plus ecranul zonei
  (`ZoneScreen`: localitatea, rază / tot județul, numărul de anunțuri din zonă calculat pe loc prin `?geo=`, disponibil / push / email), notificările
  (`NotifScreen`) și profilul colegului (`ProfileScreen`, `?profile=`: specializări, experiență, lucrări, recomandări, lucrările făcute împreună,
  „Asociază-te cu X” = invitație la colegi asociați). Fără profil: cardul „Din ce zonă vrei lucrări de la colegi?” + „Alege zona” (ecranul zonei,
  un singur pas); „doar mă uit”: cardul „Doar te uiți” + „Sunt disponibil”. Distanța față de telefon: tab-ul cere locația la
  deschidere și arată „N km de tine” (în linie dreaptă; altfel „km de baza ta” din profil).
  **Legături din notificările push** (deschid aplicația cu query-ul, `MobileApp` îl citește la pornire): `/?collab=feed&post=<id>` (anunț nou în zonă),
  `/?collab=mine&post=<id>` (cerere la anunțul meu, întrebarea de expirare), `/?collab=chat&conv=<id>` (contactat, mesaj nou, oră acceptată),
  `/?open=<inspecție>` (ales pentru o lucrare cu inspecție). Pe Acasă (telefon), invitațiile la colegi asociați primite (`peerInvites` din `/api/m/state`)
  apar ca carduri `.mbInvite` cu Refuz / Accept (`POST /api/inspectii/colegi {action: accept|decline}`).
- **Colaborările nu se „activează”**: modulul e pornit implicit (după mod); la prima deschidere a filei pe web, `Setup` = **un singur pas** („PRIMA DESCHIDERE ·
  UN SINGUR PAS”, „Din ce zonă vrei lucrări de la colegi?”): localitatea de bază (precompletată cu reședința județului din `SEATS`), județul, rază / tot
  județul, „Sunt disponibil” + email; în dreapta „În zona asta, acum” = câte lucrări active intră în zona aleasă, calculat pe loc (localitatea geocodată
  prin `GET /api/colaborari?geo=&county=`) și „Așa te văd colegii”. Butonul spune câte anunțuri vezi („Vezi cele N anunțuri din zonă”); „Alte județe și
  tipurile de lucrări le setez acum” duce la Zone de acoperire. Experiența și fraza despre mine se cer **la prima cerere de detalii**, nu la prima
  deschidere. Pe Acasă bannerul spune „Deschide Colaborările”, „N colegi îl folosesc deja”; pe telefon primul pas e ecranul zonei. Nicăieri textul
  „Activează Colaborările”.
- „În curând: Colaborări” (card pe Acasă, meniu) doar pentru evaluatori fără acces cât timp modul ≠ `on`; niciodată pentru nonevaluatori.
- **Colegi asociați** (15 dec 2026; migrația 0047 `peer_links`, logica în `src/lib/peers.ts`, API `/api/inspectii/colegi` GET `?q=` / POST `{action}`,
  pagina **Inspecții → Setări → „Colegi asociați”** = `/inspectii/colegi`, componenta `PeerLinks`): doi **evaluatori cu cont propriu** (legitimație
  ANEVAR; super-adminii și ei) legați **între ei, fără birou și fără Colaborări**, ca fiecare să-l poată alege pe celălalt la „Cine face inspecția”.
  Rândul = perechea sortată `a_id < b_id` (index unic parțial pe cele deschise), `by_id` = cine a invitat, stări `invited → active → ended`
  (`declined` / `cancelled`), `a_auto` / `b_auto` = **acea parte primește inspecțiile celeilalte direct** (altfel ca solicitare de acceptat pe telefon,
  ca la colaboratorii asociați; bifa „Primesc inspecțiile lui direct, fără solicitare” pe fiecare coleg, acțiunea `auto`, schimbă doar partea proprie).
  Invitația după nume (ca în Tablou) / legitimație / email (`searchPeers`: conturi active cu legitimație, nelegate; emailul nu se întoarce niciodată
  în răspuns) → `invite` + email „X vrea să fiți colegi asociați”; `accept` / `decline` (doar invitatul), `cancel` (cine a invitat), `end` (oricare;
  inspecțiile deja date rămân). Pe `/inspectii` banda `.ixInvite` cu invitațiile primite (și pe pagina de conectare a telefonului) și bulina aurie
  `.inSetBadge` pe „Setări”. În formular: `team()` adaugă colegii activi ca grup **`coleg`** („Colegii mei asociați”, albastru `.tp-coleg`, cu „o primește
  direct” / „primește o solicitare” pe fiecare) doar pentru inspecțiile proprii (nu ale unui birou străin); butonul radio „office” își schimbă
  eticheta după listă (`officeLabel`: „Cineva din birou” / „Un coleg asociat” / „Din birou sau un coleg asociat”). Clienții trimit în continuare
  `assignee_kind = office`; serverul derivă din grupul persoanei (`kindOfPick` → **`assignee_kind = 'coleg'`** în DB, `asksFirst` → `assign_state =
  pending` doar fără `auto`), la salvare și la `reassign` / „Șterge fișa”. Pe telefon inspecția poartă **numele celui care a pregătit-o** (`InspRow.peer`
  din `peerOf`: `created_by ≠ eu` și kind `coleg` / `collab`), tag albastru `.mbItem.byFirm.peer` / `.mbHeroTags i.peer`, filtrul `.mbOwn` „De la colegi”
  (sau „De la firme și colegi”); `firm`, `place` și `ro` nu se aplică la kind `coleg` / `collab` (`peerKind`). Fișa web: „Coleg asociat” la „Cine o face”.
  `merge.ts`: unirea mută `a_id` / `b_id` / `by_id` / `ended_by` (perechea celor două conturi și dublurile deschise se șterg; perechea se re-sortează),
  ștergerea contului șterge rândurile lui, închiderea contului încheie legăturile deschise. Evenimente `inspectii`/`peer_<acțiune>`, `peers_page`.
- **Colaborări ↔ Inspecții** (15 dec 2026; migrația 0047 `collab_posts.inspection_id`): inspecțiile din Colaborări se fac cu aplicația. (1) **Din formular**
  (`InspForm`, „Un coleg din Colaborări”, cu modulul `colaborari`): blocul `.inCollabPost` „Publică anunțul în Colaborări odată cu salvarea” (tip
  inspecție / raport + inspecție, descrierea **fără adresa exactă și fără contact**, localitatea = UAT-ul, județul, tipul proprietății prin
  `propForPost()` din `insp-shared.ts`, termen, buget / de stabilit) → `POST /api/inspectii {action: save, collab_post}` → după salvare `createPost(...,
  inspection_id)` (`r.post = {id, notified} | {error}`; eroarea nu anulează inspecția, pagina inspecției o arată prin `?anunt=`). (2) **Din Colaborări**:
  `/colaborari?compose=1&insp=<id>` (linkul „Publică anunțul →” din cardul **„Anunț în Colaborări”** al fișei web, `postOfInspection`) precompletează
  `Composer` (`prefill`: descrierea din note, localitate, județ, tip; banda `.cbInspTie`, „Fără legătura cu inspecția” o desface); o inspecție are cel
  mult un anunț activ / în lucru. (3) **„Alege pentru lucrare”** (`pickRequest(db, me, b, c)` → `inspectionForPost` în `insp.ts`): inspecția din spatele
  anunțului primește colegul ales (**`assignee_kind = 'collab'`, `assign_state = NULL`**, fără solicitare — colegul a cerut lucrarea; jurnal „Alocată lui X
  (ales în Colaborări)”), iar un anunț fără inspecție **creează una** din anunț (fișa UVALO după `PROP_FROM_POST`, adresa „localitate, jud.”, `prog`,
  notele = titlul, termenul, bugetul, descrierea; autorul completează adresa și contactul pe web); răspunsul `pick` dă `inspection_id`, toast-ul duce
  la fișă. „Postările mele” arată „Inspecția →”, „Detalii cerute” (ales) „Inspecția îți apare în aplicația de telefon”. Fișa web: cardul cu starea
  anunțului (Activ · N cereri / În lucru · ales X). Pe telefon inspecția apare la coleg cu numele autorului (`peer`), ca la colegii asociați.

## Colaborări (`/colaborari`, modulul `colaborari`)

- Lucrări ocazionale între evaluatori (inspecție / raport + inspecție), după mockup-ul din canvas „UVALO — Colaborări”.
  Fila „Angajare” (posturi de la birourile de evaluare) e descrisă mai jos, la „Angajare”.
- **Moduri** (Admin → Instrumente → Colaborări, `app_settings` cheia `collab` = `{mode, users}`; grupul de test se alege din lista conturilor active, cu căutare și bife — acțiunea `add_many`): `off` (implicit; doar
  super-adminii), `test` (super-adminii + `users`, indiferent de abonament), `on` (toți cei fără blocaj). Doar evaluatorii
  (cu `anevar_no`) și super-adminii: membrii unui birou fără legitimație nu primesc modulul. Nu e în planuri:
  `context()` adaugă `colaborari` în `c.modules` după mod; `c.collab` = modul.
- **Date de test**: tot ce se scrie cât timp modul ≠ `on` are `test = 1` (tabelele `collab_*`, migrația 0016); butonul
  „Șterge datele de test” (`/api/admin/colaborari`, `purgeTest`) le șterge, cu tot ce depinde de ele. Evenimentele rămân.
- Logica în `src/lib/collab.ts` (+ `collab-shared.ts` pentru browser: județe, `SEATS`, `KINDS`, `YEARS`, `RATINGS`, `dueInfo`, `inZoneOf`, `km`), API unic
  `/api/colaborari`: GET = starea paginii (`collabState`), `?conv=` = mesajele + `seen` (când a citit celălalt), `?profile=<user>` = profilul unui coleg
  (`colleagueProfile`: doar între cei cu o conversație / o cerere / autorul unui anunț activ; fără contact; frazele recomandărilor cu numele autorului,
  niciodată emailul), `?geo=<localitate>&county=` = coordonatele localității de bază (`placeOf`); POST `{action}`: profile, post, edit, delete, request,
  withdraw, refuse, open_chat, pick, status, finish, review, extend, seen, message, slot, accept_slot, addr, read. Fișierele din chat:
  `POST /api/colaborari/file` (multipart `conv_id`, `doc` = cf / releveu / doc, `file`: PDF / JPG / PNG / WEBP ≤ 15 MB, R2 `FILES` cheia
  `collab/<conversație>/<id>.<ext>`) și `GET /api/colaborari/file/<mesaj>` (doar cei doi din conversație și super-adminii).
  Pagina web `src/components/Colaborari.tsx` (16 dec 2026, rescrisă după canvasul de revizuire UX/UI, planșele Main / Feed / Card / Mine / Chat / Setup /
  Flow; stiluri `.cb*`): antetul cu clopoțelul (notificările), Zone de acoperire, profil, „+ Publică anunț”; filele Anunțuri / Anunțurile mele / Mesaje
  (+ „Angajare” în curând). **Feed**: chip-urile „Zonele mele · <rezumat>” / „Toate zonele”, tipurile, tipul proprietății, specializarea, sortarea (cele mai
  noi / cele mai apropiate / termenul); sus anunțurile mele active cu cererile noi; cardul `PostCard` (tip, vechime, „În afara zonei”, termenul colorat
  `dueInfo`, titlu, localitatea · distanța, proprietate · specializare, buget / „Onorariu de stabilit”, descrierea pe 3 rânduri + „mai mult”, autorul;
  „Vreau detalii” → `Apply` în card: mesajul + la prima cerere experiența și fraza despre mine; în afara zonei rândul „Adaug <județ>” / „Cer detalii
  oricum”; contactat → „Autorul te-a contactat” + ultimul mesaj); în dreapta „Rezumatul tău”, „Zona ta” (schița razei), „Ai o lucrare de dat?” (cu
  timpul median până la prima cerere, `firstReplyHours`, doar dacă există). **Anunțurile mele** (`Mine`: Postările mele / Detalii cerute / Finalizate; postările
  ordonate după ce cer atenție — `byNeed`: întrebarea de expirare, cererile noi, active / în lucru / arhivate): pașii lucrării (`Steps`), „Publicat … · văzut de N colegi”, cererile cu profilul (`ColleagueModal`), „Deschide conversația”, „Nu de data asta”, „Alege
  pentru lucrare”; întrebarea de expirare, „Prelungește”, „Marchează finalizată” + „Cum a mers cu X?” (`ReviewBox`); cererile trimise cu pașii lor
  (`ReqTimeline`). **Mesaje** (`Chat`, polling 6 s; starea paginii la 30 s): lista conversațiilor, chatul cu cardurile speciale și acțiunile rapide
  Propune o oră / Trimite CF / plan / Trimite adresa, „Văzut”. `?view=mine&post=<id>` deschide fila potrivită (finalizat → Finalizate, cererea mea →
  Detalii cerute, altfel Postările mele) și evidențiază anunțul.
- **Migrația 0048** (Colaborări v2): `collab_views` (cine a văzut anunțul în listă, un rând pe persoană; autorul nu se numără → „văzut de N colegi”),
  `collab_reviews` (un rând pe anunț: `by_id` = autorul, `user_id` = colegul ales, `rating` good / ok / bad, `note`), `collab_posts.finished_at`,
  `expire_asked_at`, `auto_archived_at`, `collab_requests.decided_at`, `collab_messages.kind` / `meta` (mesajele speciale), `collab_profiles.push_notif`.
  Stările anunțului: `active` → `inlucru` (ales cineva) → `finalizat`; plus `archived` și `deleted`. Stările cererii: `nou` → `contactat` (conversația
  deschisă) → `ales`; `respins` („Nu de data asta”, `refuse`: colegul primește o notificare politicoasă, fără text liber), `inchis` (autorul a ales pe
  altcineva sau a finalizat lucrarea; răspuns automat), `retras` (colegul și-a retras cererea; o poate cere din nou).
- Reguli: anunț nou → notificări în aplicație, push și email pentru profilurile cu zona potrivită (`inZone`: județul de bază cu rază
  sau tot județul, plus județele suplimentare; fără coordonate contează tot județul). Coordonatele vin din Google
  Geocoding (`GOOGLE_MAPS_KEY`); fără cheie, distanțele lipsesc. Onorariu implicit „de stabilit”, sumă = „Buget”.
  Telefonul/emailul apar doar după ce autorul deschide conversația. „Alege pentru lucrare” (doar după ce conversația e deschisă) → `inlucru`
  (iese din feed), celelalte cereri `inchis`, apoi Arhivează / Restaurează / Marchează finalizată. Specializările vin din `users.specs` (Tablou ANEVAR), nu se editează.
- **Mesajele speciale din chat** (`collab_messages.kind`): `slot` = „Propune o oră” (ziua de azi încolo + ora + o notă; cardul cu Acceptă / Propune
  altă oră; o propunere nouă o înlocuiește pe cea deschisă, `state` open / accepted / replaced); `file` = CF / plan / document; `addr` = adresa cu link
  spre hartă. **Legătura cu inspecția din spatele anunțului**: ora acceptată programează inspecția (`scheduleInsp`, doar cât e `prog` / `plan`; jurnal
  „ora stabilită în Colaborări”), iar actele trimise de autor sau de colegul ales se atașează la inspecție (copie proprie în R2, `insp_files` cu
  `meta.from = colaborari`, jurnal „Document adăugat din Colaborări”). La „Alege” (`toInspection`) se aplică ora deja acceptată și actele trimise înainte.
- **Sfârșitul lucrării**: „Marchează finalizată” (`finish`) → `finalizat` + „Cum a mers?”: `good` = „Excelent, aș lucra din nou” (recomandare, colegul
  primește notificare), `ok` = „Bine”, `bad` = „Au fost probleme” (**doar echipa UVALO**: email super-adminilor cu link spre
  `/admin/instrumente/colaborari#probleme`, colegul nu vede nimic); se poate răspunde și mai târziu (`review`). Pe profilul colegului: lucrări
  finalizate, recomandări, frazele de la good / ok, lucrările făcute împreună și starea colegilor asociați.
- **Expirarea** (`collabExpiry`, chemată de `/api/m/cron` la 15 minute): la 7 zile după termen (fără termen: la 30 de zile de la publicare) autorul e
  întrebat „Lucrarea s-a rezolvat?” (notificare + push: Marchează finalizată / Prelungește / Arhivează); fără răspuns în alte 7 zile anunțul se arhivează
  singur (`auto_archived_at`, notificare). „Prelungește” (`extend`, termen nou) golește întrebarea și readuce anunțul arhivat automat; un termen nou
  la editare repornește expirarea.
- **Notificări push** (prin abonările aplicației de inspecții, `pushTo`, doar cu `collab_profiles.push_notif = 1`): anunț nou în zonă, cerere de detalii la
  anunțul meu, „Te-a contactat”, „Ai fost ales” (spre inspecție dacă există), mesaj nou, oră acceptată, întrebarea de expirare; legăturile spre ecranele
  din aplicația de telefon sunt descrise la „Tab-ul Colaborări pe telefon”.
- Profil „doar mă uit” (`available = 0`) + „Vreau detalii” → fereastra `AvailModal`: activează disponibilitatea și cere
  zona, apoi deschide cererea. Meniul arată la „Colaborări” un contor roșu (`relevantCount`, `.navCount`): anunțurile active din
  zonele persoanei, fără ale ei (0 pentru „doar mă uit”).
- „Toate zonele”: anunțurile din afara zonelor au eticheta roșie „În afara zonei” (fără notificări de acolo); „Vreau detalii” pe ele arată în card
  un rând (`.cbOutLine`: „<Județ> nu e în zonele tale. Ceri detalii oricum?”) cu „Adaug <județ>” (județul intră în zone) și „Cer detalii oricum”
  (fără fereastră de confirmare; la fel pe telefon).
- Autorul își poate **edita** (`edit` → `editPost`, fereastra `EditPost`) sau **șterge** (`delete` → `deletePost`) anunțul din „Postările mele”.
  Ștergerea e logică (`status = 'deleted'`): iese din feed și din listă, conversațiile rămân cu „Anunț șters de autor” + mesaj de sistem;
  la ambele, cei care au cerut detalii primesc notificare în aplicație. Evenimente `post_edit`, `post_delete`.
- **Email la anunț nou** (pe lângă notificarea din aplicație): `emailNewPost` în `collab.ts` → „Un coleg are nevoie de ajutorul tău”, către
  profilurile din zonă cu `email_notif = 1` (migrația 0020, comutator în „Zone de acoperire”), trimis prin `sendEmails` (Resend batch, 100/apel).
  Butonul = `magicLink()` din `auth.ts`: rând în `auth_codes` cu `ip = 'notify'` (nu intră în limita de 5 coduri/oră), valabil 3 zile, o singură dată,
  `/login/link?token=…&next=/colaborari?post=<id>` (deja autentificat → doar deschide pagina); `?post=` evidențiază anunțul în feed.
- **Acasă** (`src/components/HomeCollab.tsx`): cu profil → secțiunea „Lucrări de la colegi, în zonele tale” sub localizator (`CollabHome`, din
  `collabState`: ultimele 3 anunțuri din zone, anunțul propriu activ/în lucru cu cererile, mesajele, notificările); fără profil → bannerul de
  lansare „NOU ÎN UVALO” deasupra localizatorului (`CollabLaunch`, `collabLaunch()`: anunțurile active din județul persoanei și cel mai nou).
  Imaginea = `CollabArt` (`src/components/CollabArt.tsx`, și în email). „N colegi l-au activat deja” (`activatedCount`, minimum 20) pe banner și în
  pagina de activare. Fără splash de lansare; după activare apare o dată (localStorage) `RecommendSplash`: îndeamnă la „Recomandă unui coleg”
  (`Referral variant="button"`). Meniul: „NOU” până la activare, apoi contorul roșu; pe telefon
  Colaborări intră în meniul de jos. `/colaborari` primește `?view=mine|chat|settings`, `?conv=`, `?compose=1`, `?post=` (în feed; cu `view=mine` = anunțul
  meu), `?insp=`. Cardul de pe Acasă și „Anunțul tău” duc la `/colaborari?view=mine&post=<id>`; o cerere închisă apare „Cerere închisă”.
- **Acasă nouă** (`HomeDash`): în „Necesită atenția ta” — cererile noi (`status = nou`) la anunțurile mele active („Răspunde” → `?view=mine&post=`) și
  **„Lucrarea s-a rezolvat?”** (auriu) pentru anunțurile cu întrebarea de expirare; activitatea Colaborări duce în fila potrivită (`collabHref`); anunțurile
  din zonă arată „în localitatea ta” / „N km de baza ta”.
- **Lista de inspecții** (`InspList`): o inspecție cu anunț activ în Colaborări sau dată unui „coleg din Colaborări” încă neales arată la inspector
  „Așteaptă un coleg · N cereri” (sau „anunț activ” / „coleg din Colaborări · de ales”, `.ixWho.ask` / `.inWait.ask`); `InspRow.post_n` = numărul
  cererilor la anunțul activ al inspecției (`listInspections`, o interogare cu JOIN, fără liste IN mari).
- Admin → Instrumente → Colaborări: „Cine a activat Colaborările” (profilurile) și „Anunțul de lansare”: abonații „Anunță-mă la lansare”
  (`launchSubscribers`) + butonul care trimite o dată emailul „Colaborările sunt aici” (`sendLaunchEmails`, imagine `public/email/colaborari-lansare.png`,
  link de autentificare 7 zile; eveniment `colaborari`/`launch_mail` pe destinatar), doar celor cu acces în modul curent și fără profil.
  Secțiunea **„Lucrări și note”** (`#probleme`): lucrările active / în lucru / finalizate / arhivate automat / cu întrebarea de expirare, notele
  (excelent / bine / au fost probleme, cât la sută au și o frază) și tabelul „Au fost probleme” (`collabProblems`: lucrarea, autorul și ce a spus,
  colegul ales, data; doar pentru echipă).
- `merge.ts`: unirea mută `collab_views` (dublurile se șterg) și `collab_reviews` (`by_id` / `user_id`); ștergerea contului șterge vizualizările și
  notele persoanei și pe cele de la anunțurile ei, înainte de anunțuri. `purgeTest` acoperă tabelele noi și fișierele din chat.
- Evenimente `colaborari`: `page`, `profile`, `post`, `post_edit`, `post_delete`, `request`, `refuse`, `open_chat`, `pick`, `post_status`, `finish`
  și `review` (meta `{rating}`), `extend`, `slot`, `accept_slot`, `addr`, `file` (meta `{doc}`); mesajele, vizualizările și citirile nu se numără
  (meta `{test:1}` în test).

## Angajare (Colaborări → Angajare, modulul `angajare`)

- Posturi publicate de **birourile de evaluare** (angajare sau colaborare de durată), după canvasul „UVALO — Angajare”
  (https://claude.ai/artifact/DqfVGQSLxrqrFA2a8s4iip, etapele E1 + E2; **E0 = abonamentul plătit, neimplementat**). Migrația 0049: `job_posts`, `job_applications`
  (o cerere deschisă pe anunț și persoană — index unic parțial `stage <> 'retras'`), `job_messages`, `job_notes` + `job_stars` (doar firma le vede), `job_views`,
  `job_saved`, `job_alerts`, `job_cv`. Logica în `src/lib/jobs.ts` (server) + `src/lib/jobs-shared.ts` (constante și funcții pure, și pentru browser:
  `STAGES`, `REJECT`, `HIRE_KINDS`, `CAND_STEPS`, `matchOf`, `rejectText`, `firmLabel`…). **Componentele client nu importă valori din `@/lib/jobs`**, doar `import type`.
- **Cine vede modulul** = modul lui (Admin → Instrumente → Angajare, `app_settings` `angajare_mode` = `{mode, users}` prin `modmode.ts`; migrația îl pune pe
  **Test**): în `contextOf()` (`access.ts`) `angajare` se scoate din limita per membru (căutarea unui post e personală) și se adaugă după mod (sau pentru
  super-admini), dacă nu e oprit din `off`. Merge și pentru cei fără legitimație (posturile cu „Fără legitimație”, `visibleTo`); cine are Angajare fără
  Colaborări primește doar posturile (pagina `/colaborari` cu titlul „Angajare”, pe telefon tab-ul „Angajare”). Datele scrise cât modul ≠ `on` au `test = 1`
  („Șterge datele de test” = `purgeJobsTest`, cu CV-urile); notificările merg în test doar la grupul de test și super-admini (`allowedIds`).
- **Poarta pentru abonament** (gratuit acum, limitabil la paywall): `app_settings` `angajare` = `{access: free | plan, max_active, daily_apps}` (`jobSettings`,
  implicit `free` / 0 = fără limită / 20 de cereri pe zi de persoană), editat în admin („Cine publică anunțuri”). `publishAccess(c)` → `{ok, kind: ok | module | noOrg |
  noOffice | noAdmin | plan, active, limit}`: publică doar titularul / administratorii unei firme cu **funcția de birou** (`orgs.office_at`; super-adminii și ei);
  cu `access = plan` doar firmele al căror plan are modulul `angajare` (`orgs.modules`), cu limita `plans.limits.jobs_active` (altfel `max_active`). La E0:
  planul plătit primește `angajare` în module + `limits.jobs_active`, apoi comutatorul trece pe „Doar cu abonament” (nu există încă editor de planuri în admin).
- **Web** (`/colaborari?view=jobs`, fila „Angajare” cu contor; `src/components/Angajare.tsx` = partea candidatului, `AngajareFirm.tsx` = partea firmei,
  `AngajareBits.tsx` = bucăți comune; stiluri `.jb*`): posturile deschise cu potrivirea față de Tablou și profilul din Colaborări („Îndeplinești N din M
  cerințe”), alertele mele (județe, tipuri, angajat / colaborator, push + email zilnic), salvate, „Cererile mele” (pașii `CAND_STEPS`, conversația, invitația
  în birou, „Retrage cererea” = conținutul și CV-ul șterse imediat), CV-ul din cont (PDF ≤ 5 MB; fiecare cerere primește copia ei). Aplicarea refolosește ce
  știe UVALO (mesaj, răspunsurile la cele max. 3 întrebări, experiența, permisul doar dacă anunțul îl cere, disponibilitatea, așteptările, bifele „trimite
  istoricul din Colaborări” / „numărul inspecțiilor finalizate în 12 luni”). **Firma**: „Anunțurile firmei” (contoare pe etape, noi, văzut de N), formularul
  în 5 pași (Postul / Cerințe / Oferta / Candidatura / Publicare, ciorna se salvează singură, „Cine e anunțat” = alertele potrivite numărate, `reachOf`),
  anunț confidențial („Firmă de evaluare din <județ>” până la deschiderea conversației), cererile pe etape (Noi / În discuție / Interviu / Ofertă / Angajați /
  Respinși) cu mutare în bloc și „Respinge politicos” (motivul schimbă doar fraza, `REJECT`), profilul candidatului (cerințele bifate, CV, istoric, notele și
  steluțele echipei, jurnalul), cardul de interviu (zi + oră + loc, acceptat de candidat), invitația în birou (`HIRE_KINDS`: evaluator în birou = membru, ocupă
  loc; angajat / colaborator asociat = `office_links` prin `linkAction`; opțional „Postul e ocupat” care răspunde automat celorlalți), Pauză / Prelungește /
  Ocupat / Închide (`closeOpen` = răspuns politicos tuturor cererilor deschise). Telefonul candidatului apare firmei doar după „Deschide conversația”;
  **emailul niciodată**. Adrese: `?view=jobs&post=|app=|cand=|firm=<id>`, `&edit=new|<id>` (formularul).
- **API** `/api/angajare`: GET = starea (`jobsState`), `?post=` / `?app=` / `?inbox=<anunț>` / `?cand=<cerere>`; POST multipart = `apply` / `cv`, JSON `{action}`
  (firma: draft, publish, edit, delete_draft, status, extend, reach, open_chat, stage, reject, note, note_delete, stars, hire; ambele: message, slot,
  accept_slot; candidatul: withdraw, hire_answer, alerts, save, report, cv_delete, read). CV-urile: R2 `FILES`, chei `jobs/cv/<user>.pdf` (contul) și `jobs/<anunț>/<cerere>.pdf`, servite de `/api/angajare/cv?me=1|app=`
  (candidatul și firma). Evenimente `angajare`: `page`, `apply`, `cv`, `publish`, `edit`, `status` (meta `{to}`), `extend`, `open_chat`, `stage`, `reject`
  (`{reason, n}`), `hire` (`{kind}`), `slot`, `accept_slot`, `withdraw`, `hire_answer`, `alerts`, `report`.
- **Notificări**: rânduri în `collab_notifs` cu tipul „Angajare · …” (clopoțelul Colaborărilor; `go = {view: "jobs", sub: post|app|cand|inbox, id}`), push prin
  abonările aplicației de inspecții, emailuri (cerere nouă la destinatarii aleși pe anunț — `receivers` / `digest` each | daily —, invitație, răspuns,
  alerte zilnice). Legături push spre aplicație: `/?collab=jobs&job=<anunț>`, `&tab=mine`, `&app=<cerere>`, `&cand=<cerere>`, `&firm=<anunț>`.
  **Cron** (`jobsCron` din `/api/m/cron`): la termen firma e întrebată „Prelungește / Postul e ocupat / Închide”, fără răspuns în 7 zile anunțul se închide
  singur (`close_reason = auto`, candidații primesc răspuns); memento cu o oră înainte de interviu; la 8:00 rezumatele zilnice; **retenția**: cererile și
  CV-urile anunțurilor închise de peste 6 luni se șterg (anunțul rămâne).
- **Telefon** (`src/components/mobile/MobileJobs.tsx`, în `MobileCollab`; `/api/m/state` dă `jobsOn`): tab-ul „Posturi” în Colaborări (cu „+” pentru
  publicare) sau, fără Colaborări, tab-ul „Angajare” cu clopoțelul lui; chip-urile Alertele mele / Toată țara / Cererile mele / Salvate / Anunțurile firmei;
  ecranele anunțului (cu raportare), aplicării, cererii mele (conversația, invitația, retragerea), cererilor unui anunț (etape, selecție în bloc, răspuns
  politicos, închidere / prelungire), candidatului (etapa, interviul, invitația, steluțele și notele echipei), alertelor, notificărilor — toate în istoricul
  aplicației (`JView`). Publicarea și editarea unui anunț se fac pe web (link spre `/colaborari?view=jobs&edit=…`). Starea în `localStorage` `jobs-state`.
- **Acasă nouă** (`jobsTodo` în „Necesită atenția ta”): invitație în birou, interviu propus, „N cereri noi la postul tău”, „Termenul anunțului a trecut”.
- **Admin → Instrumente → Angajare** (`/admin/instrumente/angajare`, API `/api/admin/angajare`): modul + grupul de test (`CollabAdmin`), „Șterge datele de test”,
  „Cine publică anunțuri” (`JobsSettings`: gratuit pentru birouri / doar cu abonament, max. anunțuri active, cereri pe zi), cifrele, anunțurile cu „Ascunde” /
  „Arată din nou” (`JobsPosts`, `#anunturi`, moderare `hidden_at`; raportările vin pe email aici) și cine a cerut să posteze.
- **Conturi** (`merge.ts`): unirea mută anunțurile (`created_by`, `receivers`), cererile (o cerere deschisă dublă pe același anunț: rămâne a contului păstrat),
  `seen_by` / `opened_by` / `hire_by`, mesajele, notele, steluțele, vizualizările, salvatele, alertele, CV-ul (dublurile se șterg, cu fișierele din R2) și
  grupul de test din `angajare_mode`; ștergerea dă anunțurile altui administrator al firmei (titularul întâi) sau le șterge cu cererile, șterge cererile, CV-urile
  (și din R2), notele, steluțele, alertele; mesajele scrise pentru firmă rămân fără autor. **Închiderea contului** (`jobsOnClose`): cererile deschise se retrag
  (conținut și CV-uri șterse), alertele se opresc, CV-ul din cont se șterge, anunțurile conduse singur se închid cu răspuns politicos.
- Textele legale (18 dec 2026): confidențialitate (datele din Angajare, cine le vede, retenția de 6 luni, închiderea contului) și termeni (secțiunea 7
  „Angajare în birourile de evaluare”: UVALO nu e parte în angajare, fără anunțuri discriminatorii, datele candidaților doar pentru selecție).

## Inspecții (`/inspectii`, modulul `inspectii`) — lansat pentru toți

- Pregătite pe web, făcute pe telefon (aplicația PWA de pe `inspectii.uvalo.ro`, vezi mai jos), văzute pe web. Mockup: canvasul „UVALO — Inspecții” (pagini Web / Mobil).
- **Fără moduri** (6 nov 2026: modul de lucru Dezactivat / Test / Activ și grupul de test au fost scoase; cheia veche `inspectii_mode` din `app_settings`
  nu se mai citește): `context()` pune `inspectii` în `c.modules` pentru toți cei cu acces la platformă (firmă activă, abonament valabil) și pentru
  super-admini; doar comutatorul generic al instrumentului (Admin → Instrumente, `off`) îl mai poate opri temporar. Inspecțiile noi au `test = 0`;
  cele din perioada de test rămân cu `test = 1` (Acasă nouă nu le arată). `/api/admin/inspectii` are doar `launch_mail`. Butoanele de super-admin
  „Continuă fără telefon (test)”, „Simulează inspecția” și „Adaugă fotografii (test)” rămân.
- Fără telefon conectat (`insp_devices`) → pagina de activare (`InspActivate`: cod QR spre `<INSP_URL>/?pair=<token>` (token lung, aleator, negăbil) + **codul de 8 cifre** de
  scris de mână, ambele în `insp_pair_codes` (hash `t:` / `m:`), 10 min, o singură folosire (`pairCode` / `usePairCode` în `insp.ts`); codurile scrise
  greșit: max. 10 / 15 min de la o adresă IP, iar peste 200 pe zi pe toată platforma codurile scrise se opresc până a doua zi (QR-ul merge); pagina întreabă `device_status` la 3 s și se deschide singură după conectare). Modulul pornește doar după o
  autentificare din aplicație (telefon sau aplicația instalată; browserul unui calculator nu se numără — `registerDevice`); în test, „Continuă fără telefon (test)” creează un dispozitiv `platform = 'test'`.
- **Aplicația în cifre (admin)**: `appStats()` în `insp.ts` → Admin → Instrumente → Inspecții, secțiunea „Aplicația de telefon” (`#aplicatia`): au aplicația
  instalată (dispozitive `insp_devices` nerevocate, fără `test`, cu numele „· aplicație” = deschisă instalată) din cei cu telefon conectat, o folosesc azi / 7 / 30 de
  zile (`last_seen_at`, actualizat la fiecare pornire), au finalizat fișe în 30 de zile, iPhone / Android, notificări pornite (`insp_push`) + tabelul „Cine are
  aplicația”; pe Panou cardul „Aplicația Inspecții” (instalată · o folosesc 7 zile) duce acolo. **Corecții 16 nov 2026**: marcajul „· aplicație” e lipicios în
  `registerDevice` (pe Android aplicația instalată împarte sesiunea cu Chrome; o deschidere ulterioară în browser îl ștergea → „în browser”), iar
  `MobileApp` trimite `/api/m/device` la fiecare pornire, inclusiv când aplicația instalată pornește cu tokenul din manifest deja consumat (înainte,
  cu `?pair=` în adresă, nu se mai trimitea → `last_seen_at` nu se actualiza din aplicația instalată).
- **Anunțul de lansare** (Admin → Instrumente → Inspecții, `#lansare`; `src/lib/insp-launch.ts`, acțiunea `launch_mail` din `/api/admin/inspectii`,
  componenta `LaunchMail` generalizată cu `endpoint` / `img` / `all`): emailul „Inspecțiile au ajuns în UVALO” după canvasul „UVALO — Email lansare
  Inspecții” (https://claude.ai/artifact/6STAcouDrDCFwNTztJffDG): antet, titlu, salut cu `greetName`, bannerul `public/site/inspectii-banner.png`, buton =
  `magicLink` spre `/inspectii` 7 zile, cei trei pași, „Ce găsești în modul”, caseta de instalare, Suport tehnic, subsol. `inspLaunchList`: conturi active,
  nu super-admini, cu `access` (membru activ într-o firmă activă, neexpirată), `mailed` =
  eveniment `inspectii`/`launch_mail`; `allowed` = `access`. Implicit doar celor cu `newsletter = 1`; bifa „trimite și celor fără noutățile bifate” → `all: true`. O singură
  dată per persoană; audit `insp.launch_mail`.
- **„Previzualizează aplicația”** (`InspPreview`, pe `/inspectii` și pe pagina de activare): aplicația de telefon reală într-o ramă de telefon
  (iframe spre `inspUrl()`), conectată singură cu un cod de conectare (`pair_code` → `/?pair=`); dacă rama are deja sesiune, codul nu se mai
  folosește (fără sesiuni noi) — doar dacă e același cont: `pair_code` întoarce și `uid`, rama primește `&u=` și, dacă sesiunea ei e a altcuiva
  (alt cont în același browser, de ex. super-adminul), se conectează din nou cu codul. Același site (`*.uvalo.ro`), deci cookie-ul `SameSite=Lax` merge în iframe. Calculatorul nu devine „telefon
  conectat”; `InstallHint` nu apare în ramă. Test local: Chromium cu `--host-resolver-rules=MAP *.uvalo.test 127.0.0.1:8797` și
  `--unsafely-treat-insecure-origin-as-secure`, wrangler cu `INSP_HOSTS=inspectii.uvalo.test`, `INSP_URL=http://inspectii.uvalo.test`.
- Migrația 0023: `inspections` (bunul, contact, programare, fișa ca instantaneu `template` + versiune, `answers`, `room_answers`, `findings`, semnătura,
  `test = 1`), `insp_templates` (fișele firmei `org` — pot fi impuse — și ale persoanei `user`; `draft` + `published` + `version`), `insp_files`
  (poze/acte, fișierele vor sta în R2 — bucket de legat), `insp_log` (istoric), `insp_devices`, `insp_pair_codes`. Fișele UVALO stau în cod
  (`UVALO_TEMPLATES` în `src/lib/insp-shared.ts`, doar citire, se duplică) au **structura fișei VALUEFY** (formularul v2 din CRM,
  `src/lib/insp-forms.ts` în `ValuefyTM/CRM`): Apartament, Casă, Teren, Spațiu comercial / Hală, Accesoriu; aceleași grupuri, întrebări, opțiuni
  și chei (`year_built`, `heating`…), branșamentele = **întrebări compuse** ca în VALUEFY (Branșat → contor montat Da/Nu; Nebranșat → distanța până la rețea); ultimul grup = „Constatări”
  (atunci aplicația și pagina web nu mai arată pasul separat de constatări libere). Încăperile: pardoseală, pereți, plafon, stare (`ROOM_FIELDS`),
  categoriile de poze `photoCategories()`; `isOptional()` = note, detalii, grad de finalizare, distanțele branșamentelor (nu intră în progres).
  `PROP_TYPES` / `CONTACT_ROLES` = listele VALUEFY.
- **Întrebare compusă** (`kind: "comp"`): o alegere cu întrebări de urmat pe răspuns (`sub: {răspuns: SubQ[]}`, tipuri unică / multiplă / text / număr);
  răspunsul la `answers[id]`, urmările la `answers["id.subId"]`; `compSummary()` pe o linie în fișa web. În editor: „+ Întrebare compusă” și, pe fiecare
  răspuns, „+ Întrebare după „X”” (redenumirea răspunsului mută și urmările). Migrația 0024 a șters (logic) copiile personale ale primelor fișe UVALO. Logica: `src/lib/insp.ts`; API unic `POST /api/inspectii {action}`.
- Pagini (6 nov 2026, după canvasul „UVALO — Inspecții: listă + hartă și detaliu”, https://claude.ai/artifact/5SHoxyhrG3pQdjdhUQnWNB; stiluri `.ix*`):
  **`/inspectii`** (`InspList`): header închis (`AppShell dark`) cu subtitlul „N în total · N azi · N pe teren acum”, clopoțelul `InspBell`
  (`phoneNotifs`, necitite după `localStorage` `insp-web-notif-seen`), **Setări** (`InspSettings`), butonul auriu „+ Inspecție nouă” și avatarul `.hbAv`.
  **Bara de filtre pe un rând** `.ixBar`: filele `.ixTabs` **Toate** (implicit) / **Ale mele** (inclusiv cele făcute de colegi sau colaboratori pentru mine)
  / Pentru colegi (+ Ale firmei), stările `.ixSt` ca pastile cu punct colorat și număr, căutarea `.ixSearch` (adresă, nr. cad., contact, cod), vederile
  `.ixViews` ca iconițe: **Listă + hartă (implicit)** / Listă (tabelul) / Hartă / Calendar (`localStorage` `insp-view`). **Listă + hartă** = `.ixSplit`:
  lista `.ixList` (rânduri `.ixRow`: pinul numerotat în culoarea stării — bifă verde la finalizate —, adresa, starea, tipul · contactul sau nr. fișei,
  inspectorul / „pentru X”, ora + ziua în dreapta sau „Programează”; ordonate: în lucru, programate după dată, de programat, apoi finalizatele, cele mai
  noi întâi), **separatorul `.ixDiv`** cu mânerul `.ixGrip` tras cu mouse-ul / degetul (`pointerdown` + `pointermove`): lista între 25 și 75 %,
  **dublu-click = 45 / 55**, tras sub 12 % sau peste 88 % = o parte se strânge în bara `.ixFold` „Arată lista · N” / „Arată harta · N”; poziția în
  `localStorage` `insp-split` (procent sau `list` / `map`); sub 36 % lista trece pe un rând pe inspecție (`.ixList.one`). Harta (`MapView` cu
  `controls`): comutatorul Hartă / Satelit (`.ixLayer`, Esri World Imagery, `localStorage` `insp-base`), zoom `.ixCtl`, legenda, „Încadrează toate”;
  rândul atins aprinde pinul, pinul atins derulează lista la rând și deschide **cardul** `.ixPop` (adresa, starea · ora · tipul · inspectorul, „Deschide”,
  „Navighează” = Google Maps). Pe telefon (≤ 860 px) harta sus, lista sub ea, mânerul orizontal (`.ixSplit.vert`, tras în sus / jos). Calendarul
  săptămânal cu „De programat” trase pe o oră → `schedule` neschimbat.
  **`/inspectii/<id>`**: header închis cu adresa ca titlu, subtitlul „tip · cod · pregătită de X, data”, „‹ Inspecții”; în `hero` (`.ixHero`) chip-urile
  `.ixChip` (starea + programarea / data finalizării, tipul, fișa cu versiunea, codul, nr. fișei sau „se dă la început”, DATE DE TEST, DOAR CITIRE) și
  acțiunile de până acum (`InspDocActions`: Editează / PDF / Copiază linkul / Marchează predată / Retrimite pe telefon / Simulează; `InspReassign`,
  `InspShare`, `InspSheetDelete`, `InspDelete`). Sub bandă **pașii** `.ixSteps`: Pregătită (`created_at`) · Programată · Pe teren (`started_at`) ·
  Finalizată · Predată, fiecare cu data și persoana, cel curent auriu. Apoi `.ixBody` 8/12 + 4/12: **filele** `InspTabs` (`.ixTabs2`, aleasă și din
  `#hash`: Detalii / Fișa (N / M răspunsuri sau ✓) / Fotografii / Acte / Istoric; implicit Detalii, la finalizate Fișa) — **Detalii** = notele (retrimisă /
  în lucru), **Proprietatea** ca grilă `.ixFacts` (tip, nr. cad. · UAT, CF, UAT · județ, suprafețe din acte, încăperile din releveu, client · utilizator,
  `facts`), **Fișa** cu progresul pe grupuri `.ixGrp` (bare, N / M; finisajele, fotografiile), **Fotografii** (primele 6 sau categoriile fișei ca
  placeholder-e `.ixPh.ghost`), **Instrucțiuni** `.ixInstr`; **Fișa** = documentul de până acum (`inDoc`: cuprinsul doar la finalizate, `inPaper` cu
  rezumat, grupuri, încăperi, constatări, fotografii, acte, locația, semnături; antetul = logo-ul firmei + nr. autorizație).
  **„Descarcă PDF” = fișier PDF real** (10 nov 2026, nu print): `GET /api/inspectii/pdf/<id>` → `sheetPdf()` în `src/lib/insp-pdf.ts` (pdf-lib +
  `@pdf-lib/fontkit`, în worker; font Plus Jakarta Sans static `public/fonts/pjs-400.ttf` / `pjs-700.ttf`, instanțe 400 / 700 făcute cu fontTools din
  woff2-urile latin + latin-ext, citite prin bindingul `ASSETS`; caracterele fără glif se omit), după modelul fișei VALUEFY dat de utilizator: pag. 1 antet
  (logo + nume + autorizație **doar la firmele cu funcția de birou**, `orgs.office_at` — altfel numele evaluatorului + legitimația; dreapta „FIȘĂ DE
  INSPECȚIE”, nr., data, auriu), poza de copertă rotunjită, eyebrow auriu, titlu, adresa, 4 carduri 2×2 (suprafață utilă, teren, inspecția, „Făcută de”
  pe negru), datele pe două coloane; pag. 2 harta (dale OpenStreetMap zoom 16 aduse în worker, decupate rotunjit, pin auriu + cercul de precizie + punctul
  adresei; fără GPS = pinul adresei, „fișa nu are GPS”; dale inaccesibile = casetă „Harta nu a putut fi încărcată”) + coordonate / sursă; grupurile cu
  eticheta la stânga și valoarea bold la dreapta; încăperile ca tabel; constatările; actele; semnăturile una sub alta (persoana prezentă = fișierul
  `signature`, evaluatorul = `users.signature`, ambele doar la fișa finalizată); apoi „Documentar foto” (antet nou cu adresa + „N FOTOGRAFII”): o poză pe
  rând, decupată rotunjit, bulina cu numărul, categoria + ora; subsol cu nr. fișei, firma / evaluatorul, pagina. Eveniment `inspectii`/`pdf`.
  Fișa publică: `GET /api/fisa/<token>/pdf` (`pub: true`: fără contact, acte, locație, semnături și fără întrebările despre persoane). Numele
  fișierului `sheetPdfName()` („Fisa-de-inspectie-Apartament-456705-C1-U16.pdf”). JPEG / PNG se includ; WebP nu (casetă „nu s-a putut include”);
  **Fotografii** / **Acte** (cu încărcare) / **Istoric** complete. **Coloana din dreapta** `.ixSide`: harta mică (`InspLocMap` cu GPS-ul de pe telefon sau
  adresa; „Vezi în localizator”, Google Maps, Waze, Analiză amplasament), Cine o face (avatar, legitimația, starea solicitării), Programarea
  („Reprogramează” → formular), Contact la fața locului (Sună / SMS), Acte (primele 4), Istoric (ultimele 4). La tipar rămâne doar fișa.
  `/inspectii/nou[?id=]` (`InspForm`: CF citit cu `/api/amplasament/plan`, încăperi, fișa, contact, programare, cine o face: eu / coleg din birou /
  Colaborări), `/inspectii/fise` (`InspTemplates`: editor de grupuri și întrebări, răspunsuri precompletate, publicare pe versiuni).
- **„+ Inspecție” din bara de pe Acasă** (`QuickSearch` cu `insp`, „+ Inspecție nouă”): butonul duce la `/inspectii/nou?nr=<nr>&uat=<localitate>` când în câmp e un număr
  cadastral (+ localitatea), sau `?adr=` pentru o adresă. Pagina pune numărul / adresa în formular (`lookup`), iar `InspForm` cheamă
  `GET /api/inspectii/locate?nr=&uat=` (`locateParcel` din `cadastre.ts`: centrul parcelei din planurile localizatorului — doar în UAT-ul dat, altfel în
  toate planurile; + `reverseGeocode` pentru adresa străzii, fără cheie Google rămâne „UAT, jud.”) → completează adresa (dacă e goală sau vine din bară),
  UAT-ul, județul, `lat`/`lng` și arată **harta mică** în coloana din dreapta (`.inFormMap`, `InspLocMap` cu eticheta „nr. cad. …”, „Vezi în localizator ↗”)
  **doar dacă numărul e găsit în plan**; altfel nota „nu apare în planurile din localizator”. Aceeași căutare și la ieșirea din câmpul „Nr. cadastral”
  (`onBlur`), fără să suprascrie adresa deja scrisă.
- **Fișe pe tipuri de imobil**: fișele UVALO se numesc „Template UVALO” (tipul e dat de `prop`), cele personalizate cum le denumește
  utilizatorul (copia unei fișe UVALO: „Fișa mea · <tip>”). În editor (`InspTemplates`) lista e **grupată pe tipul imobilului** (în fiecare:
  biroul, ale mele, UVALO), câmpul „Tipul imobilului” + **„+ Tip nou”** (tip propriu, text liber, salvat în `prop_type`). La inspecție nouă (web
  și telefon) apar doar tipurile care au fișă (`typesOf()` în `insp-shared.ts`), iar după alegere doar fișele acelui tip (+ cele pentru orice
  imobil). Urmează o bibliotecă de fișe.
- **Ștergerea inspecției** (`InspDelete`): coșul din ultima coloană a listei (`.inDelIco`, doar la cele pregătite de mine sau ale firmei —
  `canDel` în `InspList`) și „Șterge inspecția” în bara fișei web (`canPrepare`); confirmare, avertisment mai tare la cele finalizate. Acțiunea
  `delete` = logică (`deleted_at`), cu jurnal „Inspecția a fost ștearsă” (notificare celui care o face); dispare din liste, Acasă, telefon.
- **Realocă inspectorul** (`InspReassign` în bara fișei web, cât timp inspecția nu e finalizată, pentru `canPrepare`): „Eu” (nu pentru operațional) sau
  cineva din birou (`TeamPick` cu disponibilitatea) → acțiunea `reassign`: răspunsurile, pozele și actele rămân; la colaborator → solicitare
  (`assign_state = pending`); jurnal „Realocată lui X” (notificare „Inspecție nouă pentru tine”), iar fostul inspector primește „Inspecție realocată”.
- În listă, inspecțiile începute / programate deschid **fișa** (`/inspectii/<id>`), nu formularul de editare (doar „De programat” → formular);
  în lucru, fișa web arată răspunsurile de pe telefon (salvate la 4 s după fiecare schimbare) și nota „În lucru pe telefon · N din M răspunsuri ·
  actualizat …”.
- **Mentenanța nu blochează asocierile**: „Contul meu” (`page({ maint: true })`) și `/api/office/links` (`api("user", { maint: true })`) merg și în
  mentenanță, iar pagina „Revenim în curând” arată invitația de asociere în așteptare („Vezi invitația →”); linkurile din emailurile de asociere =
  `/login?next=%2Fcont%23asocieri`. Restul platformei (inspecții, telefon) rămâne blocat pentru non-super-admini cât e mentenanța pornită.
- `merge.ts` (unire/ștergere conturi) acoperă tabelele noi. Evenimente `inspectii` (meta `{test:1}`).
- **Fișa = o înregistrare a bunului** (migrația 0033): la primul răspuns trimis de pe telefon (sau la simulare) primește **număr și dată**
  (`numberSheet` în `insp.ts`: `inspections.sheet_no` „FI-2026-0001”, `sheet_at`; numerotare pe an în `insp_sheets`, nereutilizată). Pe telefon,
  în detaliu, cardul „Fișa” are zona Nr. fișă / Data fișei (`.mbSheetNo`; înainte: „se dau când începi completarea”); pe web în antet, eyebrow,
  „Nr. și data fișei”; în fișa publică în antet. **„Șterge fișa”** (`InspSheetDelete` în bara fișei web, `canPrepare`, după ce a fost începută,
  inclusiv finalizată): acțiunea `sheet_delete` golește răspunsurile, încăperile, constatările, semnătura, redo-ul și numărul (opțional și
  fotografiile, `photos: true`), starea revine la Programată / De programat, `sheet_rev + 1`; bunul, contactul, actele, istoricul rămân;
  copia fișei șterse (JSON) + motivul în `insp_sheets.snapshot`. În aceeași fereastră: rămâne la inspectorul de acum / Eu / cineva din birou
  (→ `reassign` cu `again`). Ciorna de pe telefon are `rev`: `progress` / `finish` cu alt `rev` sunt refuzate, iar aplicația aruncă ciorna veche
  la deschidere („Fișa a fost ștearsă de pe web: începi o fișă nouă.”). Fișa nouă primește alt număr.
- **Semnătura evaluatorului** (migrația 0039 `users.signature`, PNG data URL ≤ 160 KB cu fundal transparent): în „Contul meu” cardul
  „Semnătura ta” (`SignatureCard`, `#semnatura`, pentru evaluatori și super-admini): desenată pe canvas (mouse / deget, se decupează doar zona
  desenată) sau încărcată dintr-o poză (`fromImage`: hârtia albă devine transparentă) → `PATCH /api/account/signature {signature | null}`.
  Pe fișa web (`inspRow` dă `assignee_sig` + `assignee_legit`), la „Evaluator”, imaginea apare **doar când fișa e finalizată** (`finished_at`;
  retrimiterea îl golește, deci dispare până la noua finalizare), altfel linia goală + nota că se aplică automat; intră în PDF (print).
  API-ul de integrare: `inspector.signature` (același data URL) **doar la fișa finalizată**, altfel `null`. Fișa publică nu o arată.
  **Pe telefon**: „Contul meu” → cardul „Semnătura mea” (`SigCard` în `src/components/mobile/SigCard.tsx`): desenată cu degetul (`.mbSig`,
  decupată la zona desenată, fundal transparent) → același `PATCH /api/account/signature`; `GET /api/account/signature` dă imaginea la cerere,
  `/api/m/state` dă doar `user.has_sig`. **Semnătura persoanei prezente** (fișierul `kind = signature` urcat de telefon la finalizare, ultimul
  dacă s-a semnat din nou) apare pe fișa web la „Persoana prezentă” când `signed_at` e setat (`sigFile` în pagina fișei).
- **Pagina inspecției pe web** (`/inspectii/<id>`): **fișa ca document apare doar la inspecțiile finalizate** (`gata` / `pred`). Până atunci pagina
  arată **detaliile** (`.inDetails`, carduri): Proprietatea (tip, adresă, cad, CF, localitate, suprafețe din acte, încăperile din releveu, client /
  utilizator, `facts`), Inspecția (stare, programare, cine o face + `assign_state`, pregătită de, fișa, nr. fișei, completarea pe telefon N din M
  răspunsuri + poze la `lucru`, instrucțiunile), Contact, Acte (cu încărcare), Locația de pe telefon sau adresa pe hartă (`InspLocMap`),
  Fotografiile trimise până atunci, Istoric. Bara de acțiuni (realocare, link public, ștergere fișă / inspecție, simulare) rămâne aceeași.
- **Locația inspecției (GPS de pe telefon)** (migrația 0040 `inspections.gps_lat/gps_lng/gps_acc/gps_at/gps_src`, separată de `lat/lng` =
  adresa geocodată la pregătire): la deschiderea fișei pe telefon (`Form`) se ia o poziție GPS (`gpsFix` în `src/components/mobile/LocPick.tsx`,
  `enableHighAccuracy`, 15 s) în ciorna `draft.loc` (`{lat, lng, acc, at, src: gps|manual}`); pe ultimul ecran, înainte de semnătură (`Sign`),
  cardul „Locația inspecției” (`LocPick`): hartă Leaflet cu pinul auriu tras pe imobil (→ `src = manual`), cercul de precizie, punctul albastru =
  telefonul acum, „Folosește / Ia din nou GPS-ul”, „Pune pinul pe adresă”, distanța față de adresa din pregătire. `loc` pleacă cu `progress` și
  `finish` → `gpsOf()` în `insp.ts` (doar puncte din România, 6 zecimale) → coloanele `gps_*`; „Simulează” pune un punct lângă adresă;
  „Șterge fișa” le golește (copie în `insp_sheets.snapshot.gps`). Fișa web: secțiunea „Locația inspecției” înainte de Semnături
  (`InspLocMap` în `src/components/InspLocMap.tsx`, hartă mică neinteractivă `.inLocMap` cu pinul `.inLocPin`, cercul de precizie și punctul
  adresei; `.inLocFacts`: coordonate, sursă ± precizie, ora, distanța față de adresă, linkuri Google Maps / Analiză amplasament; intră în PDF).
  API-ul de integrare: `location: {lat, lng, accuracy_m, at, source}` sau `null`. Fișa publică nu o arată.
- **Poza de profil a fișei** (migrația 0027 `inspections.cover_file_id`): `coverPhoto()` în `insp-shared.ts` = cea aleasă, altfel prima de la
  exterior, altfel prima; sus în rezumatul fișei web (`.inCover`); se alege din Fotografii cu „Alege ca profil” (`InspCoverPick`, acțiunea `cover`).
- **Link public** (`InspShare` în bara fișei, doar cine a pregătit-o / super-admin; acțiunea `share` `{on}` → `share_token` aleator, `share_at`;
  `on: false` îl șterge și linkul moare): pagina publică `/fisa/<token>` (`src/app/fisa/[token]/page.tsx`, fără cont, `noindex`, OG cu poza de profil;
  **doar brandingul firmei de evaluare** — logo, nume, autorizație în bara de sus, subsol, titlu, iconița filei; fără logo / nume UVALO, nici în OG/Twitter):
  poza de profil mare, firma (logo), datele bunului, răspunsurile (fără întrebările despre persoane — `PRIVATE_Q`), încăperile cu finisaje,
  constatările, fotografiile pe categorii. Fără contact, telefon, acte, semnătură, istoric. Compactă (stiluri `.fs*`, 13 px), bara de secțiuni
  lipicioasă (`.fsNav`), încăperile ca tabel, galeria pe tot ecranul (`FsGallery` în `src/components/FsGallery.tsx`: săgeți, taste, swipe),
  „Vezi pe hartă” (Google Maps) și „Descarcă PDF” (`FsPrint` → `/api/fisa/<token>/pdf`, fișier PDF făcut pe server, vezi `insp-pdf.ts`). Pozele și
  logo-ul prin `/api/fisa/<token>/<fileId|logo>` (doar `kind = photo` ale inspecției). `sharedInspection()` în `insp.ts`. Confidențialitatea (secțiunea 6) pomenește linkul.
- Fișiere: bucket R2 privat **`uvalo-inspectii`**, binding `FILES` în `wrangler.jsonc` (`getFiles()` în `db.ts`). Încărcare `POST /api/inspectii/files`
  (multipart: id, kind cf|releveu|doc|photo|signature, file; ≤ 15 MB; cheie `insp/<inspecție>/<id>.<ext>`), servire `GET /api/inspectii/file/<id>`
  (doar proprietarul, cel care face inspecția, super-adminii), `DELETE` la fel. Formularul urcă CF-ul citit și releveul după salvare; fișa are
  „Adaugă extras CF / releveu / alt document” și, în test, „Adaugă fotografii (test)”. Confidențialitatea (secțiunea 6) spune că doar actele
  atașate la o inspecție se păstrează.

### Aplicația de telefon (PWA, `inspectii.uvalo.ro`)

- Numele propus la instalare = **„UVALO”** (manifest `name` / `short_name`, `appleWebApp.title` și titlul paginii `/m`).
- `worker.ts`: pe `INSP_HOSTS` (implicit `inspectii.uvalo.ro`) `/` → pagina `/m` (cu query), `/sw.js` → `/api/m/sw`, `/manifest.webmanifest` →
  `/api/m/manifest`; trec `/api/`, `/_next/`, iconițele și logo-urile; orice altă cale → 302 la `/`. Linkul din web: `inspUrl()` (var `INSP_URL`).
  Domeniul trebuie adăugat ca custom domain pe workerul `tools`. Cookie-ul `vf_tools` e host-only: telefonul are sesiunea lui.
- `src/app/m/page.tsx` → `src/components/mobile/MobileApp.tsx` (UI după canvasul aplicației mobile, clase `.mb*` în `globals.css`): autentificare cu
  codul din email (ca platforma: `/api/auth/request|verify`) sau cu codul / QR-ul de pe web (`POST /api/m/pair` → `usePairCode` + `createSession`);
  `POST /api/m/device` înregistrează telefonul; `GET /api/m/state` = utilizatorul + inspecțiile atribuite lui (`myAssigned`); `GET /api/m/insp/<id>`.
- Ecrane: Acasă (următoarea, statistici, filtre), detaliu (navigație, contact, acte), fișa pe secțiuni + Constatări, Încăperi, Fotografii pe
  încăperi, Semnătură → finalizare; meniu jos Acasă / De trimis / Contul meu. Butonul Înapoi al telefonului e prins înaintea routerului Next
  (`popstate` în captură, starea `mbv`), altfel pagina se reîncarcă. Înapoi din fișă = `history.back()` (nu împinge o intrare nouă — altfel bucla
  fișă ↔ detaliu), „‹” din detaliu = Acasă (înlocuiește intrarea), iar după „Inspecție nouă” intrarea ecranului nou e înlocuită cu Acasă. În fișă, chip-ul secțiunii curente se derulează singur în vedere (`secsRef`).
- Offline: ciorna în `localStorage` `insp-draft-<id>` (trimisă ca `progress` la 4 s), pozele (micșorate 2000 px) și finalizările în IndexedDB
  `uvalo-insp` (`store.ts`, `flush()` la revenirea rețelei și la 30 s).
- **Pornire rapidă** (măsurat cu latență 300 ms: prima deschidere ~2,2 s, următoarele ~0,1 s): service worker-ul (`uvalo-insp-v5`; versiunea crește ca să se golească memoria veche după schimbări vizibile) servește
  pagina din memorie (stale-while-revalidate) și o reîmprospătează în fundal împreună cu scripturile ei (le adaugă în cache înainte de a
  înlocui pagina, ca după un deploy să nu lipsească nimic); `/_next/static/` = cache-first. Răspunsul `/api/m/state` se păstrează în
  `localStorage` `insp-state` → aplicația apare imediat, apoi se actualizează (golit la 401, fără acces, „Ieși din cont”). Detaliul unei
  inspecții se arată din `insp-<id>` și se reîmprospătează după; la 2,5 s după pornire se descarcă în fundal detaliile primelor 15 inspecții
  active. `/api/m/device` se cheamă după listă, nu în paralel.
- **Aplicația instalată pornește conectată** (manifest cu token): pe iPhone, aplicația adăugată pe ecranul principal are cookie-urile ei, separate de Safari,
  deci după conectarea prin QR în Safari se deschidea neconectată (feedback utilizator, nov. 2026). `/api/m/manifest` e cerut cu cookie-ul sesiunii
  (`<link rel="manifest" crossorigin="use-credentials">` randat în `src/app/m/page.tsx`, nu prin `metadata.manifest`) și, pentru cine e conectat, pune
  `start_url = /?pair=<installToken>&u=<uid>&auto=1` (`installToken` în `insp.ts`: rând `t:` în `insp_pair_codes`, 3 zile, o singură folosire, fără să
  șteargă celelalte coduri; `Cache-Control: private, no-store`); neconectat → `start_url: /`. În `MobileApp`, `auto=1` = tokenul se încearcă în liniște:
  consumat / expirat → fără eroare, ecranul de autentificare sau starea salvată (offline nu se încearcă). Pe web, codul QR se poate cere oricând:
  **Inspecții → Setări → „Conectează telefonul”** (`InspSettings` cu `appUrl` + `phones`, deschide `InstallModal` din `HdPhone.tsx`).
- Instalare după dispozitiv (`InstallHint.tsx`): iPhone Safari → Partajează → „Adaugă pe ecranul principal” (balon cu săgeată spre bara Safari);
  iPhone în alt browser → „Deschide în Safari” (`x-safari-https://…`, nu merge peste tot) + „Copiază linkul”; Android → `beforeinstallprompt`
  sau meniul ⋮; Android în aplicații (Instagram, WhatsApp…) → `intent://…package=com.android.chrome`; calculator → QR. Ascuns 3 zile la ×.
- **Acasă pe telefon**: în hero, cardurile de perioadă Toate / Azi / Săpt. asta / De programat (`scope`; „Toate” selectat la fiecare deschidere
  a aplicației, starea ține cât e deschisă); lista derulantă filtrează doar starea telefonului (`mstat`: Completări = retrimisă cu `redo_note`,
  În lucru = începută, De făcut = programată, De programat, Finalizate), iar cu „Toate stările” lista e grupată pe stări (`MSTAT_ORDER`),
  comutatorul Listă / Hartă / Calendar (`localStorage` `insp-view`) și „+”. Harta: Leaflet de pe cdnjs + OSM, pini numerotați pe culoarea stării,
  punctul albastru = telefonul, atingerea unui pin dă cardul inspecției (fără listă sub hartă; `.mbMapBox` cu `isolation: isolate`,
  altfel straturile Leaflet trec peste meniul de jos). Calendarul: săptămâna (‹ ›, Azi), punctele = inspecții pe zi, agenda
  zilei alese și „De programat” cu buton.
- **Tragere în jos = reîncărcare** (Acasă, De trimis, Contul meu, detaliul inspecției): evenimente touch pe `window` când pagina e sus
  (nu pe hartă, semnătură, foaia de programare, câmpuri), prag 64 px → `refresh()` = trimite coada, `load()`, reîncarcă inspecția deschisă;
  tot ecranul (`.mbPage`) coboară cu degetul, iar în spațiul de sus apare indicatorul `.mbPull`. `overscroll-behavior-y: none` ca să nu se suprapună cu reîncărcarea browserului.
- **Fotografii** pe telefon: „Fotografiază” (camera, o poză) și „Din galerie” (alegere multiplă din telefon); pozele merg la categoria aleasă
  (lista „Pozele noi merg la” sau atingerea titlului unei categorii, marcată cu auriu; în fiecare categorie căsuța cameră / galerie). Din galerie, ora și
  locul se iau din EXIF (`readExif` în `store.ts`: DateTimeOriginal + GPS), altfel data fișierului și fără loc; `addPhotos` le pune în coadă și trimite o dată.
  Butoanele cameră / galerie = două iconițe mici lângă titlul categoriei (`.mbPhHead`). Fiecare grup e selectabil (atingere oriunde pe el,
  bulina `.mbPhRadio`) → acolo merg pozele noi; o categorie fără poze se alege din lista de jos, apare ca grup gol selectat și se derulează în vedere.
  „Am terminat” (`.mbDone`, în bara de sus) închide ecranul pozelor.
- **Bara de jos** (`.mbFoot`) e `position: fixed` (pe iPhone `sticky` rămânea în mijlocul ecranului): înălțimea ei e măsurată (ResizeObserver în
  `MobileApp`) în `--foot-h`, iar `.mbBody:has(~ .mbFoot)` lasă loc dedesubt. În fișă, bara are **„←”** (secțiunea anterioară; din prima → detaliu)
  și **„Secțiunea următoare”**, dezactivată cât timp în secțiunea curentă sunt întrebări obligatorii necompletate („Mai ai N întrebări
  obligatorii”; obligatorii = cele care nu sunt `isOptional`).
- **Finisajele pe încăperi sunt o opțiune a fișei** (`Template.rooms`, implicit oprită, și la fișele UVALO; bifa „Finisaje pe încăperi” în editorul
  de fișe `InspTemplates`): oprită → pe telefon dispar cardul „Finisaje încăperi” (și ecranul încăperilor cu „Preia din RLV”) și condiția la
  finalizare; în fișa web și în cea publică tabelul încăperilor are doar numele și suprafața (finisajele apar dacă opțiunea e pornită sau au fost
  completate înainte). Ce urmează despre finisaje se aplică doar cu opțiunea pornită.
- **Cardurile obligatorii din fișă** (`Tiles`, `.mbTile`, verzi cu ✓ când sunt gata): „Finisaje încăperi” (N din M; o încăpere e gata când are
  pardoseală, pereți, plafon și stare — `roomDone` în `insp-shared.ts`), „Fotografii” (N încărcate), „Semnătură” (semnată). „Finalizează și trimite”
  cere toate trei. Semnătura se păstrează în ciornă (`draft.sig` dataURL + `draft.signer`) cât se mai completează fișa; „Șterge” o scoate.
  Fără încăperi din releveu (și nu e teren) → încăperile standard `STANDARD_ROOMS` (Bucătărie, Băi (spații umede), Dormitoare, Living, Alte
  dependințe; `std: true`, la poze cu numele lor). **„Preia din RLV”** sus pe ecranul încăperilor: releveul atașat sau fotografiat / ales pe telefon
  → `POST /api/inspectii/rlv` (multipart `id` + `fileId` sau `file`; Claude cu structured output → `{rooms: [{n, a}]}`; fișierul nou se atașează ca
  `releveu`; limita = `aiLimitError(..., "plan")`, eveniment `inspectii`/`ai_rlv`) → încăperile de acum se șterg și se creează cele din releveu. Mutare între categorii: ține apăsat ~0,35 s pe o poză și
  trage-o peste altă categorie (cât tragi apar toate categoriile) → `movePhoto`: în coadă se schimbă `room`, cele trimise prin
  `PATCH /api/inspectii/file/<id>` `{room}` (`moveFile` în `insp.ts`); categoria în care a căzut devine cea selectată.
  Fișierele alese se citesc imediat în copii proprii (pe iPhone, după ce câmpul se schimbă, ele pot deveni ilizibile), câmpul se golește după.
  Bara de progres `.mbUp` sus („Se pregătesc / Se trimit fotografiile · N din M”) din evenimentul `insp-upload` (`progress()` în `store.ts`);
  „×” pe fiecare poză (`deletePhoto`): cea de pe telefon iese din coadă, cea trimisă se șterge de pe server (`DELETE /api/inspectii/file/<id>`).
  `flush()` rulează o singură dată simultan (altfel o poză s-ar trimite de două ori), ce se adaugă între timp intră în rularea următoare.
- **Actele în timpul fișei** (`src/components/mobile/DocViewer.tsx`, în `Form` și `Rooms`): buton rotund mic, flotant deasupra barei de jos
  (`.mbDocFab`, cu numărul actelor; apare doar dacă inspecția are CF / releveu / documente), deschide actele **peste fișă** (`.mbDocView`, fără să
  schimbe ecranul, fișa rămâne unde era): chip-uri pentru alegerea actului, zoom − / + (100–300%) sau atingere dublă, „×” sau același buton (acum
  auriu, „Înapoi la fișă”) închide. Imaginile ca atare; PDF-urile desenate pagină cu pagină cu pdf.js-ul add-in-ului Word (`/word/lib/pdfjs/`,
  importat ca modul cu URL absolut; `worker.ts` îl lasă să treacă pe `INSP_HOSTS`). Fiecare fișier e descărcat o dată (tipul din răspuns, nu din
  nume) și ținut în memorie cât e deschisă fișa; fără rețea → mesaj. „Deschide separat” = fișierul într-o filă nouă.
- **Detaliul inspecției** pe telefon (`Detail`): hartă mică (`MiniMap`, Leaflet fără interacțiune; **atingerea o mărește** la 70svh (`.mbMini.big`),
  mobilă și cu zoom, cu „Centrează”, bara de prindere `.mbMiniGrip` jos (liniuța; harta urmează degetul, tragere în sus > 60 px sau atingere
  = restrânge) și comutatorul **Hartă / Satelit** (`.mbMiniBase`, Esri World Imagery + străzi și localități,
  alegerea în `localStorage` `insp-base`); harta mărită nu declanșează tragerea-în-jos; **„Vezi în localizator”** (pastila portocalie pe hartă,
  `.mbMiniBtn.loc`) doar când numărul cadastral e găsit în planul localizatorului (`GET /api/m/inplan?nr=&uat=&lat=&lng=` → `{found: {key, nr}}`:
  UAT-ul după nume, apoi planurile care cuprind poziția; ținut în memorie per inspecție) → tab-ul Localizator pe parcelă (prima deschidere
  `#key-nr` în adresa cadrului, altfel `postMessage({uvLoc: "show"})` → `loadUat` + `show`, fără ca GPS-ul să mai mute harta) și pastila
  **„‹ Înapoi la fișă”** sus (`.mbLocBack`, `locFrom`; dispare la ieșirea din tab); navigația = butoanele Google Maps / Waze), statut + tip,
  Google Maps / Waze, programarea, contactul (Sună / SMS), „Proprietatea” (doar câmpurile completate: tip, cad., CF, UAT, județ, suprafețe din
  acte, încăperi, cine a pregătit / cine face), încăperile din releveu, actele încărcate (doar dacă există), fotografiile trimise, notele, fișa.
- **Notificări** (clopoțelul de lângă avatar, pe Acasă; avatarul → Contul meu): „De făcut” = inspecțiile mele de azi și mâine neîncepute
  (calculate în aplicație) + „Activitate” = `phoneNotifs` (`insp_log` pe inspecțiile atribuite mie sau ale mele, făcute de alții, 30 de zile,
  în `/api/m/state` ca `notifs`). Necitite = după `localStorage` `insp-notif-seen` (`{at, keys}`), marcate la ieșirea din ecran.
- **Retrimite pe telefon** (fișa web a unei inspecții finalizate / predate, doar cine a pregătit-o sau super-admin): nota „ce trebuie completat”
  → acțiunea `reopen`: stare `lucru`, `finished_at` / `signed_at` golite, `redo_note` + `redo_at` (migrația 0026); răspunsurile, pozele și actele rămân;
  jurnalul „Retrimisă pe telefon pentru completare: …” trimite notificare celui care o face. Pe telefon cardul „De completat” (detaliu și fișă);
  la noua finalizare (semnătură din nou) nota se golește, jurnal „Completată și semnată din nou”. Pe web, nota apare sus, iar răspunsurile se văd și în lucru.
  La retrimitere, pe web se alege „Semnătura salvată rămâne” (implicit, dacă există) sau „Se semnează din nou” (`keep_sig`; migrația 0028:
  `redo_keep_sig`, `redo_prev_at` = data la care fusese completată). Pe telefon, detaliul arată „Întoarsă pentru completări”: completată pe
  data / ora, motivul, semnătura; butonul devine „Modifică fișa” (și pe cardul de sus). Cu semnătura păstrată (`keptSig`), cardul „Semnătură”
  e verde „păstrată”, ecranul de semnare arată semnătura salvată (cu „Ia totuși o semnătură nouă”) și „Finalizează” merge fără semnătură nouă;
  serverul păstrează `signed_at` / `signed_name` (`new_sig: false`), jurnal „Completată pe telefon (semnătura lui X păstrată)”.
- **Cardul de sus pe Acasă (telefon)**: următoarea inspecție programată neîncepută (`plan`, cât timp nu i-a trecut intervalul; „ACUM” în interval);
  fără ea, cea mai urgentă cu completări (retrimisă, cea mai veche întâi; eticheta roșie „DE COMPLETAT”, motivul sub adresă), apoi una în lucru.
  Altă zi decât azi → în căsuță ziua și luna. În listă și în agenda calendarului, ora inspecțiilor finalizate e verde (`.mbDay.done`, `.mbSlotT.done`).
  **Data inspecției = momentul finalizării** (`whenOf()`): la cele finalizate `finished_at`, la cele întoarse pentru completări `redo_prev_at`,
  altfel programarea; folosită în listă („Făcută …”), în cardurile Azi / Săpt. asta și în calendar. Detaliul arată „Data inspecției” în
  Proprietatea și „Inspecție făcută pe … la …”; încăperile NU mai apar în detaliu (doar în fișă).
  La o inspecție întoarsă și trimisă din nou, `finished_at` rămâne **data primei finalizări** (`redo_prev_at`).
- **Navigarea pe telefon**: meniul de jos (`.mbNav`, bară închisă **fixată jos**, pe toată lățimea, colțurile de sus rotunjite; sub butoane doar
  `max(6px, safe-area − 14px)`, ca etichetele să nu atingă bara iPhone-ului; activul = iconiță + text portocalii `#F29A2E`, fără linie) = **Inspecții** (ecranul de start, intern `home`) /
  **Localizator** în mijloc (doar semnul de locație, cerc portocaliu ridicat, `.mbNavLoc`) / **Colaborări**. **Contul meu nu mai e în meniu**: se
  deschide din avatarul de sus (Acasă și antetul Colaborărilor, `.mbHeadMe`), ca ecran cu „‹ Înapoi”. Acasă arată doar inspecțiile nefinalizate (filtrul: „Toate” +
  Completări / În lucru / De făcut / De programat, fără Finalizate); finalizatele (ultimele 90 de zile, `myAssigned`) sunt în Contul meu,
  „Inspecții finalizate”. „De trimis” nu mai e în meniu: iconița cu săgeată și numărul apare lângă clopoțel doar când există fișe / poze
  netrimise (`.mbQueueBtn` → ecranul coadă). Tab-ul Colaborări (`Collab`) arată deocamdată „În curând”; `phoneCollab()`
  în `insp.ts` („Fac pentru alții” = eu o fac, a pregătit-o altcineva; „Alții pentru mine” = am pregătit-o eu, o face altcineva), în
  `/api/m/state` ca `collab`. Detaliul nu are „Începe fișa” când inspecția nu e a mea de făcut.
  Cardurile obligatorii din fișă (`.mbTile`) sunt compacte: iconiță mică în stânga, titlul și starea pe două rânduri. Și cardul de sus
  (`.mbNext`) e compact: căsuța 44 px (ora; în altă zi „16 oct” deasupra orei), adresa pe max. 2 rânduri, nota pe un rând, butoane de 34 px.
  Fără nimic de arătat: doar „Nicio inspecție programată”, centrat, estompat, fără buton (inspecția nouă se adaugă din „+”).
- **Notificări push** (Web Push; pe iPhone doar cu aplicația instalată, iOS 16.4+): `src/lib/webpush.ts` = cheile VAPID făcute la prima folosire
  și ținute în `app_settings` „vapid”, criptare aes128gcm (RFC 8291) + semnătură ES256, totul cu WebCrypto (fără bibliotecă). Abonările în
  `insp_push` (migrația 0025; 404/410 de la serviciul de push → abonare ștearsă), `/api/m/push` (GET cheia, POST `{sub}` / `{action: test}`, DELETE).
  **Forma notificării** (`notifyLog`): titlul = felul evenimentului („Inspecție nouă alocată”, „Solicitare de inspecție”, „Inspecție realocată”,
  „Inspecție întoarsă în lucru”, „Fișă de inspecție ștearsă”, „Inspecție ștearsă”, „Inspecție programată”, „Solicitare acceptată / refuzată”,
  „Inspecție începută / finalizată / predată”, „Document adăugat”, altfel „Inspecție actualizată”); corpul = tipul bunului · adresa, apoi mesajul
  pentru evaluator când există (`notes` / instrucțiunile la alocare, nota „ce trebuie completat”, motivul ștergerii / refuzului, data programării,
  de la cine). Memento-urile din cron au și ele tipul bunului.
  Se trimit: (1) din `logIt()` în `insp.ts`, ce face cineva pe o inspecție ajunge la ceilalți implicați (cine a pregătit-o / cine o face; o acțiune
  făcută de pe web — alt host decât `INSP_HOSTS` — ajunge și la telefonul propriu dacă ești cel care face inspecția, ex. retrimiterea; nu pozele, nu
  simulările; „Inspecție nouă pentru tine” la atribuire); (2) din program: `wrangler.jsonc` „triggers” la 15 minute → `worker.ts` `scheduled` →
  `/api/m/cron` cu cheia din `app_settings` „cron_key” (făcută la prima rulare): cu o oră înainte de fiecare inspecție programată și la 7:00 (ora
  României) „Azi ai N inspecții”; o singură dată fiecare (`insp_push_sent`). Service worker-ul arată notificarea și, la atingere, deschide
  `/?open=<id>` (aplicația deschide detaliul). Cardul „Notificări pe telefon” (`PushCard`) în Notificări și în Contul meu: pornește / test / oprește.
- **Programare de pe telefon**: foaia `ScheduleSheet` (Azi / Mâine / Poimâine, zi, oră, durată 30 min–2 h) din calendar și din detaliul
  inspecției (cardul „Programare”, doar la stările prog / plan) → `POST /api/inspectii {action: schedule, scheduled_at, duration_min}`.
- **Inspecție nouă de pe telefon** (`+ Inspecție nouă` pe Acasă → ecranul `NewInsp`): „Sunt la proprietate” = GPS + adresa din
  `GET /api/m/where` (`reverseGeocode` în `gmaps.ts`, fără cheie Google rămân coordonatele), tipul bunului (alege fișa potrivită), nr. cad., CF,
  contact, „Acum, sunt acolo” (programată la ora curentă, deschide fișa), „O programez acum” (zi și oră) sau **„Programez ulterior”** (fără dată →
  starea „De programat”). Tipul bunului e obligatoriu și vine primul (doar tipurile cu fișă, `typesOf`); fișele apar abia după alegerea tipului,
  ca listă de carduri (`.mbTplPick`): ale tipului + cele pentru orice imobil, prima preselectată. `POST /api/m/new` → `saveInspection` cu `assignee_kind = me`,
  istoricul „Creată pe telefon”, eveniment `phone_new`. Cere rețea. „Nr. cadastral (util pentru localizatorul cadastral)” (și pe web). **Jos: „Vizibil în
  radar” Nu / Da / Doar colaboratori** (migrația 0043 `inspections.radar` = `no|yes|collab`, implicit `yes`; și în formularul web, secțiunea 4;
  `readInput` / `saveInspection` îl scriu doar când e trimis). Radarul arată doar `yes`; `collab` rămâne ascuns până definim colaboratorii.
- **Editează / Șterge pe telefon** (detaliul, sub cardul fișei, `.mbOwnActs`): doar la inspecțiile **adăugate de mine** (`created_by = eu`, nu în
  doar citire); cele primite de la o firmă / colaborare nu au butoanele. „Editează” (doar nefinalizate) = același formular `NewInsp` cu `edit`
  (view `{v: edit, id}`) → `POST /api/m/edit` → `phoneEdit` în `insp.ts` (adresa, tipul și fișa — doar cât nu e începută, nr. cad., CF, contactul,
  programarea, notele, radarul; cine o face rămâne; jurnal „Modificată pe telefon”, eveniment `phone_edit`). „Șterge” = acțiunea `delete` din
  `/api/inspectii` (confirmare, mai apăsată la cele finalizate).
- **Localizatorul în aplicație** (tab-ul din mijloc, `LocTab` în `MobileApp.tsx`; `/api/m/state` dă `locOn` = modulul `localizare`, altfel
  „Nu este în planul contului tău”): un iframe pe **aceeași pagină ca pe web**, `/localizare?app=1&t=<safe-area sus>&b=<spațiul meniului>`
  (`worker.ts` lasă `/localizare` pe `INSP_HOSTS`; sesiunea e a telefonului), montat la prima deschidere și doar ascuns la schimbarea tab-ului
  (harta își păstrează locul). Ruta (`src/app/localizare/route.ts`, `inApp`) pune `APP_HEAD` + `appScript(origin())` din `src/lib/locator-app.ts` în
  locul PWA-ului propriu, `presence.js` și `feedback.js`; 401 / mentenanță → mesaj în cadru, fără redirecționare. Modul aplicație: harta pe tot
  ecranul (sub meniul plutitor), **lupa plutitoare** în dreapta jos (`.uvFind`, deasupra fișei când e pe jumătate, ascunsă cu fișa pe tot
  ecranul) care deschide formularul localizatorului (`#f`: nr. cadastral / topo cu UAT, adresă / coordonate / Stereo 70) ca **panou de jos**
  (`body.uvSearch`, liniuța `.uvFindGrip`: tragere în jos = închide; ordinea de sus în jos: titlul, felul căutării, sugestiile / erorile, câmpurile cu inputul ultimul și
  „Caută” dedesubt, la îndemâna degetului; deasupra tastaturii: aplicația măsoară tastatura cu `visualViewport` și o
  trimite cadrului — `postMessage({uvLoc: "kb", px})` → `--uvkb`), butoanele hărții (zoom, încadrare, locația mea, `.mctl`) **într-o coloană deasupra lupei**, în dreapta jos (o urmează deasupra
  fișei pe jumătate, ascunse cu fișa pe tot ecranul / căutarea), **Straturi** sus în dreapta; bara GPS jos lasă loc lupei, iar pastila „Vezi fișa ↑”
  urcă deasupra ei (`--gpsh`); **fișa parcelei** (`#out` + nota + descărcările, mutate în `.uvSheet`) urcă de jos când `#out` primește un rezultat
  (MutationObserver): jumătate de ecran (`uvPeek`), tot ecranul (`uvFull`) sau închisă, trasă de liniuța `.uvGrip` (atingerea comută); închisă cu
  rezultat → pastila „Vezi fișa ↑” (`.uvOpen`); **cât e deschis orice panou peste hartă — fișa, căutarea sau o fereastră a localizatorului (`dialog[open]`: grila, fără plan) — meniul
  aplicației se ascunde** (`sync()` în cadru → `postMessage({uvLoc: "sheet", state: on|off})` → `locSheet` în `MobileApp`; în cadru `--uvb` trece de la `b` la `s` = doar zona de jos a telefonului); iframe-ul are `width/height: 1px` +
  `min-*: 100%` (iPhone mărește altfel cadrul după conținut și harta / fișa ies din ecran), iar nimic din fișă nu e mai lat decât ecranul; la deschidere parcela se reîncadrează în zona liberă (`fitFree`, stratul `sel`). **La deschidere pornește singur „Locația mea”** (`gpsStart()` fără busolă — pe iPhone ea cere o atingere,
  butonul de pe hartă o pornește): punctul GPS cu cercul de precizie, planul localității încărcat, harta pe loc, parcelele din rază evidențiate și
  lista lor în fișă (parcela pe care stai prima), bara GPS „Ești pe parcela …”; nu și cu un link spre o parcelă (`#uat-nr`). Căutarea oprește
  urmărirea GPS (`gpsFollow = false`), ca harta să nu fie trasă înapoi la tine. **Fără analiza amplasamentului în aplicație** (`.ampBtn`, `#npAmp` ascunse). Alte linkuri spre
  restul platformei se deschid pe `APP_URL`, în browser. În afara planurilor (`.outArea`, `outAreaMsg()` în `index.html`: „în afara zonei acoperite… doar în județul X”, fără
  lista UAT-urilor, și pe web) aplicația nu deschide fișa: doar notificarea sus, 5 s; bara GPS spune la fel. Eveniment `localizare`/`page` cu `{app:1}`. Service
  worker-ul aplicației (`uvalo-insp-v7`) servește din memorie doar navigarea spre `/`, nu și pe cea din iframe. Containerul tab-ului = `.mbLocTab` (NU `.mbLoc`: aceea e cardul „Locația inspecției” din ecranul de semnătură; când purtau același nume, cardul acoperea tot ecranul și semnătura / „Finalizează” nu se mai vedeau). Cheia Google Maps trebuie să
  accepte și referrer-ul `inspectii.uvalo.ro/*` pentru hărțile Google din localizator.
- **Radar colegi** (prima fază: **doar super-adminii**, `user.super` din `/api/m/state`; design în canvasul „Radar colegi UVALO”): pornește **din
  detaliul unei inspecții a mele neefectuate** (`Detail`: cardul compact `RadarBanner` — un buton întreg, înalt cât mini-radarul de 40 px, „Scanează după colegi · TEST” + „›”, doar dacă eu o fac,
  nu e finalizată / solicitare în așteptare și are coordonate; **nu mai e pe Acasă și nu folosește GPS-ul telefonului**) → ecranul `Radar`
  (`src/components/mobile/Radar.tsx`, view `{v: radar, id}`, ecran întreg închis, stiluri `.mbRd*`; `.mbRadar` e `position: fixed` peste tot ecranul
  cu derulare doar verticală — pe iPhone `100svh` lăsa jos fundalul deschis — iar fasciculul rotit stă în cercul `.rot` cu `overflow: hidden`, altfel pătratul
  lui rotit lățea pagina și se putea trage lateral): **centrul = inspecția mea** (punctul albastru
  cu eticheta „Tu · 15:00”), **ziua = ziua ei** (chip fix „Azi, 15:00”; neprogramată → Azi / Mâine), chip-uri 5 / 10 / 25 km, discul cu inelele
  etichetate (km/3, 2km/3, km), fasciculul auriu la 3 s (`rdSweep`), punctele colegilor (`.blip`, azimut + distanță față de inspecția mea, scalate
  la rază; se aprind cu `rdBlip` când trece fasciculul — întârzierea = azimut/360 × 3 s), rezumatul și foaia de jos cu cardurile (nume, tip ·
  zonă · oră, „N km de inspecția ta de la HH:MM”). Atingerea unui punct / card → ecranul colegului: „Inspecția lui” / „Inspecția ta” (adresa mea,
  distanța), mesaj propus (numele cu `given()`: primul prenume + numele de familie, din numele scris ca în Tablou — „Stan Claudiu Bogdan” → „Claudiu Stan”, majusculele → „Claudiu”; programată: „am și eu o inspecție azi la …, la N km de a ta”; neprogramată: „o pot face pe a mea tot atunci”), Sună
  (`tel:`), Trimite SMS (`sms:?body=`) sau email, WhatsApp (`wa.me`). Fără colegi: „Caută în 10 / 25 km”. Rescanează la fiecare schimbare și la
  60 s. `GET /api/m/radar?insp=<id>&km=&day=` (403 pentru non-super-admini; 404 dacă inspecția nu e a mea de făcut sau e finalizată; fără
  coordonate → eroare): centrul și ziua din inspecție (`day` doar pentru cea neprogramată), inspecțiile `plan` / `lucru` ale **altor** utilizatori
  activi din acea zi (`scheduled_at LIKE 'YYYY-MM-DD%'`) **care nu s-au terminat încă** (început + durată > acum, ora României — cele trecute și
  neînchise nu apar) + cele **neprogramate** (`prog`, fără dată: pe radar „—”, în listă „neprogramată”, mesaj propus potrivit), în caseta apoi în raza cerută (`found`: nume, telefon, email, legitimație, birou,
  `prop_type`, `zone` = `uat` sau localitatea din adresă — **nu adresa**, `lat`/`lng` rotunjite la 3 zecimale ≈ 100 m, `dist_m` față de inspecția
  mea) + `anchor` (inspecția mea). Eveniment `inspectii`/`radar` (țintă = inspecția) `{km, day, n}`. Urmează: deschiderea pentru toți (cu opțiunea
  „apar pe radar”), notificare când apare un coleg, mesaj prin Colaborări în loc de SMS.
- **Contul meu** pe telefon: poza contului (`/api/avatar/<id>`), legitimația, județul, biroul (cu logo, `user.org` din `/api/m/state`);
  activitatea (`phoneInfo`: luna asta, total, timp mediu, fotografii, ultima trimisă); telefonul acesta (instalată sau în browser, conectat din,
  permisiuni cameră / locație cu buton, spațiul folosit, „Golește memoria aplicației” = cache-ul detaliilor și al SW, nu ciornele și coada);
  sincronizarea (`localStorage` `insp-sync` = ultima trimitere completă, de trimis, rețea); „Ieși din cont” și „Deconectează telefonul”
  (`DELETE /api/m/device` → `disconnectPhone`: scos din lista de pe web + sesiunea închisă, datele locale șterse).

### PLANIFICAT (neimplementat, 5 nov 2026): inspecție cu mai multe bunuri la aceeași adresă

- Mockup = canvasul „UVALO — Inspecție cu mai multe bunuri” (https://claude.ai/artifact/8VbQZXh2wVMjJ3Q2Cxv4fH): telefon M1–M6 (detaliu cu
  lista bunurilor, fișa cu chip-urile Comun / 1 / 2 / 3, fișa unui bun, poze comune + pe bun, finalizare cu bunuri gata / în lucru, inspecție
  nouă cu „+ Adaugă un bun”) și web W1–W5 (pregătire cu secțiunea Bunuri din CF-ul citit, lista + hartă cu chip-uri, calendar cu slot cât suma
  bunurilor, pagina inspecției cu file pe bunuri și PDF pe bun / toate, editorul de fișe cu grup „Comun”). Utilizatorul a aprobat planul; se face când spune.
- **Principiu**: o inspecție = o vizită cu N bunuri **doar la aceeași adresă** (altă adresă = altă inspecție). Comun, o singură dată: adresa /
  amplasament, acces, utilități în zonă, imobil, contact, programare, acte, locația GPS, persoana prezentă și semnăturile. Pe bun: tip, fișă,
  răspunsuri, încăperi, poze, constatări, **număr de fișă propriu** (FI-2026-0041, 0042…), stare proprie. Finalizare parțială permisă: inspecția
  rămâne `lucru` până sunt gata toate bunurile; lista arată „În lucru · 2 din 3”.
- **Comutator per utilizator, de la început** (utilizatorul vrea să bifeze el cine o are, ca mai târziu să o lege de planuri): refolosește
  `modmode.ts` → `app_settings` `multibun_mode` = `{mode, users}`; panou nou în Admin → Instrumente → Inspecții cu `CollabAdmin`
  (endpoint `/api/admin/multibun`); `c.multi` în `contextOf()` (modul + modulul Inspecții); `/api/m/state` dă `multi`. Cu `c.multi` fals nimic nu
  se schimbă. Dreptul se verifică **la creare** (formular web, `/api/m/new`, `/api/inspectii`; 403 pentru > 1 bun fără drept), **nu** la
  vizualizare / completare: un coleg sau colaborator fără drept face inspecția primită. Cheia API v1: dreptul de la cine a creat cheia (etapă
  ulterioară). La planuri: planurile primesc `features` (ex. `multibun`); modul `on` = permis dacă planul firmei are funcția; `users` rămâne
  ca excepții manuale. Fără migrare de date.
- **Date (migrația 0044)**: `insp_items` (inspecția, poziție, `prop_type`, fișa instantaneu + versiune, cad, CF, suprafețe, încăperi, răspunsuri,
  finisaje, constatări, `sheet_no` / `sheet_at`, stare, `cover_file_id`, `ext_ref`, `deleted_at`); `insp_files.item_id` și `insp_sheets.item_id`
  (NULL = comun). **Compatibilitate**: o inspecție fără rânduri în `insp_items` = un singur bun în coloanele de azi; `itemsOf()` întoarce un bun
  virtual din ele, deci lista, fișa web, PDF, link public, Word, API v1, MCP merg neschimbate. `Group.common` în `insp-shared.ts`: la fișele UVALO
  amplasament / acces / utilități / imobil sunt comune din cod; răspunsurile comune rămân în `inspections.answers`, cele pe bun în
  `insp_items.answers`; potrivirea între fișe după cheia întrebării (aceeași în toate fișele VALUEFY). `numberSheet` pe bun, la primul răspuns al
  bunului. Progres = grupurile comune o dată + grupurile proprii ale fiecărui bun.
- **Etape**: E0 comutatorul singur (setare, panou, `c.multi`, `multi` pe telefon; nimic vizibil) → E1 date + pregătire web (Bunuri din CF, durată
  propusă: 45 min apartament / casă, 30 min teren / spațiu, 20 min accesoriu; chip-uri în listă, hartă, calendar) → E2 telefon (detaliu, fișa cu
  chip-uri, poze pe bun, finalizare parțială) → E3 web după teren (file pe bunuri, PDF pe bun / toate, fișa publică, Word „Din inspecții” cu alegerea
  bunului, `items[]` în API v1 + webhook) → E4 editorul de fișe (comutatorul „Comun pentru toate bunurile de la aceeași adresă” pe grup; o fișă
  proprie fără grupuri comune întreabă totul pe bun).

## Instrumente în admin (`/admin/instrumente`)

- **Localizări efectuate** (evenimentul `locate`, „Localizare efectuată”, în `track-js`): un imobil găsit efectiv — după nr. cadastral (`show()`
  dintr-o căutare, nu click pe hartă, și numărul există în plan), topo, adresă / coordonate (`goToPoint`) sau Stereo 70 (`stereo_locate`);
  meta `{uat, how: nr|topo|adresa|stereo, src: acasa|localizator}` — `src = acasa` pentru căutarea pornită din bara de pe Acasă (`?q=` / `?adr=`,
  prima, automată, până la prima atingere a paginii). `toolUsage()` din `tools.ts` întoarce `locates {n, u, home}` → pe `/admin/instrumente` cardul
  Localizatorului și pe pagina lui KPI-ul principal „Localizări · 30 zile” (`.kpiMain`: din bara de pe Acasă / din localizator / persoane).
- Listă cu fiecare instrument (localizare, amplasament, comparabile, word, chrome, colaborari — acesta cu moduri, nu on/off) + pagină `/admin/instrumente/<cheie>`: comutator
  activ/dezactivat, statistici pe 30 de zile (evenimentele din `events` cu `module = <cheie>`), activitate recentă.
- Setările: `app_settings` cheia `tools` = `{off: [...], limits: {ai_text, ai_plan, total_text_day, total_plan_day,
  total_text_month, total_plan_month}}` (per utilizator / 24 h; plafoane pe platformă pe zi și lună calendaristică, 0 = fără);
  excepții pe utilizator în `limits:users` = `{<userId>: {ai_text?, ai_plan?}}`; verificarea în `aiLimitError()`; prompturile analizei de
  amplasament în `prompts:amplasament` (doar cele schimbate; implicitele în `src/lib/tools.ts` → `PROMPT_DEFAULTS`).
- Un instrument dezactivat e scos din `c.modules` pentru toți, mai puțin super-adminii (`context()` în `access.ts`);
  pagina lui afișează „dezactivat temporar”, iar din meniu și de pe Acasă dispare.
- Planurile cadastrale sunt acum pe pagina Localizatorului cadastral (`/admin/instrumente/localizare#planuri`);
  `/admin/planuri` redirecționează acolo.

## Planuri cadastrale din admin (`/admin/instrumente/localizare`)

1. Browserul comprimă fișierul (gzip, CompressionStream) și îl trimite la `/api/admin/plans`.
2. Workerul îl pune ca asset în release-ul draft `plan-uploads` din GitHub și pornește `.github/workflows/plan.yml`
   (`workflow_dispatch`, `mode=convert`) → rezultatul pe branch `plan/<id>`.
3. „Publică” (unul sau „Publică toate”) → `mode=publish`, id-uri separate prin virgulă → commit pe `main`
   (sau `PLANS_GITHUB_BRANCH`) → deploy.
- Starea se citește din `display_title` al rulărilor („plan {mode} {ids}”). Concurență: grup separat per conversie,
  `plans-publish` pentru publicări (altfel GitHub anulează rulările în așteptare). Butoane „Reîncearcă (toate)”.
- Secret-uri worker: `PLANS_GITHUB_TOKEN` (fine-grained, Contents + Actions read/write pe repo),
  opțional `PLANS_GITHUB_REPO` (implicit `ValuefyTM/uvalo`), `PLANS_GITHUB_BRANCH`.
- Publicările scriu pe `main` → înainte de push fă mereu `git pull --rebase`. Conflict în `localizare-data/index.html`
  → rezolvă rulând din nou `convert.py --entry <key>` pentru UAT-urile afectate.
- UAT-urile sunt grupate pe **județ** peste tot (selector Județ în localizator, tabele în admin). UAT nou = cere județul.

## Vezi ca utilizatorul (super-admin, doar vizualizare)

- Pe Acasă (pagina veche și dashboard-ul) super-adminul are în antet, lângă avatar, **butonul fără text cu ochiul** (`ViewAsButton` în
  `src/components/ViewAs.tsx`, `.vaBtn`; nu mai există cardul / dropdown-ul din pagină) → fereastra `ViewAsModal` (`.hdModal.vaModal`: căutare după
  nume / email / firmă în lista de la `GET /api/admin/view`, conturi active + închise / dezactivate, fără super-admini) →
  `POST /api/admin/view {user_id}` pune cookie-ul **`vf_view`** (`VIEW_COOKIE`, httpOnly, 8 ore; verifică super-adminul real cu `currentSession`,
  nu cu `context()`). `context()` în `access.ts`: dacă sesiunea e a unui super-admin și cookie-ul există → `contextOf(target, pseudo-sesiune
  `view:<id>`)` = platforma exact cum o vede persoana (firma, planul, modulele, `super = false`), cu `c.viewAs = {id, name, email, by}` și
  sesiunea reală păstrată (logout). Mentenanța nu-l blochează pe cel care vizualizează (`!c.viewAs` în `guard.page`, `api()`, `locatorAccess`).
- **Doar citire**: `worker.ts` (`readOnlyView`) refuză cu 403 orice cerere non-GET cât timp există cookie-ul, înainte de aplicație, cu excepția
  `/api/admin/view` (ieșirea) și `/api/auth/logout`; `track()` nu scrie nimic când `c.viewAs` e setat (fără evenimente pe persoana vizualizată).
- **Banda portocalie subțire** `ViewAsStrip` (`.vaStrip`, `#F29A2E`) în `AppShell` deasupra antetului, pe toate paginile, fără să schimbe restul
  așezării („Vezi platforma ca X · doar vizualizare” + „Ieși din vizualizare” = `DELETE /api/admin/view`); cât vizualizezi, butonul cu ochiul dispare.
  Paginile de admin redirecționează la `/` cât timp vizualizezi (contextul nu mai e super).

## Mod mentenanță

Tabel `app_settings`, cheia `maintenance` = `{on, message}` (migrația 0009). Verificat în `guard.page()`, `api()`,
`locatorAccess()`, paginile și API-urile publice. Super-adminii (`TOOLS_SUPERADMINS`) trec mereu; splash pe
`/mentenanta` (`?preview=1` pentru admin). Comutator în admin (`MaintenanceCard`). **În producție e PORNIT** până
decide utilizatorul să-l oprească.

## Medii și deploy

- **Producție**: worker `tools`, domeniu `app.uvalo.ro` (+ `tools.valuefy.ro` vechi, `uvalo.ro`/`www` de adăugat
  ca custom domains). Deploy prin **Cloudflare Workers Builds** la push pe `main` (`npm run cf:deploy` aplică și
  migrațiile).
- **Staging = mediul de test** (din 10 nov 2026, branch `staging`): worker `tools-staging`, D1 `valuefy-tools-staging-db`, R2
  `uvalo-inspectii-staging`, domenii `test.uvalo.ro` + `inspectii-test.uvalo.ro`; blocul `env.staging` din `wrangler.jsonc`
  (`APP_ENV=staging`, `APP_NAME` „UVALO (test)”, `APP_URL`, `INSP_HOSTS`/`INSP_URL`, `MAIL_ALLOW`, `PLANS_GITHUB_BRANCH=staging`,
  fără cron). Deploy din **GitHub Actions** `deploy.yml` la push pe `staging` (tipuri → build → D1 + R2 create → migrații → deploy;
  secretele repo `CLOUDFLARE_API_TOKEN` + `CLOUDFLARE_ACCOUNT_ID`); `main` NU pornește workflow-ul (producția rămâne pe Workers
  Builds; „production” doar manual, Run workflow). `src/lib/config.ts`: `appEnv()`, `appName()`, `supportEmail()`, `appUrl()`
  (= `origin()` din `site.ts`), `envLabel()`/`envBanner()` → **bandă roșie jos** în `layout.tsx` (`.envBar`) și în localizator,
  în afara producției. **Emailurile** (`email.ts`): în afara producției toate intră în `dev_mail` (migrația 0008, pagina
  `/dev/mail` — local oricine, pe staging doar super-adminii); pe staging pleacă real doar spre `MAIL_ALLOW`, cu `[TEST]`.
  **Datele**: `scripts/db-copy.mjs` (`npm run db:pull[:staging]`, workflow „Copiază producția în staging” `db-staging.yml`):
  copie anonimizată (emailuri, telefoane, semnături, contactele inspecțiilor; șterge sesiuni, coduri, telefoane conectate,
  push, chei API, OAuth, chrome; cheile `vapid`/`cron_key`); fișierele R2 nu se copiază. `scripts/dev.mjs` = `npm run dev:cf`
  (build + wrangler dev pe 8787 cu `.dev.vars`).
  **Regula de lucru**: dezvoltarea curentă se face pe `staging` (push → test.uvalo.ro); în `main` se merge-uiește doar
  când utilizatorul spune („publică”, „pune în producție”). Branch-ul de lucru al sesiunii se împinge și el, dar nu pe `main`.
  La merge în `main` ai grijă la `deploy.yml` (nu adăuga `main` la `push.branches` cât e Workers Builds) și la
  `plan.yml` (publicarea planurilor pornește `deploy.yml` cu `environment=production` de pe `main` — workflow manual aprobat).
- **Local**: `npm run cf:build` apoi `npx wrangler dev --port 8797` (D1 local; `npm run db:migrate:local`).
  Testare cu Playwright (`/opt/node22/lib/node_modules/playwright/index.mjs` în mediul cloud). Pentru sesiune de test:
  inserează în `sessions` un rând cu `sha256(token)` și pune cookie-ul `vf_tools=<token>`.
  Oprește serverul cu `pkill -f "wrangler dev --port 8797"` într-o comandă separată (exit 144 e normal).

Variabile/secret-uri worker: `APP_URL`, `OLD_HOSTS`, `SITE_HOSTS`, `RESEND_API_KEY`, `TOOLS_EMAIL_FROM`,
`TOOLS_SUPERADMINS`, `GOOGLE_MAPS_KEY`, `LOCATOR_API_TOKEN`, `PLANS_GITHUB_*`, `ANTHROPIC_API_KEY`, `OVERPASS_URL` (opțional), `INSP_HOSTS`/`INSP_URL` (opționale).

## Legături cu VALUEFY (de separat treptat)

- CRM-ul VALUEFY (`ValuefyTM` CRM, alt repo) cheamă `/api/localizare/centroid` (centrul parcelei după nr. cadastral)
  cu `LOCATOR_API_TOKEN`; la el `LOCATOR_API_URL` trebuie mutat pe `https://app.uvalo.ro`.
- **`/api/localizare/parcela`** (pentru tab-ul „Amplasament” din CRM, aceeași cheie `LOCATOR_API_TOKEN` sau un utilizator conectat):
  `GET ?nr=&city=` sau `?lat=&lng=` [`&vecini=0`] → `parcelForApp` în `src/lib/mcp-localizare.ts` = tot ce dă instrumentul MCP `parcela`
  (suprafața, perimetrul, inventarul de coordonate, construcțiile, POT, vecinii, straturile Timișoara, grila 2026) cu `geojson`, plus
  `vecini_contururi` (FeatureCollection cu conturul fiecărui vecin înscris, max. 40) și `uat`. Număr negăsit → 404 cu mesajul în română.
- Numele vechi rămân intern: pachetul `valuefy-tools`, D1 `valuefy-tools-db`, cookie `vf_tools`. Nu le redenumi
  fără plan de migrare (D1 nu se redenumește; cookie nou = toți utilizatorii se reloghează).

## Rămase deschise (la 9 oct 2026)

- Email de autentificare care nu sosește după mutarea pe app.uvalo.ro — de verificat în Resend (Logs) dacă
  `TOOLS_EMAIL_FROM` e pe un domeniu verificat; limită 5 coduri/oră/email (`DELETE FROM auth_codes WHERE email=…`).
- Cheia Google Maps: referrer `app.uvalo.ro/*` de adăugat.
- `uvalo.ro` și `www.uvalo.ro` de adăugat ca custom domains pe workerul `tools`.
- Setup staging/CI de făcut de utilizator: deconectare Workers Builds, environment `production` cu aprobatori în
  GitHub, secret-urile `CLOUDFLARE_*` și cele de staging, PR `staging` → `main`.
- Oprirea modului de mentenanță când e gata lansarea UVALO.

<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## API de integrare (`/api/v1/*`, aplicația proprie a unei firme, ex. CRM-ul)

- Migrația 0035: `api_keys` (cheia firmei: `prefix`, `key_hash` = sha256, `webhook_url`, `webhook_secret`, `revoked_at`), `inspections.ext_ref` și
  `insp_templates.ext_ref` (id-ul din aplicația firmei, unic pe firmă), `api_hooks` (ultimele apeluri webhook, 200 pe cheie). Logica: `src/lib/integration.ts`.
- Cheile: **Firma mea → Integrare** (`IntegrationPanel`, `#integrare`, doar pentru cine are modulul Inspecții sau super-admin; API sesiune
  `/api/org/integration`: `create` → cheia `uvk_…` arătată o singură dată, `revoke`, `webhook {url, new_secret?}` → secretul `whs_…` arătat o dată).
- Autentificare: `Authorization: Bearer uvk_…` (`keyApi`; firma activă; `last_used_at`). Fără mentenanță pe aceste rute.
- Rute: `GET /api/v1` (ping) · `GET /api/v1/inspectors?legit=` · `GET /api/v1/templates` · `PUT|DELETE /api/v1/templates/<ref>`
  (`{name, prop_type, template, enforced?}`, publicată imediat, versiune nouă doar la schimbare) · `POST /api/v1/inspections`
  (`{ref, legit, address, …, instructions?, due_on?, template_ref? | template_id?}`; același `ref` = actualizare / realocare cât nu e finalizată,
  409 după) · `GET|DELETE /api/v1/inspections/<id|ref>` (`?reason=`; o inspecție finalizată se șterge doar cu `?force=1`) · `POST /api/v1/inspections/<id|ref>/files` (multipart `file`, `kind` cf|releveu|doc)
  · `GET /api/v1/files/<id>`.
- **Evaluatorul se găsește după legitimația ANEVAR** (`inspectorByLegit`: `users.anevar_no` fără spații/puncte/cratime, cont `active`); primește
  inspecția **direct** (`assignee_kind = 'office'`, `assign_state` NULL, fără solicitare de acceptat), chiar dacă nu e membru / asociat al biroului;
  `created_by` = cine a creat cheia, `org_id` = firma cheii. `GET …/inspections/<id>` dă `inspector: {name, legit, signature}` (semnătura din
  contul evaluatorului, PNG data URL, doar la fișa finalizată) și `location: {lat, lng, accuracy_m, at, source: gps|manual}` (locul inspecției
  de pe telefon, `null` până la primul răspuns trimis). Instrucțiunile și termenul (`due_on`) intră în `notes`. Fișa: a firmei (după ref / id),
  `uvalo:<key>`, altfel cea UVALO după `prop_type`; la actualizare fișa se păstrează după ce a început completarea.
- Fișele trimise prin API (`ext_ref`) nu se modifică / publică / șterg din editorul UVALO (`tplAction` refuză: „se modifică în aplicația firmei”); se pot duplica.
- **Webhook**: `logIt` (orice rând de istoric) → `postHook` (în `waitUntil`) pentru inspecțiile cu `ext_ref`, la toate cheile active ale firmei cu webhook:
  `{event, id, ref, status, scheduled_at, started_at, finished_at, sheet_no, text, at}`, `event` = inspection.created | scheduled | started | finished |
  reopened | deleted | updated (fără apeluri pentru poze / fișiere șterse / link public). Semnătura `X-Uvalo-Signature: t=<unix>,v1=<hex HMAC-SHA256(secret, "<t>.<body>")>`,
  timeout 8 s, rezultatul în `api_hooks` (arătat în panou). Aplicația citește apoi inspecția cu `GET /api/v1/inspections/<id>`.
- Test local: `next dev -p 3300`, cheie + birou de test inserate în D1 local, un receptor HTTP pe 127.0.0.1 (webhook-ul acceptă `http://localhost|127.0.0.1` doar local).

## Server MCP (`/api/mcp`, pentru Claude și alți asistenți)

- Model Context Protocol, transport **Streamable HTTP fără sesiuni** (JSON-RPC pe POST; GET/DELETE → 405; notificările → 202), scris de mână în
  `src/app/api/mcp/[[...key]]/route.ts` (fără SDK): `initialize` (versiunile 2025-06-18 / 2025-03-26 / 2024-11-05, `instructions` cu numele firmei),
  `ping`, `tools/list`, `tools/call`, `resources/list` și `prompts/list` goale. Erorile instrumentelor (`ToolError`) = `isError: true` cu mesaj în română.
- **Conectarea simplă = OAuth 2.1** (migrația 0037, `src/lib/oauth.ts`): în claude.ai / Claude Desktop (Setări → Conectori → conector personalizat cu
  `https://app.uvalo.ro/api/mcp`) sau Claude Code (`claude mcp add --transport http uvalo <url>` + `/mcp`) → clientul se înregistrează singur
  (`POST /api/oauth/register`, RFC 7591, fără secret, redirect https sau localhost), deschide `/oauth/authorize` (pagina de consimțământ în stil
  login, `src/app/oauth/authorize/page.tsx`; nelogat → `/login?next=…`; merge și în mentenanță) → „Permite” (`POST /api/oauth/authorize`) → cod de
  10 min, o singură folosire, PKCE S256 → `POST /api/oauth/token` (form sau JSON; `authorization_code` / `refresh_token` rotit) → `uvt_…` 30 de zile +
  `uvr_…` 180 de zile (sha256 în `oauth_tokens`). Discovery: `/.well-known/oauth-authorization-server` și `/.well-known/oauth-protected-resource[/api/mcp]`
  (rute Next cu `[[...p]]`, CORS); 401-ul MCP-ului are `WWW-Authenticate: Bearer resource_metadata="…"`. Tokenul acționează **pentru persoană**:
  `contextOf(db, user, session)` din `access.ts` (pseudo-sesiune `oauth:<id>`, fără UPDATE pe `sessions`), deci modulele ei; în mentenanță
  non-super-adminii primesc „Platforma este în mentenanță”. **Contul meu → „UVALO în Claude”** (`ClaudeCard`, `#claude`, doar cu `localizare`): adresa
  cu „Copiază”, pașii, aplicațiile conectate cu „Deconectează” (`/api/account/apps` GET / DELETE → `listApps` / `revokeApp`). `merge.ts` acoperă
  `oauth_tokens` / `oauth_codes`. Eveniment `auth`/`oauth_allow` la consimțământ.
- Alternativa fără OAuth = **cheia API a firmei** (Firma mea → Integrare, `uvk_…`): `Authorization: Bearer uvk_…`, în cale `/api/mcp/uvk_…` sau `?key=`;
  modulele = planul firmei. Fără mentenanță pe cheie. Folosirea → `events` (`module = localizare`, `action = mcp_<instrument>`, `meta {key}` sau
  `{oauth:1}`). Panoul „Integrare” apare și pentru firmele cu doar localizator (`IntegrationPanel` cu `app` + `inspectii`; blocul `McpHelp` trimite la
  Contul meu și explică cheia).
- Instrumentele (`src/lib/mcp-localizare.ts`, deocamdată doar Localizatorul): **`localitati`** (UAT-urile cu plan + satele → comună din `VILLAGES`),
  **`parcela`** (`nr` [+ `localitate`, `geojson`]: suprafața din plan, perimetrul, inventarul de coordonate X/Y + GPS + laturi, centrul, construcțiile
  cu suprafața la sol și POT, vecinii, nr. topo, observații (`shared`, `o`), cartier + zonă de impozitare în Timișoara, grila notarială 2026 cu toate
  valorile, linkuri localizator / amplasament / Google Maps; fără localitate caută în toate planurile prin centroide), **`parcela_la_coordonate`**
  (lat/lng sau Stereo 70 x = nord / y = est; ordinea se decide după ce cade în România), **`parcela_la_adresa`** (Google Geocoding → același lucru),
  **`grila_notariala`** (punct sau localitate + zonă → valorile; doar localitatea → schema zonelor), **`conversie_coordonate`** (Stereo 70 ↔ WGS84,
  `wgs84ToStereo70` = Newton pe formulele directe, în `src/lib/stereo70.ts`).
- Datele: nu se parsează un plan întreg în worker (Timișoara 8,5 MB). `scripts/copy-localizare.mjs` scrie la build, pe lângă centroide
  (`_localizare/c/<uat>.json`, acum `id → [lat, lng, suprafață, rază]`, raza = cel mai depărtat colț de centru, în m; `c/index.json` are și `date`, `b`),
  **shard-urile** `_localizare/s/<uat>/<nn>.json` (32 pe UAT, după hash-ul numărului — `shardOf` identic în script și în `mcp-localizare.ts`; fiecare
  parcelă cu construcțiile ei `b: [[nume, z]]`). Parcela de sub un punct: candidații din centroide (distanța ≤ rază + 5 m) → shard-uri → punct în
  poligon (în planul Stereo 70; la suprapuneri cea curentă, apoi cea mai mică). Straturile (`straturi/timisoara.json`, `grila-*.json`, `grila-valori.json`)
  se citesc din assets și se țin în memorie (`grAt` / `grValues` portate din `index.html`, cu valorile ca obiect, nu HTML).
- Test local: `npm run cf:build`, `npx wrangler dev --port 8797`, o cheie în `api_keys` (sha256) pe o firmă cu `localizare`, apoi
  `curl -X POST http://127.0.0.1:8797/api/mcp -H "Authorization: Bearer uvk_…" -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"parcela","arguments":{"nr":"405240","localitate":"Giroc"}}}'`.

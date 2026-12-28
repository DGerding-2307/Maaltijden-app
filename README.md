<p align="center">
  <img src="docs/img/icoon.png" width="120" alt="Bolletje, het maatje van Maaltijden">
</p>

<h1 align="center">Maaltijden</h1>

<p align="center">
  <b>Gezond eten wordt leuk, met een schattig hondje dat je aanmoedigt.</b><br>
  Maak een foto van je bord, en de AI rekent de calorieën uit. Plan je week, krijg vanzelf een boodschappenlijst,<br>
  en laat je maatje je herinneren om te loggen. Op je eigen server: geen abonnement, geen advertenties, jouw gegevens blijven thuis.
</p>

<p align="center">
  <a href="#installeren"><b>Installeren in 5 minuten</b></a> ·
  <a href="https://github.com/DGerding-2307/Maaltijden-app/releases/tag/android-latest">Android-app</a> ·
  <a href="docs/handleiding.md">Handleiding</a>
</p>

![Maaltijden 4.0 op je telefoon en computer](docs/img/schermen.png)

## 🐶 Maak kennis met Bolletje

Je nieuwe maatje is een getekend hondje dat met je meeleeft. Hij ademt, knippert en kwispelt. Na elke maaltijd die je logt, krijg je een
lief berichtje dat past bij hoe gezond je at. Super gezond? Dan springt hij van blijdschap. Een frietje? Dan kijkt hij een beetje bezorgd en
geeft hij een tip, maar boos wordt hij nooit. Geef hem zelf een naam: Bolletje, Koekje, Pip of iets heel anders.

![De stemmingen van het maatje](docs/img/stemmingen.png)

- ❤️ **Hartjes** laten zien hoe gezond je vandaag eet, 🔥 je **reeks** hoeveel dagen je al op rij logt
- 🏅 Dagdoel gehaald of 7 dagen op rij? Dan krijgt hij een medaille
- ✨ Optioneel schrijft Claude (AI) elke keer een persoonlijk berichtje

## ✨ Wat kan het?

| | |
|---|---|
| 📷 **Foto → calorieën** | Geen idee wat er in je eten zit? Maak een foto. De AI herkent het gerecht, schat de ingrediënten en rekent kcal, eiwit, koolhydraten en vet uit. |
| 🥕 **Ingrediënten aanpassen** | Iets meer pasta, geen kaas? Pas per ingrediënt de hoeveelheid aan met – en +. De calorieën rekenen live mee, en je kunt het bewaren als je eigen recept. |
| 🔔 **Herinneringen** | Rond ontbijt, lunch en diner stuurt je maatje een seintje, maar alleen als je nog niets gelogd hebt. Via de Android-app, als pushmelding of via Home Assistant. |
| ➕ **Loggen in 3 tikken** | Eén grote knop: foto, zoeken, barcode scannen, of met één tik wat gepland stond of wat je vaak eet. |
| ▦ **Barcode scannen** | Producten uit Open Food Facts staan met één tik in je lijst. Onbekend product? Voeg het toe aan Open Food Facts, of laat de AI het etiket lezen. |
| 📅 **Weekplanner** | Plan je maaltijden en kies uit 50+ Nederlandse recepten, of laat Claude een weekmenu maken binnen je budget. |
| 🛒 **Boodschappenlijst** | Komt vanzelf uit je planning, per afdeling, met echte prijzen. Kies voor welke dagen je boodschappen doet. Kiest de goedkoopste verpakkingen die genoeg zijn. Wat je al in huis hebt, vink je weg. |
| 🧾 **Bonnetje** | Upload een foto van je bon. Na jouw controle worden verpakkingen en prijzen van je ingrediënten bijgewerkt. |
| 📖 **Receptenboek** | Importeer recepten van elke website of van een foto, met voedingswaarden en prijs per portie. |
| ⚖️ **Dagboek & gewicht** | Je persoonlijke dagdoel, grafieken van je week en een gewichtstrend. |
| 👨‍👩‍👧 **Accounts** | Iedereen in huis een eigen account, dagboek en maatje. Recepten, planner en boodschappen deel je samen. |
| 🏡 **Home Assistant** | Het menu van vandaag, je boodschappen en je calorieën als sensoren op je dashboard. |
| 🌙 **Licht en donker** | Fris, rond en rustig, ook in donkere modus. Werkt op computer, telefoon, als app op je beginscherm en als Android-app. |

![Kennismaking, reactie van het maatje en een herinnering](docs/img/maatje-schermen.png)

## 💛 Waarom Maaltijden?

- **Van jou.** Draait op je eigen server (bijvoorbeeld Unraid of een Raspberry Pi). Geen account bij een bedrijf, geen tracking.
- **Gratis.** Geen abonnement. Alleen voor de AI-functies gebruik je je eigen Claude-sleutel; een foto kost minder dan een cent.
- **Nederlands.** Nederlandse recepten, Nederlandse supermarktprijzen en voedingswaarden uit NEVO en Open Food Facts.
- **Voor het hele huishouden.** Samen plannen en boodschappen doen, en ieder een eigen dagboek en maatje.

## Nieuw in versie 4.22.0

- 🗂️ **Afdelingen zelf indelen.** Onder **Instellingen → Afdelingen** zet je de afdelingen in de volgorde van jouw winkel (slepen of pijltjes), pas je naam en emoji aan, en voeg je eigen afdelingen toe of verwijder je ze. In een afdeling zoek je meteen de ingrediënten op die erin horen. Met **Jumbo-volgorde** ga je terug naar de standaardvolgorde.
- ➕ **Extra boodschap die een ingrediënt is.** Voeg onder de lijst een ingrediënt toe (met aantal) en het telt gewoon mee: in de goede afdeling, met prijs, en na afvinken in je voorraad. Andere dingen, zoals wc-papier, typ je zoals altijd.
- 🖨️ **Kaler boodschappenlijstje op papier.** De afdruk toont alleen nog naam, hoeveelheid en prijs van wat je nog moet halen, zonder foto's en houdbaarheid.

## Nieuw in versie 4.21.0

- 🛒 **Boodschappenlijst in winkelvolgorde.** De afdelingen stonden op alfabet; nu staan ze in de volgorde waarin je door een doorsnee Jumbo loopt: groente en fruit, vlees, kaas en vleeswaren, brood, ontbijt en beleg, koffie en thee, pasta en kruiden, conserven en sauzen, koek en chips, noten, dranken, en als laatste zuivel en diepvries. Jumbo heeft geen vaste landelijke plattegrond, dus in jouw winkel kan de volgorde iets anders zijn.
- 🗂️ **Afdelingen zoals bij Jumbo.** Kaas en vleeswaren staan apart van de zuivel, brood apart van ontbijt en beleg, en koffie en thee, frisdrank, bier en wijn, en koek en chips hebben een eigen afdeling. Kruiden staan bij pasta en wereldkeuken, olie en azijn bij de sauzen. Je bestaande ingrediënten verhuizen bij de update automatisch; kloppen er een paar niet, kijk dan bij **Ingrediënten → Controleren**.

## Nieuw in versie 4.20.0

- 🍽️ **Gegeten is ook gekookt.** In de planner is er nog maar één knop: **gegeten?**. Die zet de maaltijd in je dagboek én haalt de ingrediënten van de voorraad af (bij restjes: de porties). Dat geldt ook voor ‘Gegeten’ op Vandaag, in het dagboek en met de keukenknop. Eten jullie samen, dan gaat het maar één keer van de voorraad af.
- ↩️ **Terugdraaien.** Haal je ‘gegeten’ weer weg, dan komen de ingrediënten terug in de voorraad. Alleen het afboeken terugdraaien kan via **⋯** bij de maaltijd.
- 👩‍🍳 **Kookmodus.** ‘Gekookt’ in de kookmodus telt voor de maaltijd die vandaag gepland staat, zodat ‘gegeten’ daarna niet nog een keer afboekt.

## Nieuw in versie 4.19.0

- 🛒 **Boodschappenlijst niet meer per week.** Eén doorlopende lijst vanaf vandaag. Je kiest zelf wat erop staat: **alles wat gepland staat**, of alleen **tot je vaste boodschappendag** (bijvoorbeeld zaterdag).
- ✅ **Afvinken wordt per maaltijd onthouden.** Wat je gekocht hebt komt niet terug; plan je later iets bij, dan komt alleen dát erbij. Afgevinkte boodschappen blijven die dag nog zichtbaar, zodat je een vinkje kunt terugdraaien. Met **Klaar met boodschappen** haal je ze meteen van de lijst.
- ⏳ **Tot wanneer moet het goed zijn?** Bij elke boodschap staat de laatste dag dat je hem gebruikt, zodat je in de winkel op de houdbaarheidsdatum kunt letten.

## Nieuw in versie 4.18.0

- 📖 **Recept als ingrediënt.** Gebruik een ander recept in je gerecht, zoals pizzadeeg, een saus of een dressing: kies in de recepteditor **+ Recept** en geef aan hoeveel porties je ervan nodig hebt. Voedingswaarden en prijs tellen mee, de ingrediënten van dat recept komen op je boodschappenlijst en gaan bij ‘Gekookt’ uit je voorraad. Op de receptpagina tik je erop om het recept zelf te openen.

## Nieuw in versie 4.17.0

- 🎯 **Alle doelen op Vandaag.** Onder eiwit, koolhydraten en vet zie je nu ook vezels, verzadigd vet, suiker en zout. Vezels is een doel om te halen; verzadigd vet, suiker en zout zijn een bovengrens: ga je eroverheen, dan wordt de balk rood en zie je hoeveel te veel.

## Nieuw in versie 4.16.0

- 📖 **Van Vandaag naar het recept.** Tik op het Vandaag-scherm op een gepland of gegeten recept, dan open je meteen dat recept. Wat je gegeten hebt pas je aan met het ✏️-knopje bij de kcal.

## Nieuw in versie 4.15.0

- ✏️ **Van boodschap naar ingrediënt.** Op elk kaartje in de boodschappenlijst (en bij ‘Al in huis’) staat een ✏️-knopje. Daarmee open je meteen dat ingrediënt om prijs, verpakking, foto of afdeling aan te passen. Na opslaan of sluiten sta je weer op je boodschappenlijst.
- 🐛 **Opslaan met lege ‘andere namen’.** Een ingrediënt opslaan waarbij het veld ‘Andere namen’ leeg was, gaf de fout ‘NOT NULL constraint failed: ingredients.aliases’. Dat is opgelost.

## Nieuw in versie 4.14.0

- 🥜 **Nieuwe afdeling: Noten & zaden.** Noten, pinda's, pitten en zaden (walnoten, cashewnoten, pompoenpitten, sesamzaad, chiazaad …) hebben nu hun eigen afdeling in ingrediënten, boodschappen en voorraad. Wat al in de app stond, wordt bij de update één keer automatisch verplaatst. Pindakaas, pindasaus en specerijzaden zoals korianderzaad blijven waar ze stonden.

## Nieuw in versie 4.13.1

- 🏷️ **Verkeerde andere naam weghalen.** Soms staat bij een ingrediënt een andere naam (alias) die eigenlijk een ánder product is, zoals ‘whiskey’ bij cognac. In **Ingrediënten → Controleren** haal je die met één knop weg; receptregels met die naam worden dan aan het juiste ingrediënt gekoppeld. Claude kan dit ook via de koppeling (`ingredient_alias_verwijderen`).
- 🌶️ **Betere afdelingen.** Gemalen kruiden en poeders (‘gember gemalen’, ‘paprika poeder mild’) worden herkend als kruiden in plaats van groente, en sterke drank (cognac, whiskey, rum) als drank.

## Nieuw in versie 4.13.0

- 🔍 **Ingrediënten controleren.** Onder **Ingrediënten → Controleren** zie je welke ingrediënten waarschijnlijk in de verkeerde afdeling staan (met een voorstel) en welke dubbel zijn, zoals ‘courgette’ en ‘courgettes’. Dubbele ingrediënten voeg je met één knop samen: recepten, planning, dagboek, voorraad, verpakkingen en barcodes gaan mee, en de andere naam wordt een alias. Claude kan dit ook via de koppeling (`ingredienten_controleren` en `ingredienten_samenvoegen`).
- 🗂️ **Betere afdelingen.** Een nieuw ingrediënt zonder afdeling krijgt er automatisch één op basis van de naam, in plaats van ‘Overig’. Producten uit Open Food Facts kwamen soms in de verkeerde afdeling (pasta, rijst en aardappelen bij ‘Brood, ontbijt & beleg’); dat is opgelost. Een losse afdeling zoals ‘groente’ wordt de vaste afdeling ‘Aardappelen, groente & fruit’.

## Nieuw in versie 4.12.5

- 🛒 **Boodschappen in de onderbalk.** De onderbalk op je telefoon is nu: Vandaag · Boodschappen · Loggen · Voorraad · Meer. De Planner vind je onder **Meer**.

## Nieuw in versie 4.12.4

- 📸 **Scannen met een foto.** Je kunt een barcode nu ook scannen door een foto te maken met de gewone camera van je telefoon. Die stelt zelf scherp en is meestal veel scherper dan live scannen. De app haalt de barcode uit de foto, ook als die scheef of rechtop gemaakt is. In de Android-app is dit de eerste keuze; live scannen kan nog steeds.
- 🔢 **Android-app met hetzelfde versienummer** als de app op de server (bijvoorbeeld 4.12.4-app9), zodat je ziet welke versie je hebt.

## Nieuw in versie 4.12.3

- 📷 **Scherp scannen in de Android-app.** De app gebruikt nu de barcodescanner van Google (dezelfde als in veel winkel-apps). Die stelt zelf scherp, kiest de goede camera en heeft een eigen zoom en lamp. Hiervoor heb je de **nieuwe APK** nodig (release android-latest). De eerste keer kan Android de scanner nog even downloaden; tot die klaar is werkt de oude scanner.

## Nieuw in versie 4.12.2

- 🎯 **Scanner: scherpstellen.** Tik op het camerabeeld of op **Scherpstellen** om scherp te stellen. Met de zoomschuif zoom je in; de scanner begint al op ongeveer 2×, zodat je het product wat verder weg kunt houden (veel telefooncamera's kunnen niet heel dichtbij scherpstellen). In het donker zet je de **lamp** aan. De camera draait nu ook in een hogere resolutie, zodat kleine streepjescodes beter lukken.

## Nieuw in versie 4.12.1

- 🔕 **Vandaag is rustiger.** De kaart met herinneringen staat niet meer op Vandaag. Herinneringen aan- of uitzetten doe je bij **Meer → Account & herinneringen**.

## Nieuw in versie 4.12.0

- 🥫 **Voorraad: zie wat je in huis hebt.** Een nieuw tabblad **Voorraad** laat per ingrediënt zien hoeveel je in huis hebt, per pak met een eigen THT-datum. Wat bijna over de datum is, staat bovenaan.
- 🛒 **Afvinken = in huis.** Vink je een boodschap af, dan gaat die meteen de voorraad in. Weet de app het gewicht niet, dan vraagt hij erom. Op de boodschappenlijst zie je hoeveel je al in huis hebt.
- 📷 **Scan in en scan uit.** Scan een barcode om iets in te boeken of op te maken (standaard het hele oudste pak, of minder). Een onbekende barcode zoekt de app op in Open Food Facts, en je koppelt hem aan een ingrediënt. Een ingrediënt kan nu meerdere barcodes hebben.
- 🍳 **Gekookt.** Druk na het koken (in de kookmodus of in de planner) op **Gekookt**: de ingrediënten gaan van de voorraad af, oudste THT eerst. Per ongeluk gedrukt? Nog een keer drukken maakt het ongedaan.
- 📱 **Nieuwe onderbalk:** Vandaag · Planner · Loggen · Voorraad · Meer. Recepten staat onder Meer. Op Vandaag vul je nu ook je gewicht in.

## Nieuw in versie 4.11.0

- ▶️ **Naar de video met één knop.** Staat er een link in de beschrijving van een recept (meestal de YouTube-, Instagram- of TikTok-video waar het recept uit komt), dan staat er onder de beschrijving een knop **Bekijk video**. Andere links krijgen een knop **Open link**. In de beschrijving zelf zie je de link als korte, klikbare naam (bijv. youtube.com) in plaats van een lange URL. In de Android-app opent de link in de browser of de app van de video.

## Nieuw in versie 4.10.2

- ⏲ **Kookmodus: een timer voor elke tijd in een stap.** Staan er meerdere tijden in één stap (zoals ‘kook de aardappels 8 minuten en de broccoli 3 minuten’), dan krijg je nu voor elke tijd een eigen timerknop, niet alleen voor de eerste. Lopende timers laten zien bij welke stap en hoeveel minuten ze horen. Tijden als ‘8-10 minuten’ en ‘1,5 uur’ worden goed herkend.

## Nieuw in versie 4.10.1

- 📱 **Telefoon: de app past weer precies op je scherm.** Je kon op sommige schermen (zoals Recepten en een geopend recept) zijwaarts en scheef schuiven, omdat de onderste menubalk en de kaarten Ingrediënten en Voedingswaarden net breder waren dan het scherm. Alles blijft nu binnen de schermbreedte, de tabel met voedingswaarden heeft wat meer ruimte, en als er een venster open is schuift de pagina erachter niet meer mee.

## Nieuw in versie 4.10.0

- 🖼️ **Claude kan een foto bij een recept zetten**: haalt Claude een recept uit een YouTube- of Instagram-video, dan zet hij de thumbnail er meteen bij
  (`recept_foto_instellen`, of `foto_url` bij `recept_opslaan`; weghalen met `recept_foto_verwijderen`). De app haalt de foto zelf op,
  verkleint hem (max. 1200 px, plus een lichte versie van 400 px voor lijsten en de planner) en bewaart hem bij je gegevens, dus een verlopen link is geen probleem.
  Alleen https-links naar JPEG, PNG of WebP tot 5 MB; interne adressen worden geweigerd

## Nieuw in versie 4.2.0

- **Eigen dagdoelen:** naast calorieën kun je nu ook eiwit, koolhydraten, vet, verzadigd vet, suikers, vezels en zout zelf instellen (**Instellingen**, bij de persoon). Laat je een veld leeg, dan berekent de app het automatisch.
- **Claude kan meer:** via de koppeling kan Claude je doelen en doelgewicht aanpassen, en recepten wijzigen en verwijderen. Een recept dat nog gepland staat, wordt niet zomaar verwijderd.

## Nieuw in versie 4.1.0

- 🤖 **Claude als assistent**: koppel Maaltijden aan Claude (claude.ai of de Claude-app) via **Instellingen → 🤖 Claude**.
  Vraag dan bijvoorbeeld *‘Plan voor donderdag iets met kip’*, *‘Wat moet ik nog halen?’* of *‘Ik heb een broodje kroket gegeten’*.
  Claude kan de planner, recepten, boodschappen, het dagboek en je gewicht bekijken en aanpassen. De app moet via https bereikbaar zijn;
  zie de [handleiding](docs/handleiding.md#claude-als-assistent-mcp-koppeling)

## Nieuw in versie 4.0.2

- 🖼️ **Foto importeren bij recept toevoegen**: naast *📷 Foto maken* nu ook *🖼️ Kies foto of bestand*, voor een foto uit je galerij of een PDF
  (de app opende alleen de camera). Werkt meteen na de server-update, ook in de bestaande Android-app

## Nieuw in versie 4.0.1

- 🔔 **Meldingen in de Android-app werken**: ‘Aanzetten in de app’ plant de herinneringen nu echt in (installeer de nieuwe APK).
  Lukt het niet, dan zie je waarom, met ‘Opnieuw proberen’; met een oude app krijg je een link naar de nieuwe
- 🥕 **Ingrediënten aanpassen op de telefoon**: kaartjes in plaats van een brede tabel; tik op een ingrediënt om het te bewerken

## Nieuw in versie 4.0

- 🐶 Het maatje: een geanimeerd hondje met zes stemmingen, hartjes, een reeks en aanmoediging na elke maaltijd
- 🏠 Nieuw startscherm **Vandaag** en een grote ＋ om te loggen; op de telefoon een rustige onderbalk met 5 knoppen
- 📷 Foto van je eten → AI berekent de calorieën
- 🥕 Ingrediënten aanpassen bij het loggen en achteraf, en opslaan als eigen recept
- 🔔 Herinneringen op je telefoon (Android-app, pushmelding of Home Assistant), alleen als je nog niets gelogd hebt
- 👨‍👩‍👧 Accounts met een eigen dagboek per persoon; het eerste account wordt beheerder
- ▦ Scannen: onbekende producten toevoegen aan Open Food Facts, of het etiket laten lezen
- 🎨 Nieuwe huisstijl ‘Perzik’ met het hondje als app-icoon

## Installeren

### Unraid met Portainer

1. Open een terminal op Unraid en maak de map voor je gegevens:
   ```bash
   mkdir -p /mnt/user/appdata/maaltijden && chown 99:100 /mnt/user/appdata/maaltijden
   ```
2. Ga in Portainer naar **Stacks → Add stack**, noem hem `maaltijden` en plak dit:
   ```yaml
   services:
     maaltijden:
       image: ghcr.io/dgerding-2307/maaltijden-app:latest
       container_name: maaltijden
       restart: unless-stopped
       user: "99:100"
       ports:
         - "3000:3000"
       environment:
         UPDATER_URL: http://updater:8080
         UPDATER_TOKEN: ${UPDATE_TOKEN:-maaltijden-update}
       volumes:
         - /mnt/user/appdata/maaltijden:/app/data
       labels:
         - com.centurylinklabs.watchtower.enable=true

     updater:
       image: ghcr.io/nicholas-fedor/watchtower:1.22.3
       container_name: maaltijden-updater
       restart: unless-stopped
       volumes:
         - /var/run/docker.sock:/var/run/docker.sock
       environment:
         WATCHTOWER_LABEL_ENABLE: "true"
         WATCHTOWER_CLEANUP: "true"
         WATCHTOWER_SCHEDULE: "0 0 4 * * *"
         TZ: Europe/Amsterdam
         WATCHTOWER_HTTP_API_ENDPOINTS: update
         WATCHTOWER_HTTP_API_TOKEN: ${UPDATE_TOKEN:-maaltijden-update}
         WATCHTOWER_HTTP_API_PERIODIC_POLLS: "true"
   ```
3. Klik op **Deploy the stack** en open `http://<ip-van-je-server>:3000`.

### Andere server met Docker

```bash
mkdir maaltijden && cd maaltijden
curl -O https://raw.githubusercontent.com/DGerding-2307/Maaltijden-app/ccr-9030d78f-1ocilx/docker-compose.yml
curl -o .env https://raw.githubusercontent.com/DGerding-2307/Maaltijden-app/ccr-9030d78f-1ocilx/.env.example
docker compose up -d
```

Open daarna `http://<ip-van-je-server>:3000`. Je gegevens staan in `./data`.

### Updates

Gaan vanzelf: elke nacht om 04:00 wordt de nieuwste versie geïnstalleerd, met eerst een back-up van je gegevens.
Meteen bijwerken: in de app of op de website bij **Instellingen → Versie en updates → Nu updaten**. Staat er een nieuwe versie klaar,
dan zie je ook een melding met *Nu updaten*.

Al geïnstalleerd met een oudere stack? Neem de stack hierboven één keer over (Stacks → maaltijden → Editor → *Update the stack*).
Wil je een eigen geheime code voor de updater, zet dan bij *Environment variables* `UPDATE_TOKEN` op een zelfgekozen waarde.

### Android-app

Download `Maaltijden.apk` op je telefoon via [de nieuwste release](https://github.com/DGerding-2307/Maaltijden-app/releases/tag/android-latest),
open het bestand en vul het adres van je server in (bijv. `192.168.1.20:3000`).

### Optioneel

- **Claude (AI):** vul je API-sleutel in bij **Instellingen → Claude AI** in de app. Een sleutel maak je op [console.anthropic.com](https://console.anthropic.com).
- **Wachtwoord:** zet onder `maaltijden:` in de stack (of in `.env`) een wachtwoord. Doe dit zeker als de app vanaf internet bereikbaar is.
  ```yaml
       environment:
         APP_PASSWORD: kies-een-wachtwoord
  ```

Meer uitleg over alle functies staat in de [handleiding](docs/handleiding.md).

### Herinneringen instellen

Zet ze aan bij **Vandaag** (kaart *Herinneringen*) of bij **Account**, en kies hoe je ze wilt krijgen:

- **Android-app:** tik op *Aanzetten in de app*; de app plant de meldingen zelf in (ook als hij dicht is). Hiervoor heb je de Android-app van versie 4.0 nodig.
- **Pushmelding in de browser of webapp:** tik op *Aanzetten*. Dit werkt alleen als de app via **https** bereikbaar is (bijvoorbeeld via een reverse proxy of Nabu Casa); op een iPhone eerst *Zet op beginscherm*.
- **Home Assistant:** vul de naam van de meldingsdienst van je telefoon in (bijvoorbeeld `mobile_app_pixel_8`). Home Assistant moet gekoppeld zijn bij Instellingen.

### Accounts

Ga naar **Account** (rechtsboven of via *Meer*) en maak je account. Het eerste account wordt beheerder en kan huisgenoten toevoegen.
Daarna moet iedereen inloggen. Zonder accounts werkt de app zoals altijd, zonder inloggen.

---

<sub>Lettertypen: Nunito en Fredoka (SIL Open Font License). Voedingswaarden: NEVO (RIVM) en Open Food Facts (ODbL). Prijzen: Open Prices.</sub>

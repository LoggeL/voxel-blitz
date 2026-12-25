# Invasion: Co-op-PvE gegen die Iron Choir

Status: spielbar (Stand 22. Dezember 2026). Invasion ist der neue PvE-Modus
und löst Bastion als Hauptmodus ab. Bastion bleibt im Code und spielbar.
Maßgeblich für alle Zahlen sind `shared/invasion/rules.js`,
`shared/invasion/build.js` und die Einheitenwerte in `shared/invasion/units/`.

Referenzen: [Fraktion](design/invasion/faction-reference.png),
[HUD](design/invasion/quiet-hud/README.md).

## So testest du es

1. `cd /Users/logge/Documents/Projects/voxel-blitz-pve`
2. `PORT=8177 VB_NO_DIST=1 npm start`
3. `http://localhost:8177` öffnen und **INVASION** klicken.
4. In der Lobby bei Bedarf die Schwierigkeit wählen, dann **START MATCH**.

Tasten (Standardbelegung):

| Taste | Wirkung |
| --- | --- |
| B oder N | Baumodus an/aus |
| 1 bis 9, 0 | Im Baumodus: Bauwerk 1 bis 10 (Sandsäcke bis Munitionskiste) |
| Umschalt + 1 / 2 / 3 / 4 | Im Baumodus: TESLA COIL / FLAME TURRET / MORTAR PIT / RAILGUN |
| Umschalt + 5 / 6 / 7 / 8 | Im Baumodus: SPRING PLATE / THRESHER / WRECKING ARM / JUNK TREBUCHET |
| Mausrad | Im Baumodus: Bauwerke durchschalten |
| Linksklick | Bauen bzw. Support-Ziel bestätigen |
| R | Bauwerk oder Bombenstreifen drehen |
| Q / E | Im Baumodus: Reihe kürzer / länger |
| Bild hoch / Bild runter | Im Baumodus: höher / tiefer bauen; die Höhe bleibt für die nächsten Teile |
| F (halten) | Im Baumodus: Boden einebnen, also Krater füllen und Wrackteile räumen (Gamepad LT, Handy LEVEL) |
| T | Im Baumodus: anvisiertes Bauwerk reparieren |
| X halten | Im Baumodus: anvisiertes Bauwerk verkaufen |
| Esc oder Rechtsklick | Baumodus oder Zielen abbrechen |
| 5 / 6 / 7 / 8 | Außerhalb des Baumodus: die vier Abrufe der eigenen [Ausrüstung](#ausrüstung) |
| I | GRAND BERTHA richten, sobald sie geladen ist |
| P | Bereit (beendet den Aufbau früher) |
| O | Tutorial ein-/ausblenden |

## Fantasie

Ein Team aus Menschen und verbündeten Soldaten hält eine Kette von fünf
Verteidigungslinien gegen eine Roboterarmee, die Iron Choir. Man baut Mauern,
Tore und Geschütze, die Armee rennt dagegen an, die Mauern reißen, verlieren
Steine und brechen schließlich ein. Fällt der Kommandoposten einer Linie, zieht
sich das Team zur nächsten zurück. Die Gegner werden von Welle zu Welle größer,
bis am Ende ein 24 Meter hoher Titan über die Karte läuft.

## Ablauf

- Modus-ID `invasion`, Karte `longwatch`. 1 bis 8 Menschen, ein Team (west).
- 12 Wellen. Vor Welle 1: 60 s Aufbau. Zwischen den Wellen: 40 s Aufbau, endet
  früher, wenn alle Menschen bereit sind (frühestens nach 8 s).
- Gegner kommen von Osten (+X) und laufen auf den Kommandoposten der
  vordersten gehaltenen Linie zu.
- **Kommandoposten** funktionieren wie Conquest-Flaggen: Stehen Gegner im Ring
  und kein Verteidiger, füllt sich der Balken (25 s, mit mehr Gegnern
  schneller, mit einem Verteidiger im Ring eingefroren, ohne Gegner läuft er
  zurück). Voll = Linie verloren, die Front springt eine Linie nach Westen,
  die Welle läuft weiter.
- **Gegenangriff**: In einer Aufbauphase kann die zuletzt verlorene Linie
  zurückerobert werden (12 s im Ring stehen). Dann springt die Front wieder
  nach Osten.
- **Sieg**: Welle 12 überstanden (CATHEDRAL und REQUIEM liegen, keine Gegner mehr).
  **Niederlage**: Linie 5 verloren.
- **Tod**: Respawn nach 8 s an der vordersten gehaltenen Linie (Deploy-Punkt
  westlich des Kommandopostens). Kein Ticket-System. Ein bedrängter Frontpunkt
  (Gegner näher als 22 m) bleibt Spawn, solange mindestens zwei Punkte 8 m Abstand
  haben; erst dann geht es eine Linie nach Westen. Jedes Leben beginnt auf dem
  Standard "FRONT LINE", auch nach Ablauf des Deploy-Timers. Der Timer lässt 90 s Zeit
  für die Ausrüstung (`INVASION_RULES.deployTimeoutMs`) und zeigt sich erst in den letzten 15 s.
- **Abschussliste**: Dort steht, wer von uns fällt, und welche große Maschine (heavy, siege, Boss)
  ein Soldat selbst erledigt hat. Türme, Minen und kleine Gegner tauchen nicht auf.

## Ausrüstung

Der Einsatzbildschirm zeigt in Invasion statt der Klassen einen Gürtel mit sieben Plätzen. Er steht oben und heißt
„1 YOUR LOADOUT“, darunter folgt „2 WHERE“ mit der Karte als flachem Streifen und den Einsatzorten. Auf jedem Platz steht in einem
Satz, was das Stück tut, auf den Rufen auch der Preis; ein Klick öffnet die Auswahl darunter. Entwürfe und Aufnahmen:
`docs/design/invasion/explain/`. Die Auswahl gilt ab dem nächsten Leben, wer wiederbelebt wird, behält die alte. Tabellen und Regeln: `shared/invasion/loadout.js`.

| Platz | Auswahl |
| --- | --- |
| PRIMARY | alle dreizehn Hauptwaffen, auch zusammen mit fremdem Gerät |
| GRENADES | drei Stück einer Sorte: Frag, Pulse, Molotov, Claymore, AT Mine oder Smoke |
| GEAR | RX-8 HAVOC, AX-9 STINGER, FPV DRONE (reparieren alle drei), MEDICAL CRATE (wiederbeleben, heilen), AMMO CRATE, M-81 MORTAR, SPAWN BEACON, ADRENALINE, FIRE SUIT, ORDNANCE BELT |
| CALL 1 bis 4 | vier der zehn [Support-Abrufe](#support-abrufe) |

- GEAR ist eine Conquest-Klasse mit einem ihrer Geräte (`kit`, `gadget`), alles Übrige am Verhalten kommt von dort.
  MOTION SENSOR, GHOST und OVERWATCH fehlen: Sie wirken nur gegen Soldaten.
- ADRENALINE zahlt hier auch für Maschinen, höchstens alle 20 s.
- Stufen wie in Conquest: Eine Waffe öffnet mit der frühesten Klasse, die sie trägt. Der Server prüft das bei jedem Einsatz.
- Drei Ausrüstungen bleiben im Browser gespeichert (`vb-invasion-loadouts`).
- In der Liste der Rufe steht, wer im Team einen Ruf schon dabeihat. Vorrat und Abklingzeiten gehören weiter dem Team.
- Tasten: Q / E wechseln den Platz, Pfeile links / rechts das Stück, 1 bis 3 die Ausrüstung. Controller: LT / RT, LB / RB und X.
- Übertragung: `deploy.loadout = {primary, grenade, calls}`. Der Server macht daraus eine `variant` ab 2
  (`beltVariant` in `shared/conquest-kits.js`), damit Nachschub, Beutel und Wiederbelebung nichts Neues lernen müssen.
  Andere Modi ignorieren das Feld. `match.conquest.invasion.belts` nennt die Rufe jedes Menschen.
- Verbündete Bots behalten ihre Klassen.

## Linien (West nach Ost)

| Linie | Name | Gelände |
| --- | --- | --- |
| 5 | LONGWATCH KEEP | Heimatfestung: Radar, Fuhrpark, Landeplatz, alte Ringmauer |
| 4 | STAUSTUFE | Staudamm mit Serpentinenstraße und Felsflanken |
| 3 | BRÜCKENAU | Flussstadt mit drei Brücken und zerstörbaren Häusern |
| 2 | KALKBRUCH | Kalksteinbruch mit zwei Engstellen und hohen Terrassen |
| 1 | DORNFELD | Offenes Ackerland mit Hecken, Gräben, Hofruinen |
| – | THE FORGE | Gegnerseite: Schmelzen, Orgelpfeifen-Schlote, Landefelder |

## Set-Pieces pro Linie

Jede Linie hat einen Gegenschlag, einmal pro Match, mit 3 s Vorwarnung. Schaden
nehmen nur Einheiten der Choir.

| Linie | Auslöser | Was passiert |
| --- | --- | --- |
| 1 DORNFELD | Linie fällt | Treibstofflager und zwei Getreidesilos explodieren, das Dorf brennt 30 s |
| 2 KALKBRUCH | Linie fällt | Die Westwand des Steinbruchs stürzt über den Posten, Überlebende sind betäubt, der Südengpass bleibt verschüttet |
| 3 BRÜCKENAU | Linie fällt | Die Hauptbrücke wird gesprengt. Am Boden geht es nur über Nord- und Südbrücke, in der nächsten Welle ist der mittlere Einfall zu |
| 4 STAUSTUFE | Linie fällt | Flutwelle vom Damm: leichte und mittlere Maschinen werden zerstört, schwere betäubt und gebremst, der Nachschub wartet 26 s |
| 5 LONGWATCH KEEP | Posten halb eingenommen | Die Festungsgeschütze feuern über Posten und alle drei Wege, der Balken fällt um 30 % zurück und bleibt 10 s unten |

## Die Iron Choir

Gemeinsame Formensprache: knochenweiße Keramikplatten über dunklem Stahl,
Messinggelenke, Bögen, Glocken und Orgelpfeifen, bernsteinfarbene Sehschlitze.
Schwachstellen sind immer grell orange leuchtende Kerne.

Panzerklassen (Faktor auf Kleinwaffen; Sprengstoff, Raketen, Panzerabwehr und
Schwachstellen ignorieren die Klasse): `light` 1,0 · `medium` 0,6 ·
`heavy` 0,25 · `siege` 0,1.

| ID | Name | Klasse | HP | m/s | Höhe | Rolle | Schwachstelle | Ab Welle |
| --- | --- | --- | ---: | ---: | ---: | --- | --- | ---: |
| `mite` | MITE | light | 40 | 6,5 | 0,6 | Schwarmkrabbler, beißt, klettert über niedrige Mauern | – | 1 |
| `acolyte` | ACOLYTE | light | 110 | 3,6 | 1,9 | Schützenlinie mit Salvengewehr | Brustkern | 1 |
| `scythe` | SCYTHE | light | 160 | 6,0 | 2,0 | Sprintet, zwei Klingen, hackt auf Mauern | Brustkern | 2 |
| `moth` | MOTH | light | 60 | 9,0 | 0,8 | Fliegende Drohne, umkreist und sticht mit Lichtbögen | – | 2 |
| `bellringer` | BELLRINGER | medium | 240 | 4,2 | 2,3 | Trägt eine Glockenladung an die Mauer und zündet | Glocke (zündet sofort) | 3 |
| `warden` | WARDEN | medium | 280 | 2,8 | 2,1 | Turmschild fängt Kugeln von vorn, Schrot auf kurz | Rückenkern | 4 |
| `mason` | MASON | medium | 520 | 3,2 | 2,6 | Pionier: baut gesprengte Brücken wieder auf, ebnet großen Einheiten den Weg, schweißt VIGILs | Tank am Rücken | 4 |
| `hound` | HOUND | light | 190 | 8,5 | 1,2 | Vierbeiner, springt über Mauern | Kern im Nacken | 4 |
| `cantor` | CANTOR | medium | 210 | 3,0 | 2,1 | Orgelpfeifen-Raketen auf Distanz, gern auf Türme | Pfeifenrack | 5 |
| `deacon` | DEACON | medium | 250 | 4,0 | 2,2 | Jetpack, setzt hinter Mauern auf | Halo-Triebwerk | 5 |
| `sexton` | SEXTON | heavy | 1400 | 2,6 | 2,8 | Zwei Bohrer, frisst sich durch Mauern | Rückenkern | 6 |
| `stilt` | STILT | heavy | 2200 | 3,4 | 6,0 | Läufer mit Maschinenkanone, tritt Mauern ein | Bauchkern, Knie (Kanone als Teil) | 6 |
| `ark` | ARK | heavy | 3000 | 14 | 5,0 | Fliegender Transporter, setzt Trupps hinter der Mauer ab | Triebwerke | 6 |
| `censer` | CENSER | heavy | 620 | 2,4 | 2,6 | Mörser über die Mauer | Rauchfass-Kern (Rohr und Beine als Teile) | 7 |
| `seraph` | SERAPH | heavy | 1600 | 12 | 2,5 | Kampfflieger mit Raketenkästen | Rotoren (zwei weg = Absturz) | 8 |
| `plowshare` | PLOWSHARE | siege | 3500 | 5,0 | 3,2 | Ramme: nimmt Anlauf und reißt eine breite Bresche | Heckkühler (Ketten, Schaufel, Auge als Teile) | 9 |
| `abbot` | ABBOT | siege | 9500 | 3,0 | 4,2 | Belagerungspanzer, Kanone und Koax-MG. Miniboss in Welle 6, kommt in 10 und 12 wieder | Heckkern, offen nur beim Schuss und beim Entlüften nach je zwei Schüssen (Ketten, Sponsons als Teile) | 6 |
| `organist` | ORGANIST | siege | 4500 | 1,8 | 6,5 | Sechsbeinige Artillerie, angekündigte Salven auf Mauern und Posten | Pfeifenkern (Wangenkanonen als Teile) | 11 |
| `basilica` | BASILICA | siege | 20000 | 1,2 | 14,2 | Fahrende Festung mit Turmgeschützen und Haubitze, lässt alle 15 s Truppen über die Zugbrücke raus | Fabrikkern | 10 |
| `vigil` | VIGIL | medium | 700 | 0 | 2,75 | Feldgeschütz: steht kurz nach dem Fall einer Linie auf deren Posten, sperrt das Zurückholen | Laterne oben | – |
| `cathedral` | CATHEDRAL | siege | 14000 | 1,0 | 24 | Boss: vier Geschütze, Stampfer, wirft Mites aus, läuft durch Mauern | Kniekerne, danach Herzkern | 12 |
| `candle` | CANDLE | light | 45 | 12,0 | 0,6 | Selbstmorddrohne im Schwarm (3-6): Bogenflug, Sturz, Sprengung bei Kontakt; ein Flügel weg taumelt und verfehlt, beide weg stürzt mit 0,6 s Zischen | Flügel (je 20 HP) | 4 |
| `zealot` | ZEALOT | light | 90 | 4,6 | 1,9 | Läuft im Rudel an und sprüht mit schlechter Zielgenauigkeit (unterdrückt, kratzt Fahrzeuge), beißt im Nahkampf | Gewehr (weg: beißt nur noch), Munitionskiste (Treffer: stolpert) | 2 |
| `carillon` | CARILLON | heavy | 720 | 3,0 | 2,9 | Flakpanzer auf Ketten: vier Orgelpfeifen feuern lange Stöße auf alles, was fliegt (135 m), der Stoß wird enger, je länger das Ziel geradeaus fliegt; gegen Boden nur kurz und mit Warnring. Höchstens drei zugleich | Kern beim Entlüften nach jedem Stoß; Pfeifen (260) und Ketten (je 200) als Teile | 4 |
| `templar` | TEMPLAR | medium | 1300 | 2,3 | 2,9 | Belagerungsritter: Torschild, langer Feuerstoß aus der Drehkanone hält eine ganze Stellung nieder | Helm, Munitionstrommel am Rücken, Brustofen beim Entlüften | 5 |

HP sind Grundwerte (VETERAN, ein Mensch). Bei der CATHEDRAL sind die 14.000 HP
nur der Herzkern; dazu haben die vier Kniekerne je 3.000 und die vier
Geschütztürme je 1.400 HP (Knie: 2.400). Sie marschiert mit 2,5 m/s, kämpft mit
1,0 m/s und dreht langsam, damit man an die Knie kommt. ABBOT, BASILICA und
CATHEDRAL kommen immer hinten in der Mitte (Forge) rein und laufen die ganze
Karte; alle anderen erscheinen 130 bis 190 m vor der Front.

### Schwere Gegner sind modular

Die schweren Einheiten bestehen aus Teilen mit eigenen HP; fällt eines, hat das
eine Folge auf dem Server, und das Modell wirft das Teil sichtbar ab:

- **PLOWSHARE**: Ketten (je 700 HP, Sprengstoff voll, Kugeln 30 %): eine weg =
  60 % Tempo, beide weg = steht still, kann nur noch heben, kein Anlauf; danach
  dampft der Motor regelmäßig ab (Kühler offen). Schaufel (1.500 HP, Raketen
  zählen zur Hälfte): weg = Ramme dellt Mauern nur noch (30 %), Kugeln prallen
  nicht mehr ab. Auge (300 HP): weg = längeres Anlaufen (3 s) und schiefe Bahn.
- **STILT**: Kanone samt Lauf (500 HP) ist ein Teil: weg = schießt nie wieder,
  läuft heran und tritt. Knie wie bisher.
- **CENSER**: Beine (je 160 HP): eins weg = 75 % Tempo; zwei auf einer Seite oder
  drei insgesamt = es steht fest, schießt aber weiter. Kern (250) und Rohr (180)
  bleiben zusammen unter den 620 HP.
- **ABBOT**: Sponson-Doppelläufe (je 500 HP, Kugeln 30 %) feuern kurze Salven auf
  alles vor dem Rumpf in Reichweite; weg = diese Seite schweigt. Ketten wie bisher.
- **ORGANIST**: Wangenkanonen (je 600 HP, Kugeln 30 %) werfen alle paar Sekunden
  eine Granate auf Ziele im Nahbereich vor dem Rumpf; weg = diese Seite schweigt.

### TEMPLAR

Schwere Elite zwischen WARDEN und STILT, für wenige Stück pro Vorstoß gedacht.
Takt: Anlauf 1,1 s (Läufe drehen hoch, Ring dort, wo der Stoß beginnt), 3,2 s
Dauerfeuer, 2,6 s Entlüften. Der Stoß beginnt 5,5 m vor dem Ziel und wandert mit
3,4 m/s heran, langsamer als ein laufender Soldat; ein Treffer kostet höchstens
6 HP. Wer in Deckung geht, dessen letzter Platz bleibt unter Feuer; leichte
Einheiten im Umkreis von 14 m laufen solange 25 % schneller. Bevorzugt werden
stehende Spieler, dann Geschütze.

Der Körper zeigt dahin, wo der Schild steht: Er dreht sich spät (0,45 s) und langsam
zu dem, der gerade am meisten Schaden macht, und nimmt die Kanone mit (sie
schwenkt nur 57 Grad zu jeder Seite). Ein Schütze an der Flanke zieht den Stoß aus
der Bahn, zwei öffnen ihn. Der Schild hält 95 % der Kugeln und die Hälfte einer
Explosion vom Körper ab. Beim Entlüften und bei jeder Betäubung ist der Brustofen
offen: doppelter Schaden ohne Panzerung.

ASCENDED (EXHAUST): 1 s nach Beginn des Entlüftens bläst er die Hitze in einem
Ring von 4,8 m ab. Erst danach heranlaufen, oder vorher die Trommel zerstören.
Dateien: `behaviors/templar.js`, `elite/templar.js`, Modell `models/templar.js` mit
`models/_templar-body.js`, Test `tools/invasion/units/templar-test.mjs`.

### Rauch und Luft

Rauch (VEIL): ACOLYTE, CANTOR und WARDEN werfen Rauchgranaten (Radius 5 m,
9 s), wenn sie auf über 20 m beschossen werden oder eine Gruppe anrückt.
Pro Einheit alle 14 s, höchstens zwei Wolken im Spiel; die Wolke sperrt die Sicht
in beide Richtungen (`behaviors/_veil.js`). Ab Welle 5 hat jeder Push mindestens
ein Luftziel, ab Welle 9 bis zu vier (`must` in `WAVE_PLANS`); CANDLE-Schwärme
zählen mit.

Flugabwehr: CANTOR und SERAPH schießen echte Suchraketen (`units/api/seeker.js`). Eine Rakete liest
die Kurve ihres Ziels, legt sich 1,2 s vor dem Einschlag fest und fliegt danach stur weiter: spät
gegenlenken oder steigen wirft sie ab, Schweben und Geradeausfliegen nicht. Flares locken sie weg.
CARILLON und VIGIL feuern Flak. Richtwert aus der Messung: Ein parkendes GUNSHIP hält über einer
mittleren Welle rund 15 s, eines, das kreist und Flares wirft, rund 35 s.

### Aufgestiegene Gegner

Ab Welle 7 kommt ein Teil der Gegner als **ASCENDED**: größer, zäher,
gold-glühende Kanten und genau ein zusätzlicher Trick (Standard: 1,3-fach groß,
1,8-fache HP, 1,3-facher Schaden; einzelne Typen weichen ab). Anteil auf
VETERAN: 10 % ab Welle 7, 20 % ab Welle 9, 30 % ab Welle 11, multipliziert mit
dem Faktor der Schwierigkeit. ABBOT, CATHEDRAL und von anderen Gegnern
ausgeworfene Einheiten steigen nie auf. Ein Abschuss gibt doppelten Supply und
doppelte XP.

### Teile und ihre Folgen

Fast jede Einheit hat Teile mit eigener HP (`hp` auf einer Trefferzone in
`shared/invasion/units/<id>.js`). Ein Teiltreffer schadet auch dem Körper; ist das
Teil kaputt, fällt es ab (Client: `breaks` im Modell), die Einheit wird kurz
betäubt oder gebremst und das Verhalten ändert sich wirklich, nicht nur optisch.
Ausnahme: MITE (kein Platz für Teile, 40 HP). Teile stecken im `parts`-Bitfeld
der Einheit; die Codex-Seite liest sie aus den Definitionen.

| Einheit | Teile (HP) | Folge, wenn das Teil weg ist |
| --- | --- | --- |
| ACOLYTE | Gewehr (40), nur beim Anlegen sichtbar | Keine Salven mehr; läuft 1,35-fach schnell los und schlägt mit den Fäusten, hackt auch auf Mauern |
| SCYTHE | Klinge links / rechts (je 50), nur erhoben | Eine Klinge: Schnitt und Sprung mit 60 % Wirkung. Beide: entwaffnet, schneidet und springt nie mehr, rennt trotzdem zum Posten und hackt blockierende Mauern mit 40 % |
| MOTH | Flügel links / rechts (je 20) | Ein Flügel: humpelt mit 55 % Tempo tief (2,6 bis 5 m), taucht nicht mehr. Beide: Absturz mit kleiner Explosion |
| BELLRINGER | Glocke (150, Schwachstelle) | Glocke kaputt = sie zündet sofort (Explosion, die auch Choir in der Nähe trifft); sie hat keine Fähigkeit, die ohne Glocke weiterläuft |
| WARDEN | Turmschild (240), fängt Kugeln von vorn | Schild weg: Betäubung, danach stürmt er in einer markierten Bahn, schneller (x1,35), dreht schneller, Waffe feuert schneller |
| CANTOR | Pfeifenrack (110, Schwachstelle) | Geladenes Rack kocht über; keine Raketen und kein Flugabwehrfeuer mehr, nur noch die Seitenwaffe, langsamer |
| DEACON | Halo-Triebwerk (110, Schwachstelle) | Kein Jetpack-Sprung mehr, läuft nur noch (3,2 m/s), betäubt; ein Treffer beim Anlaufen oder im Flug wirft ihn aus der Bahn |
| MASON | Schweißarm mit Brenner (110) | Kein Brenner, kein Auftrag (Brücke, Krater), kein Feldgeschütz mehr; die Arbeit in der Hand ist verloren, er läuft nur noch weiter und schlägt Mauern mit 40 % |
| HOUND | Vorderbeine / Hinterbeine (je 45) | Hinkt mit 70 % Tempo und kann weder anspringen noch über Mauern setzen; ein Sprung im Anlauf bricht ab, er nagt an der Mauer |
| VIGIL | Geschützkopf (240) | Das Geschütz ist tot: kein Aufschalten, kein Schuss mehr. Der Rumpf bleibt als Deckung stehen und sperrt weiter das Zurückholen des Postens |
| SEXTON | Bohrarm links / rechts (je 240) | Bohrt nur noch mit 50 % (ein Arm) oder 20 % (kein Arm), Schlag kürzer und schwächer |
| SERAPH | Rotoren (je 420, Schwachstelle), Raketenkästen (je 240) | Ein Rotor: langsamer und betäubt, zwei: Absturz. Fehlende Kästen: weniger Raketen, ohne beide stürzt er sich im Sturzflug auf das Ziel |
| ARK | Triebwerke (je 900, Schwachstelle) | Ein Triebwerk: tiefer, 65 % Tempo, langsamere Absetzer. Beide: Absturz |
| TEMPLAR | Schild (600), Drehkanone (300), Trommel (300, Schwachstelle), Beine (je 300) | Schild weg: stützt sich ab, 62 % Tempo, längerer Anlauf, halbe Streuung. Kanone weg: stürmt hinter dem Schild in markierter Bahn. Trommel weg: Feuerstoß endet, sie kocht nach 0,9 s zwischen den eigenen Leuten über, danach nur kurze Stöße. Ein Bein weg: kniet als träges Geschütz. Zweites Bein, oder kniend ohne Kanone: sprengt nach 2,4 s seinen Ofen (Ring) |
| MITE | keine | – |
| PLOWSHARE | Ketten, Schild, Auge | geplant (anderes Paket) |
| STILT | Kanone | geplant (anderes Paket) |
| CENSER | Beine | geplant (anderes Paket) |

Teile am Boden sind nur dann trefferfähig, wenn die Einheit sie zeigt: Gewehr und
Klingen gelten nur in den Zuständen, in denen sie erhoben sind.

### Leichte Einheiten gegen Fahrzeuge

Choir-Kugeln waren gegen schwere Rümpfe machtlos (Klasse `mg` gegen Panzer: Faktor
0), Beißen und Klauen trafen ohne Trefferpunkt. Jetzt zählen sie in
`server/modes/conquest/invasion/units/api.js`: ACOLYTE-Bolzen und andere
`mg`-Treffer wirken auf schwere Rümpfe als `he` (Faktor 0,35, dazu die Teilmultiplikatoren des Panzermodells), auf mittlere
(AA-Panzer) als `hmg`; Jeeps und Flugzeuge behalten `mg`. Nahkampf gegen einen Panzer kommt mit
Ursprung knapp über dem Boden an, so dass das Panzermodell (Ketten, Wanne) greift, und
zählt 1,25-fach. Ein Dutzend MITEs, die sich an einen Kampfpanzer hängen, kosten ihn
in 8 s rund ein Viertel seiner HP und füllen seinen Ketten-Pool; ein einzelner
ACOLYTE kratzt kaum. Überrollen und Rammen (`vehicles-invasion.js`) sind
unverändert stark. Conquest ist nicht berührt.

### Krater und Wegfindung

Das Flowfield (`units/nav.js`) bewertet offene Mulden (mindestens zwei Blöcke tief, auf
mindestens drei Seiten innerhalb von 8 m von Wänden umgeben, kein Dach darüber) mit
Zuschlag pro Tiefe (`PIT_COST`). Bodeneinheiten laufen so um frische Krater herum,
wo es einen Weg drum herum gibt; füllt ein Krater die ganze Gasse, wird er
weiterhin durchquert. Auf der unberührten Karte gelten rund 3 % der Zellen als
Mulde (vorhandene Krater).

**Straßentrupp** (`roadcrew.js`): Ist die Bahn eines Vorstoßes stark zerschossen (ab 45 Zellen) oder ihre Brücke weg, laufen
ab Welle 3 bis zu drei MASONS voraus und ebnen sie ein (`masonry.js`). Das wird angesagt („ROAD CREW“, mit Pfeil), damit man sie
aufhalten kann. Höchstens ein Trupp je Welle. Auf der heilen Karte rückt keiner aus.

## Wellen

Ein Direktor kauft jede Welle aus einem Budget: Punkte je Welle
(`INVASION_RULES.director.points`, 76 in Welle 1 bis 510 in Welle 12, steil bis
Welle 6, danach flach; Welle 10 ist kleiner, weil die BASILICA dazukommt) × Teamgröße × Schwierigkeit (Teamgröße siehe
unten). Neue Einheiten werden in ihrer Einführungswelle garantiert gezeigt.
Gleichzeitig leben höchstens `46 + 3 × Welle + 16 × Teamgröße` Gegner (bis zum
globalen Deckel); der Rest wartet in der Schlange. Welle 6 hat den Miniboss
ABBOT, Welle 10 die BASILICA, Welle 12 die CATHEDRAL und das Schlachtschiff
[REQUIEM](invasion-extras/flagship.md).

Der Direktor liest mit, wie es dem Team geht (`director` + `pacing.js`): Verluste
und der Eroberungsbalken geben Druck, der mit der Zeit nachlässt. Einem ruhigen
Team schickt er den nächsten Push, sobald noch 72 % des letzten stehen, und legt
Reserven dazu (höchstens 45 % der Welle, Funk: „Reserves on the way“). Wer gerade
überrannt wird, bekommt eine längere Pause und keine Reserven.

Ab Welle 3 kommt ein Teil der späteren Pushes in **Droppods** 45 bis 75 m vor dem
Posten herunter (1 Kapsel, ab Welle 7 zwei, ab 11 drei). Der Ring am Boden warnt,
die Kapsel lässt sich im Fall abschießen: jeder Anteil Schaden ist ein Anteil tote
Ladung. Die leere Hülle bleibt als Deckung liegen.

Leichte Einheiten bilden **Trupps** (`units/squads/`): WARDENs vorn, Schützen dahinter,
Läufer um die Flanke, dann stürmen alle auf Signal. Ab fünf Einheiten führt einer,
erkennbar am leuchtenden Ring über dem Kopf und auf dem Radar. Fällt er, ist der
Trupp fünf Sekunden ohne Befehle.

## Druck: wie die Choir das Team zurückdrängt

Eine Front, die hält, bekommt mehr ab; eine, die fällt, bekommt Luft. Gezwungen wird niemand: Wer gut verteidigt, kann
stehen bleiben und wird dafür bezahlt.

- **Flut** (`tide.js`): Hat dieselbe Linie 2, 3, 5 und 7 Wellen gehalten, steigt die Stufe (0 bis 4). Je Stufe kommen 10 %
  mehr Einheiten (sie zahlen zusammen nicht mehr), die Batterien pausieren 12 % kürzer und die Vorstöße folgen schneller.
  Fällt die Linie, beginnt es wieder bei 0.
- **HEAVY ASSAULT**: Ab Stufe 1 kommt ein Vorstoß je Welle geschlossen über eine einzige Seite, mit Mauerbrechern vorn und
  einer Feuerwalze davor. Seite und Zeitpunkt werden im Aufbau angesagt. Hält die Linie, gibt es 150 + 45 × Welle Supply.
- **Hintere Linien sind vorbereitet** (`fieldworks.js`, `redoubt`): Ab Linie 2 steht in jeder Gasse ein MG-Turm, ab Linie 3
  dazu AT-Türme. Es gibt sie einmal; fällt die Linie, sprengt die Besatzung sie.
- **Große nehmen Posten** (`PRESS` in `lines.js`): ABBOT, BASILICA und CATHEDRAL nehmen einen Posten auch dann ein, wenn
  Soldaten darin stehen (mit mindestens 40 % Tempo), solange sie auf den Beinen sind. Knie zerschießen, umwerfen oder
  betäuben hält das an. Sonst zählt das Gewicht der Einheiten gegen die Soldaten im Ring.
- **Bosse lassen sich nicht wegschubsen** (`api.jolt`): Jeder weitere Stoß innerhalb von 20 s wirkt halb so lang, der vierte
  gar nicht mehr. Alle Türme zusammen teilen sich ein Schadensbudget. Ein Herzfenster der CATHEDRAL kostet höchstens 30 %.
- **Die Choir lernt** (`lessons.js`): Ab Welle 3 schaut sie nach jeder Welle, was ihre Einheiten umgebracht hat. Mörser:
  CARILLONS schießen Granaten aus der Luft ab. Flugzeuge: Flak und Raketen. Panzer: Raketen und Drohnen. Türme: schwere
  Maschinen. Gewehre: Schilde und Ritter. Das Gesamtbudget bleibt gleich, angesagt wird es im Aufbau. Wer wechselt, trifft
  auf die falsche Armee. Ab Welle 5 kommt außerdem Flak nach, sobald ein Flugzeug in einer Welle 40 s in der Luft war.

Test: `node tools/invasion/tide-test.mjs`. Alles davon ist ungespielt.

## Zurückholen

Eine verlorene Linie holt man auch mitten in der Welle zurück: nach der Sperre
(35 s nach dem Verlust, 75 s nach einem Rückgewinn) etwa 28 s am Posten stehen
(mehr Soldaten bis 1,6-fach schneller), solange dort kein Gegner und kein VIGIL
ist. Das gibt 500 Supply und die Front rückt wieder vor.

## Schwierigkeit

Der Host wählt sie in der Lobby. Faktoren gegenüber VETERAN (Standard):

| Stufe | Wellenbudget | Gegner-HP | Gegnerschaden | Supply-Einnahmen | Anteil ASCENDED |
| --- | ---: | ---: | ---: | ---: | ---: |
| RECRUIT | 0,65 | 0,6 | 0,4 | 1,4 | 0,6 |
| VETERAN | 1 | 1 | 1 | 1 | 1 |
| NIGHTMARE | 1,35 | 1,3 | 1,4 | 0,85 | 1,4 |

Startkasse und Verkaufserlöse bleiben gleich.

## Die Extras

Seit dem 22. Dezember 2026. Jedes ist ein eigenes Modul mit eigener Seite, eigenen Zahlen und eigenem Test
(`tools/invasion/x-<id>-test.mjs`).

| Extra | Was passiert |
| --- | --- |
| [`overkill`](invasion-extras/overkill.md) | Stilometer von D bis SS. Abwechslung und Wagemut heben den Rang, Wiederholung senkt ihn. |
| [`litany`](invasion-extras/litany.md) | Ab Welle 3 stehen zwei von drei Wellen unter einer Regel für beide Seiten: wenig Schwerkraft, Helium, Riesen, Öl und mehr. |
| [`bertha`](invasion-extras/bertha.md) | Eisenbahngeschütz hinter der Front. Das Team lädt es gemeinsam, höchstens ein Schuss je Welle. |
| [`calls`](invasion-extras/calls.md) | Vier neue Rufe: Glocke vom Himmel, Güterzug, aufblasbares Regiment, Hornissen. |
| [`contraptions`](invasion-extras/contraptions.md) | Vier Bauten: Sprungplatte, Drescher, Abrisskran, Schrottkatapult. |
| [`relics`](invasion-extras/relics.md) | Waffen aus toten Maschinen, eine halbe Minute lang in beiden Händen. |
| [`bestiary`](invasion-extras/bestiary.md) | TITHE stiehlt Nachschub, ROSARY rollt als Kette durch die Gassen, MIMIC spielt Munitionskiste. |
| [`strider`](invasion-extras/strider.md) | REFECTORY, eine Suppenküche auf sechs Beinen. Man kann auf ihr Dach steigen und den Kessel sprengen. |
| [`airship`](invasion-extras/airship.md) | EVENSONG, ein Orgelluftschiff mit Suchscheinwerfern, Glockenbomben und Sängern am Seil. |
| [`flagship`](invasion-extras/flagship.md) | REQUIEM, ein Schlachtschiff, das in Welle 12 aus der Flotte herunterkommt und das Feld beschießt. |
| [`encore`](invasion-extras/encore.md) | Doktrinwahl am Anfang, nach Welle 12 die Abstimmung über endlose Wellen, dazu Rekorde. |

REFECTORY und EVENSONG kommen nie in derselben Welle. Die Entscheidung zu Artillerie und Panik steht: Artilleriebeschuss ist
fair, Panik ist in Ordnung, beide Zahlenreihen bleiben.

## Eingänge und Fabrikatoren

Jede Linie hat drei Eingänge (Nord, Mitte = Ost, Süd), alle mindestens 150 m
Fußweg vom Kommandoposten entfernt (`tools/invasion/front-rules-test.mjs`
misst das auf der echten Karte). Hinter jedem Eingang, vom Posten aus gesehen,
steht eine Fabrik (Fabrikator) mit mindestens 150 m Luftlinie zum Posten und
bis zu drei VIGIL-Wachgeschützen (ab Welle 3 eines, ab 5 zwei, ab 8 drei; höchstens
9 zugleich; sie zählen nicht zur Welle und bleiben stehen, wenn die Fabrik fällt).

- Fällt eine Fabrik, bleibt ihr Eingang für den Rest der Welle und die zwei
  folgenden Wellen zu: kein Push von dort, und der Anteil der Welle, den dieser
  Push gehabt hätte, entfällt (höchstens 25 % der Welle, Bosse bleiben). Danach
  wird sie auf neuem Grund wieder aufgebaut. Sind alle Eingänge zu, kommt die
  Choir hinten aus der Mitte.
- **Abwehr**: ein Schutzschild, gespeist von 2 Pylonen (ab Welle 4 drei), und
  Raketenabwehr (BULWARK, ab Welle 2 einer, ab 7 zwei). Einzelne Raketen werden
  abgeschossen; mehrere zugleich, die Pylone von Hand oder ein Vorstoß unter die
  Kuppel kommen durch.
- **Wrack**: die Ruine brennt bis zum Matchende weiter, mit Rauchsäule, schwachem
  Marker und grauem Quadrat am Rand der Minikarte. Stehende Fabriken sind dort orange.
- In der Bauphase steht unter der Linienleiste, woher der erste Push kommt und
  welcher Eingang zu ist; im Angriff sagt es die Ansage jedes Pushs. Dauerhaft
  liegt derselbe Zustand auf den Kompassbuchstaben der Minikarte.
- Tiefe Fabriken: Linie 3 und 4 (Fluss, Brückenau) liegen 225 bis 273 m Fußweg
  vom Posten entfernt, die anderen 180 bis 217 m.

## Mehrspieler-Skalierung

- **Teamgröße** = `0,7 + 0,3 × Menschen + 0,05 × Verbündete` (höchstens 12
  Verbündete zählen; ein Bot ist ein Sechstel Mensch). Sie geht in Wellenbudget
  und Zahl der gleichzeitig lebenden Gegner ein. Schwere Einheiten, Boss-HP und
  Bereitschaft zählen nur Menschen.
- **ABBOT und CATHEDRAL**: +50 % HP (samt Teilen) je Mensch über den ersten
  hinaus, gezählt beim Erscheinen. Zu viert also das 2,5-Fache.
- **Startkasse**: +400 Supply je Mensch über den ersten hinaus.
- **Einnahmen**: Wellenprämien wachsen leicht mit der Teamgröße, Abschussprämien
  werden in späteren Wellen durch die Wurzel der Teamgröße geteilt.

## Bauen

Teamkasse **Supply**: Start 1500, dazu Abschüsse und Wellenprämien. Abschüsse
zahlen ab Welle 4 immer weniger (in Welle 12 noch 30 %), eine verlorene Linie
bringt einmalig 1500 für die neue Front. Verkaufen gibt 50 % zurück. Bauen geht
in der Bauzone der vordersten gehaltenen Linie, auch während einer Welle (dann
mit Bauzeit).

**Im Krater**: Ein Bauwerk darf so hoch stehen wie der Rand des Lochs, das Fundament reicht dann bis zu
acht Blöcke hinunter (`HOLLOW` in `shared/invasion/build.js`; auf offenem Gelände drei). Eine gezogene
Reihe und ein angesetztes Teil behalten über dem Loch die Höhe des Nachbarn. Tor und THRESHER bekommen
einen Boden unter den Durchgang. **F** füllt den Krater im Umkreis von 4 m bis zum ursprünglichen Boden
und räumt Wracks und Schutt weg (`earthworks.js`), kostenlos und in beiden Phasen, im Angriff langsamer.
Häuser, eigene Bauwerke und Stellungen der Choir bleiben stehen; um Soldaten herum wächst der Boden als
Treppe, niemand wird verschüttet.

Es gibt 18 Bauwerke:

| Bauwerk | Supply | HP | Wirkung |
| --- | ---: | ---: | --- |
| SANDBAGS | 60 | 600 | Hüfthohe Deckung, 4 m |
| WALL | 150 | 2400 | 4 m × 3 m Beton mit Schießscharten |
| STEEL WALL | 300 | 5500 | 4 m × 4 m, hält auch Panzertreffer aus |
| GATE | 300 | 3000 | 7 m breit, öffnet für Menschen, Soldaten und eigene Fahrzeuge |
| RAZOR WIRE | 80 | 300 | Bremst Bodeneinheiten |
| TANK TRAPS | 120 | 1800 | Sperrt Fahrzeuge, schwere Einheiten und Rammen |
| MINES | 200 | – | Fünf Minen |
| MG TURRET | 550 | 700 | Automatisch, gegen leichte Einheiten |
| AT TURRET | 950 | 900 | Automatisch, bevorzugt schwere Einheiten |
| RAILGUN | 1800 | – | Automatisch gegen Großgerät, 140 m, 6,5 s Takt, 1900 Schaden durch bis zu 3 Einheiten, zwei je Linie |
| AMMO CRATE | 200 | 300 | Munition und Heilung: beim Eintreffen sofort voller Gürtel (Hauptwaffe, Pistole, Granaten, Rakete), danach alle 20 s und als Tropf |
| TESLA COIL | 550 | 750 | Blitz, der durch bis zu 8 leichte und mittlere Einheiten springt, 30 m |
| FLAME TURRET | 400 | 1200 | Flammenkegel gegen Schwärme auf 17 m, Ziele brennen nach |
| MORTAR PIT | 900 | 800 | Salven aus drei Granaten auf Gruppen in 16 bis 115 m, braucht freien Himmel |
| SPRING PLATE | 250 | 450 | Schleudert kleine und mittlere Einheiten in Blickrichtung, Schwere klemmen sie, vier je Linie |
| THRESHER | 700 | 1500 | Mähtrommel in einer Lücke der Mauer, frisst Kleines, verstopft an Großem, zwei je Linie |
| WRECKING ARM | 1200 | 1100 | Kran mit Kugel an der Kette, schwingt von selbst durch die Gasse, einer je Linie |
| JUNK TREBUCHET | 850 | 850 | Wirft Wracks und Trümmer aus der Nähe auf Gruppen in 26 bis 125 m, eins je Linie |

Die letzten vier beschreibt `docs/invasion-extras/contraptions.md`.

**Feldmodule**: Jeder Geschützturm nimmt eines von zwei Modulen, gekauft am stehenden Turm im Baumodus (G und H, auf dem
Gamepad Steuerkreuz rechts, am Handy antippen). Das andere ersetzt es. Das Modul zählt beim Verkauf mit und kommt beim
Wiederaufbau zurück.

| Turm | Modul 1 | Modul 2 |
| --- | --- | --- |
| MG TURRET | TWIN FEED (300): zweiter Lauf, doppelt lange Feuerstöße | FLAK FUSE (300): Geschosse platzen in der Luft, Flieger zuerst |
| AT TURRET | SABOT (450): schneller, härter, 96 m, keine Sprengwirkung | HE SHELLS (400): große Sprengwirkung gegen Infanterie |
| TESLA COIL | LONG COIL (300): 41 m, springt weiter | OVERLOAD (350): härter, lähmt auch mittlere Einheiten |
| FLAME TURRET | HIGH PRESSURE (250): schmaler Strahl, 25 m | NAPALM GEL (250): brennt lange nach |
| MORTAR PIT | CLUSTER (400): sieben kleine Granaten | HEAVY SHELL (450): eine schwere Granate |
| RAILGUN | FAST CAPACITORS (800): fast doppelter Takt | OVERCHARGE (900): langsamer, durchschlägt eine ganze Kolonne |

**Was wozu gut ist**: Im Baumodus steht über den Bauwerken eine Zeile zum gewählten Stück: was es tut, wogegen es hilft und welche
Module es später nimmt (`public/js/invasion/build/notes.js`). Wer im Aufbau vor einem fertigen Turm ohne Modul steht und es bezahlen
kann, liest dort „UPGRADE MG TURRET“ mit der Taste für den Baumodus. Der Hinweis verschwindet nach drei eigenen Einbauten. Das
Feldhandbuch hat dafür einen eigenen Schritt (`tutorial/steps.js`).

Ein Turm wird sichtbar montiert: Drohnen schweißen die Verkleidung von unten nach oben, der Geschützkopf kommt an Seilen
und rastet ein. In der Bauphase schießt der Turm sofort, während einer Welle dauert die Montage so lang wie die Bauzeit.

**Standardbefestigung**: Jede Linie bringt links und rechts der drei Wege einen leichten Gürtel aus Sandsäcken, Draht und
Panzersperren mit. Er kostet nichts, bringt beim Abräumen nichts, zählt nicht zur Obergrenze und hält weniger aus als
Selbstgebautes. Zu Beginn jeder Bauphase ersetzen die Pioniere, was fehlt. Im Angriff schert ein Teil der Kolonne als
**Abrisstrupp** aus und reißt den Gürtel ein, eigene Sandsäcke, Drähte und Sperren in der Nähe auch.

**Mauern brechen in Stufen**: über 66 % heil, unter 66 % Risse und
abplatzende Kanten, unter 33 % fallen Steine heraus und es entstehen Löcher,
bei 0 % stürzt das Segment in Trümmern ein und hinterlässt einen begehbaren
Schutthaufen. Ein Einbruch löst Sirene, Banner `BREACH · LINE n <NORTH|CENTER|SOUTH>`
und einen Richtungspfeil aus. Reparatur mit dem Bauwerkzeug, kostet Supply.

## Störfeuer und Artillerie

**Störfeuer** macht keinen Schaden, aber Panik: Alle paar Sekunden pfeifen Leuchtspurgeschosse an den Ohren vorbei oder Flak
platzt über dem Graben, mit jeder Welle öfter. Die Panik kommt vom Server und ist wie bei jedem Beinahetreffer gedeckelt.
Hinter Deckung passiert nichts. Zahlen: `STRAY` in `server/modes/conquest/invasion/strayfire.js`.

**Batterien** hinter der Forge schießen ab Welle 2 in jedem Angriff (erst alle 40, am Ende alle 16 Sekunden), ab Welle 5 manchmal
auch in der Bauphase. Jede Granate zeigt mindestens 2,4 Sekunden vorher ihren Ring, Dächer halten sie auf.

| Muster | Was passiert | Antwort |
| --- | --- | --- |
| Feuerwalze | Reihen wandern einen Weg entlang zum Posten | Seitlich vom Weg weg |
| Jagd | Ein Schuss daneben, einer näher, dann alle auf den, der stehen blieb | Nach dem ersten Einschlag die Stellung wechseln |
| Geschütze | Fünf schwere Granaten auf einen Turm oder eine Mauer | Weg vom Turm, danach reparieren |
| Kessel | Ein Ring mit einer Lücke, dann die Mitte | Durch die Lücke raus |

Jede Batterie gehört zu einer Seite. Wer deren Fabrikator zerstört, bringt sie zum Schweigen, solange die Seite zu ist.
Zahlen: `BARRAGE` in `server/modes/conquest/invasion/barrage.js`.

## Support-Abrufe

Zehn Abrufe, bezahlt aus der Teamkasse; jeder Soldat hat vier davon dabei ([Ausrüstung](#ausrüstung)).
BELL DROP, FREIGHT 404, DECOY REGIMENT und HORNETS stehen in [invasion-extras/calls.md](invasion-extras/calls.md).

| Abruf | Supply | Abklingzeit | Wirkung |
| --- | ---: | ---: | --- |
| AIRSTRIKE | 300 | 60 s | Bombenteppich entlang der Blickrichtung |
| ORBITAL LANCE | 450 | 120 s | 3,5 s Warnring, dann Einschlag mit 12 m Radius |
| RESUPPLY | 250 | 45 s | Kiste am Fallschirm: Munition, Heilung |
| SENTRY POD | 500 | 90 s | Kapsel schlägt ein und wird zum Geschütz für 90 s |
| NAPALM RUN | 550 | 75 s | Jet legt einen 48 m langen Brandstreifen, der 10 s Schaden macht (Panzerung zählt) |
| EMP STRIKE | 400 | 90 s | Gegner in 18 m stehen 5 s still, Flieger stürzen zu Boden und nehmen Fallschaden |

## Fahrzeuge und Verbündete

An jeder gehaltenen Linie stehen Conquest-Fahrzeuge auf Pads (Panzer, Jeep,
AT-Jeep, Gunship), mit Respawn. Das GUNSHIP ist einsitzig fliegbar: 30-mm-Kanone,
24 Raketen und 4 Hellfires auf dem Fadenkreuz, ein zweiter Sitz hat eine
Bauchkanone. Panzer haben statt AP eine Railgun (2200 Schaden durch bis zu 6
Einheiten, 6 s Ladezeit). CANTOR, SERAPH, ACOLYTE, CARILLON, VIGIL und die Wachen der
Fabrikatoren schießen auf Flugzeuge (siehe [Rauch und Luft](#rauch-und-luft)). Verbündete KI-Soldaten füllen das Team auf,
verteidigen die vorderste Linie und schießen auf die Choir.

Die Verbündeten hören auf den Funk: **Y** auf einen Gegner bündelt ihr Feuer für 12 s,
**Y** auf den Boden schickt die nähere Hälfte für 45 s dorthin, und das Comm-Rad kennt
HOLD THERE, FOLLOW ME und NEGATIVE (hebt auf). Auf NEED MEDIC, AMMO und REPAIR kommt
einer, und der Marker sagt, wer. Pioniere reparieren kostenlos, aber langsam (im Angriff
halb so schnell). Sie bauen nichts Neues und besetzen keine Türme. Zahlen: `allies/rules.js`.

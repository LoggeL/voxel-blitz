# GRAND BERTHA

Ein Eisenbahngeschütz hinter der Front. Die Mannschaft lädt es gemeinsam, eine Person richtet es, und dann fällt ein
einziger Schuss, höchstens einer pro Welle.

## Was es tut

- **Laden.** Die Leiste über der Hotbar füllt sich mit dem, was die Mannschaft leistet: gehaltene Wellen, Schaden an
  schweren Maschinen, Belagerungsmaschinen und Bossen, eingesammelte Kerne. Infanterie zählt nicht, Bertha selbst auch nicht.
- **Feuerleitstand.** `I`, am Controller `Back` halten und Steuerkreuz hoch, am Telefon ein Tipp auf die Leiste (quer liegt sie unten neben dem Stick). Der Blick geht
  von hoch oben auf das Schlachtfeld, der eigene Soldat bleibt schutzlos im Graben stehen. Maus, Stick, WASD oder Finger
  schieben die Marke, 1–3, Mausrad oder `X` wechseln die Granate, LMB / RT / FIRE schießt, RMB / `B` / LEAVE geht zurück. Alle
  anderen sehen Ring, Kern und Lichtnadel am Boden, dazu den Zähler in der Leiste. Wer im Ring steht, wird gewarnt.
- **Der Schuss.** 3 s richtet die Crew, dann blitzt der Kamm hinter der Linie, der Boden bebt, der Donner kommt nach, die
  Granate zieht 4,5 s lang hörbar über den Graben. Die Druckwelle läuft mit 58 m/s nach außen, durch Gras, Trümmer und Maschinen.
- **Bots** überlassen sie den Menschen. Steht 25 s lang kein Mensch mehr auf den Beinen, feuert während des Angriffs ein Bot
  HIGH EXPLOSIVE auf den dichtesten Haufen, aber nie näher als 24 m an eigenen Leuten.
- **Das Geschütz** steht auf einem Viadukt am Nordrand, 185 m westlich des Postens, der gehalten wird. Fällt die Linie, fährt
  es mit Dampf zur nächsten Stellung. Aus den Gräben ist es je nach Standort zu sehen, aus Häuserschluchten nur Blitz und Rauch.

## Granaten

| Granate | ab | Wirkung | Radius |
| --- | --- | --- | --- |
| HIGH EXPLOSIVE | sofort | 7500 Schaden im Kern, 7 % am Rand; Krater 11 m, 5 tief; wer überlebt, fliegt | 30 m, Kern 11 m |
| SHOVEL | Welle 3 gehalten | 6000 im Kern; Grube quer zum Weg, etwa 19 × 7 m, 7 tief, Rampen an beiden Enden | 15 m, Kern 7 m |
| CHOIRMASTER'S OWN | erster ABBOT gefallen | Maschinen kämpfen 9 s gegeneinander, Bosse taumeln 3 s; tötet nur im Kern | 28 m, Kern 5 m |

## Zahlen

- Ladung in Prozent: Welle gehalten 16, Linie verloren 8, je 45 000 Schaden an großen Maschinen 100, Kerne 3 / 6 / 12.
  Schaden und Kerne werden durch `teamScale(Menschen)` geteilt. Überschlag allein: bereit in Welle 6, 9–10 und 11–12.
- Bosse verlieren ein bis zwei Teile auf der getroffenen Seite und höchstens 16 % Gesundheit.
- Soldaten: höchstens 72 Schaden, mindestens 9 HP bleiben, bis 25 m werden sie geworfen.
- Eigene Mauern: HIGH EXPLOSIVE bis 15 m 2600, SHOVEL bis 8 m 2600, Glocke bis 5 m 500. Eigene Fahrzeuge bis 15 m: 420, nach außen abnehmend.
- Kosten: schlechtester Tick des Einschlags in 90 Maschinen etwa 7 ms CPU-Zeit auf dem Mac. Höchstens neun Maschinen und
  130 Blöcke pro Tick. Das Flussfeld wird danach einmal neu gerechnet, neben der Grube bleiben 6 m begehbar.

## Was dagegen spricht

Ein Schuss pro Welle, 7,5 s zwischen Befehl und Einschlag, der Richtende ist blind für seine Umgebung (unter 30 HP fällt er
aus dem Leitstand), und eigene Mauern im Ring sind weg. Die SHOVEL-Grube hält auch eigene Fahrzeuge auf.

## Debug

`inv:debug:x:bertha_ready` (voll, alle Granaten, Wellensperre weg) · `bertha_charge_<Prozent>` · `bertha_fire_<x>_<z>[_he|_shovel|_bell]`
· `bertha_bots` (Wartezeit der Bots überspringen). Test: `node tools/invasion/x-bertha-test.mjs`.

## Klänge

Alle synthetisch in `public/js/invasion/audio/extras/bertha.js`, noch von niemandem gehört.

| Name | Rolle | Länge | Stimmung |
| --- | --- | --- | --- |
| berthaReady | geladen, vom Kamm her | 3 s | Dampfhorn in zwei Tönen, Verschluss fällt zu |
| berthaOptics | Blick durch den Leitstand auf, zu, Granate gewechselt | 0,5 s | Relais und Glas |
| berthaLay | die Crew richtet | 3 s | Motoren unter Last, Zahnkranz |
| berthaCount | Zähler 3, 2, 1 | 0,3 s | Feuerglocke im Funk |
| berthaShot | Abschuss, verzögert | 5 s | dünner Riss, dann rollt es durch das Tal |
| berthaPass | Granate über dem Kopf | 4 s | Güterzug am Himmel |
| berthaImpact | HIGH EXPLOSIVE | 6 s | weißer Schlag, Boden sackt weg, Echo |
| berthaBuried | SHOVEL | 5 s | dumpf, dann rutscht Erde |
| berthaBell | CHOIRMASTER'S OWN | 7 s | riesige, leicht verstimmte Glocke |
| berthaRing | zu nah am Einschlag | 2–6 s | Ohrensausen |
| berthaClods | Erde kommt herunter | 3 s | Brocken ringsum |
| berthaMove | Stellungswechsel | 3 s, wiederholt | Schienenstöße, Dampf |

## Offen

- Balance ungespielt: Ladegeschwindigkeit und Zahl der Schüsse sind gerechnet, nicht erlebt.
- Klänge ungehört. Der Leitstand am Controller ist nur gelesen, nicht mit einem Gerät geprobt.

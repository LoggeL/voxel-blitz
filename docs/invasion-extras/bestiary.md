# Bestiarium: TITHE, ROSARY, MIMIC

Drei Einheiten des Eisernen Chors, die den Takt einer Welle brechen. Jede zwingt das Team, kurz etwas anderes zu tun:
hinterherrennen, aus der Bahn gehen, genau hinsehen.

| | TITHE | ROSARY | MIMIC |
| --- | --- | --- | --- |
| Rolle | Dieb | Kugelkette | falsche Kiste |
| Ab Welle | 3 | 5 | 4 |
| Panzerung, Leben | leicht, 620 | mittel, 260 je Kugel | mittel, 380 |
| Tempo | 5,4 hin, 6,3 leer bis 5,3 voll zurück | 4,4 rollend, bis 9,5 bergab und im Ansturm | 5,2 |
| Kosten im Wellenbudget | 10 | 32 je Kette | 9 |
| Schwachstelle | Münzschublade hinten (x2,2) | offene Naht (x2,4) beim Würgen und wenn benommen | Rachen (x2,4) |
| Teile | Pfeife 45, Deckel 120, Beine 100 | Kupplung 70 je Kugel | Oberkiefer 130, Beinpaare je 75 |

Zahlen: `shared/invasion/units/<id>.js`, Verhalten `server/modes/conquest/invasion/units/behaviors/<id>.js`
(`TITHE`, `ROSARY`, `MIMIC`), Münzen und Kennzeichen `shared/invasion/extras/bestiary.js`.

## TITHE
- Schleicht am Rand des Vorstoßes herein und sucht das Nächste, was sich lohnt: liegende Kerne, Munitionskisten, sonst den
  Kommandoposten. Schaufelt 1,7 s und nimmt 60 + 10 je Welle aus der Kasse (je weiterem Spieler +30 %). Eine ausgeraubte
  Kiste gibt 20 s lang nichts aus. Höchstens zwei Griffe, dann läuft es auf dem eigenen Weg nach Hause.
- Beladen sieht es jeder: Lichtsäule, Marke mit Betrag und Entfernung (am Bildschirmrand geklemmt), Banner, Funkspruch.
- Jeder Treffer schlägt Münzen heraus (Anteil am Leben mal 0,8). Münzen liegen 25 s, wer darüberläuft, bringt sie zurück.
- Stirbt es, platzt es: der Rest plus 25 % Zinsen (höchstens 60) liegt am Boden. Kommt es heim, ist die Beute weg.
- Gegenmittel: Pfeife ab, dann weicht es nicht mehr aus. Beine ab, dann humpelt es (x0,62). Deckel ab, dann verliert es
  bei jedem Schritt Münzen.
- Münzen sind verschobener Nachschub, keine Einnahme. Neu sind nur die Zinsen und die 60 für den Abschuss: allein in Welle 5
  zusammen 87, höchstens 120 (gewöhnliche Gegner zahlen etwa 8 je Kostenpunkt, hier also 80). Dafür kostet jedes entkommene
  TITHE die ganze Beute.

## ROSARY
- 6 Kugeln allein, +1 je weiterem Menschen, höchstens 9. Die vorderste denkt, die anderen laufen in ihrer Spur.
- Rollt über Soldaten (20 + 2,2 je m/s, Rückstoß) und leichte Sperren. An Mauern klopft jede Kugel einmal an.
- Ansturm auf Soldaten in 5 bis 19 m Entfernung: 0,75 s Anlauf auf der Stelle, dann geradeaus dorthin, wo er stand.
- Türme: legt sich herum und drückt mit 14 Schaden je Kugel und Sekunde (ein MG-Turm hält gut 8 s). Die Nähte stehen offen.
- Gegenmittel: Kupplung oder eine Kugel zerschießen. Beide Hälften rollen 4 bis 5 s unkontrolliert weiter, prallen ab und
  überfahren auch den Chor (170 Schaden). Danach: drei und mehr Kugeln sind 3 s benommen und fangen sich, eine oder zwei gehen hoch.
- Drei eigene Einheiten mit einer Hälfte erwischt: Trick `rosary_strike` an `overkill`.

## MIMIC
- Sieht aus wie eine Munitionskiste oder ein Stück Sandsack. Läuft mit dem Vorstoß an und faltet sich in der Nähe der Linie
  zusammen, wenn kein Mensch hinsieht. Ab Welle 5 steht außerdem in 70 % der Bauphasen eines (ab 3 Menschen zwei) an der Front.
- Immer erkennbar: Es atmet (sichtbar, unter 15 m hörbar), alle 5,4 s öffnet sich ein Spalt mit Bernsteinlicht, es steht
  9 bis 17 Grad schief, und seine Antenne ist geknickt. Radar, Zielhilfe, Kontaktkarte, Zähler und Bots halten es für echt.
- Beißt ab 2,35 m Abstand nach 0,42 s Ansage (44 Schaden). Im Angriff entfaltet es sich hinter einem abgewandten Rücken.
- Gegenmittel: aus der Entfernung anschießen. Der erste Treffer zählt x2,2 und lässt es 1,7 s offen liegen (Trick
  `mimic_caught`). Oberkiefer ab: Biss x0,4. Beide Beinpaare ab: Es bleibt liegen und schnappt nur noch.
- Das erste eines Spiels kündigt der Funk an, bevor es jemanden beißt.
- Ein getarntes MIMIC hält keine Welle auf und verschwindet ungesehen, wenn die Front weiterzieht.

## Wellen
TITHE in 3, 6, 7, 8, 9, 10, 11; MIMIC in 4, 6, 7, 9, 11; ROSARY in 5, 7, 9, 12. Die Budgets sind unverändert, die drei
verdrängen anderes. Planvergleich über 80 Ziehungen je Welle: gleiche Kosten, Nachschub höchstens 4 % weniger, Leben
aller Einheiten allein 0 bis 4 %, zu viert 0 bis 7 % mehr (alle Kugeln einer Kette gezählt).

## Netz und Kosten
- Zustand `x.bestiary`: `t` Diebe mit Beute, `r` Ketten von vorn nach hinten, `c` liegende Münzen. Fehlt, wenn nichts da ist.
- Kennzeichen in der Einheitenzeile: 8 und 16 (`MARK_A`, `MARK_B`).
- Ereignisse `x_bestiary_`: `rob`, `away`, `burst`, `coin`, `take`, `bowl`, `knock`, `coil`, `snap`, `planted`, `unfold`, `caught`.
- Server: 0,03 bis 0,09 ms je Tick im Mittel mit 120 Einheiten, einer Kette, einem Dieb und 30 Münzen, Verhalten eingerechnet.
  Auf einem voll belegten Rechner misst die Wanduhr mehr; der Test wertet deshalb die ruhigste von zehn Sekunden.
- Client: höchstens 4 zusätzliche Zeichenaufrufe (Münzen 2, Kabel 1, Lichtsäule 1), keine, wenn nichts da ist.

## Debug
`inv:debug:spawnat:<tithe|rosary|mimic>_<x>_<z>`, `inv:debug:x:bestiary_plant` (ein MIMIC an die Front),
`_crate` und `_bags` (getarntes MIMIC 6 m voraus), `_tithe` (beladen, 14 m voraus), `_coins`.
Test: `node tools/invasion/x-bestiary-test.mjs`. Nahaufnahme: `capture-unit.mjs mimic --state idle --flags 24 --out ...`
(`--flags` setzt die Kennzeichen).

## Klänge

Alle 16 [Rezepte](../../public/js/invasion/audio/extras/bestiary.js) wurden mit Spielwerten gerendert und abgehört.
11 nutzen die [Klangbank](../audio/invasion-sounds.md#bestiary). Fehlt eine Aufnahme, spielt das vollständige Syntheserezept.
Bei `Synthese` erzeugt das Spiel den Klang immer selbst.
Die Zeiten gelten für typische Spielwerte und schließen den Ausklang ein.

| Name | Rolle | Länge | Stimmung | Aufnahmegruppe oder Synthese |
| --- | --- | --- | --- | --- |
| `bestiarySqueal` | TITHE weicht aus | 0,48 bis 0,63 s | überblasene kleine Orgelpfeife, empört | `bestiary-squeal` |
| `bestiaryMute` | Pfeife abgeschossen | 0,95 s | letzter Ton rutscht weg | Synthese |
| `bestiaryRattle` | Beute im Bauch, alle 0,34 s | 0,4 s | Blechdose mit Münzen | `bestiary-take` |
| `bestiaryCoin` | Münze landet | 0,34 s | heller Doppelklang | Synthese |
| `bestiaryTake` | eigene Münze eingesammelt | 0,29 s | kurze Belohnung | `bestiary-take` |
| `bestiaryRob` | Beute eingeschaufelt | 0,82 s | zwei Griffe ins Geld, Deckel zu | `bestiary-take`, `bestiary-chomp` |
| `bestiaryAway` | entkommen, weit hörbar | 1,15 s | selbstzufriedene Kadenz | Synthese |
| `bestiaryBurst` | geplatzt | 1,04 s | Knall, dann Münzregen | `bestiary-burst` |
| `bestiaryBowl` | Kugel trifft jemanden | 0,34 s | dumpfer Schlag, Kegel | `bestiary-knock` |
| `bestiaryKnock` | Kugel gegen Mauer | 0,48 s | harter Gehäuseschlag mit Holzanteil | `bestiary-knock` |
| `bestiaryCoil` | Kette zieht sich um einen Turm | 1,51 s | Seil unter Last, Mauerwerk knackt | `contraptions-creak` |
| `bestiarySnap` | Kette reißt | 0,9 s | Peitsche und tiefer Saitenton | `bestiary-snap` |
| `bestiaryBreath` | getarntes MIMIC, alle 3,1 s, nur nah | 2,13 s | Schlafatem in Holz | Synthese |
| `bestiaryUnfold` | MIMIC entfaltet sich | 1 s | Riegel, Scharnier, Knurren | `bestiary-unfold` |
| `bestiaryChomp` | Biss | 0,28 s | Kiefer und Splitter | `bestiary-chomp` |
| `bestiaryYelp` | beim Tarnen erwischt | 0,67 s | erschrockenes Jaulen | Synthese |

## Offen
- Nicht mit Menschen gespielt: Trefferquote auf ein fliehendes TITHE und die Häufigkeit gepflanzter MIMICs brauchen ein Gefühl.
- Allein auf der Karte ist ein TITHE am Kommandoposten kaum einzuholen, wenn man vorn an der Mauer steht. Die Bots schießen mit.

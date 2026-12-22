# EVENSONG, das Orgelluftschiff

Siebzig Meter Luftschiff mit einer Orgel unter dem Bauch. Es kommt in zwei Wellen einer Partie aus den Wolken über der
Forge, spielt dabei, fliegt quer über den Graben und ändert den Kampf, solange es oben ist. Welle und Seite kommen aus
dem Match-Seed: eine aus 5 bis 7, eine aus 8, 9 oder 11 (nie zusammen mit einem Boss). Es zählt nicht als Gegner, der
eine Welle offen hält, und wenn die Welle vorbei ist, dreht es ab.

Zahlen: `shared/invasion/extras/airship.js` und `shared/invasion/units/evensong.js`. Server:
`server/modes/conquest/invasion/extras/airship/`. Client: `public/js/invasion/extras/airship/`, Modell
`units/models/evensong.js`. Test: `node tools/invasion/x-airship-test.mjs`.

## Was es tut

- **Scheinwerfer (2).** Lichtkreise von 3,1 m wandern über den Graben. Wer 1,3 s darin steht (der Rand schließt sich
  um ihn), ist 7 s markiert: drei Haubitzgranaten im Abstand von 0,95 s, je mit Ring und 2,3 s Flugzeit, und der Chor
  sieht ihn auf halbe Entfernung. Gegenmittel: weglaufen (die Lampe folgt mit 4,3 m/s), Dach, Mauer, Rauch, Lampe
  zerschießen (130 HP, geht mit dem Gewehr).
- **Glocken (8).** Der Schacht klappt 2,6 s vorher auf, dann fallen vier Glocken im Abstand von 2,3 s, jede mit Ring,
  Pfeifen und 2,5 s Fallzeit (Radius 5 m, 84 Schaden, 620 an Bauten, 150 an Einheiten, auch am Chor). Der Schacht ist
  nur offen verwundbar: wer ihn dann zerstört, lässt den Rest oben hochgehen (minus 10 % Rumpf, Zelle 4 brennt).
  Wer genau in der Mitte steht (1,1 m), steht danach unverletzt in der Glocke.
- **Sänger am Seil.** Zweimal je Überflug (bei 30 und 68 %) lässt die Gondel 3 + 1 je Mensch (höchstens 7) hinter der
  Mauer herunter. Am Seil sind sie leichte Ziele. Ohne Gondel reißen die Seile, sie fallen (80 % Schaden). Sie geben
  keinen Nachschub.

## Module

| Teil | HP | Folge |
| --- | --- | --- |
| Motor (4) | 760 | je einer weniger: langsamer, zieht zur toten Seite; eine Seite tot: es kreist; alle tot: es treibt |
| Scheinwerfer (2) | 130 | dunkel |
| Glockenschacht | 1100, nur offen | Glocken gehen im Schacht hoch |
| Gondel | 1000 | keine Sänger, Seile reißen, Ruder klemmt, Lampen schwenken blind |
| Gaszelle (5) | 1000 | siehe unten |

HP steigen um 50 % je weiteren Menschen, dazu die Schwierigkeit. Rumpf 9000.

**Gas:** Kugeln machen Löcher (bis höchstens 60 % einer Zelle, ab 28 % leckt sie), anzünden können sie nicht. Eine
lecke Zelle brennt schon bei 60 Hitze (eine Granate, eine Rakete, Napalm), eine dichte erst bei 420. Sie brennt 6,5 s,
steckt nach 3,6 s lecke Nachbarn an und nimmt 24 % des Rumpfs mit. Bei drei verbrannten Zellen oder leerem Rumpf stürzt
es ab. Das Gewehr bereitet also vor, Feuer beendet es; AT-Türme, Flak-Zünder und Fahrzeuge treffen alles.

**Rufe:** Luftschlag und Napalm platzen auf der Hülle, wenn sie im Weg ist. EMP: 6 s ohne Motoren, Lampen und Strom,
alle Glocken fallen auf einmal. Lanze: durchschlägt die Zelle darüber und zündet sie.

## Absturz

Zehn Sekunden, das Bodenfeld (15 x 64 m) ist die ganze Zeit markiert. Wohin, entscheidet, wer schießt: brennt der Bug
zuerst, taucht es nach vorn weg (+20 m), brennt das Heck, rutscht es zurück (-26 m), fehlende Motoren drehen es zur
Seite. Nach 3 s bricht es in zwei Teile. Am Boden sieben Explosionen in 1,9 s über die ganze Länge (120 Schaden, 850 an
Bauten, 1100 an Einheiten, Freund wie Feind), danach 14 s Feuer. Es bleiben bis zu 20 Rippenfüße aus Stahl (zwei Blöcke
hoch, daneben einer) als Deckung bis zum Ende der Welle, mindestens 25 s. Posten, Aufmarsch- und Fahrzeugplätze bleiben
frei, zwischen den Füßen passt jede Einheit durch.

Wer es herunterholt, bekommt den Abschuss und den Trick `icarus`. Kümmert sich niemand, dreht es nach dem Lauf ab und
verabschiedet sich mit einem vergnügten Nachspiel.

## Debug

`inv:debug:x:airship_go` (kommt), `airship_run` (an den Anfang des Laufs), `airship_open`, `airship_ropes`,
`airship_fire_<1-5>`, `airship_down` oder `airship_down_<1-5>` (Zelle, die zuerst brannte), `airship_leave`,
`airship_clear` (Wrack weg), `airship_<Teil>`: `enginePF enginePA engineSF engineSA lampBow lampAft rack gondola cell1`
bis `cell5`.

## Kosten

Server 0,003 bis 0,025 ms je Tick, solange es da ist. Keine Punktlichter. Ist es da, 24 Zeichenaufrufe für das Schiff
und bis zu 5 für Licht, Schatten, Glocken und Seile; ist es weg, keine.

## Klänge

Alle 15 [Rezepte](../../public/js/invasion/audio/extras/airship.js) wurden mit Spielwerten gerendert und abgehört.
13 nutzen die [Klangbank](../audio/invasion-sounds.md#airship). Fehlt eine Aufnahme, spielt das vollständige Syntheserezept.
Bei `Synthese` erzeugt das Spiel den Klang immer selbst.
Die Zeiten gelten für typische Spielwerte und schließen den Ausklang ein.

| Name | Rolle | Länge | Stimmung | Aufnahmegruppe oder Synthese |
| --- | --- | --- | --- | --- |
| `airshipVerse(n, leck)` | drei Orgelstrophen im Wechsel, mit jedem Leck tiefer und dunkler | 7,6 s + 0,1 s Ausklang | feierlich, d-Moll, langsam | `airship-pedal`, `airship-manual`, `airship-solo` |
| `airshipPostlude` | Abflug ohne Gegenwehr | 6,9 s | heiter, frech, ein falscher Ton vor dem Schlussakkord | `airship-pedal`, `airship-manual`, `airship-solo` |
| `airshipDying(s)` | Sterbeakkord über den ganzen Fall | Fallzeit, meist 10 s | Pfeifen sacken einzeln ab, sechs kurze Luftstöße | `airship-dying` |
| `airshipFall(s)` | Pfeifen der fallenden Glocke | Fallzeit, meist 2,5 s | fallend, warnend | `airship-fall` |
| `airshipDong(n)` | Aufschlag einer Glocke, acht Tonhöhen | 3,1 bis 4,65 s | Erde, Eisen, tiefer Glockenton | `airship-dong` |
| `airshipInside` | dieselbe Glocke von innen (nur für den darin) | 5,24 s | dumpf, überwältigend, danach Ohrenpfeifen | `airship-inside` |
| `airshipPeal(n)` | Glocken gehen im Schacht hoch | 2,64 bis 3,24 s | Aufprall und gestaffeltes Geläut | `airship-dong` |
| `airshipShutters(auf)` | Klappen des Schachts | 1,39 oder 1,63 s | Kette, Ratsche, Anschlag | `contraptions-winch` |
| `airshipMark` | man ist markiert (im Kopf) | 1,26 s | zwei helle Schläge, tiefer Ton dahinter | Synthese |
| `airshipWinch` | Seilwinden | 3 s | mechanisch | `contraptions-winch` |
| `airshipSnap` | Seile reißen | 0,9 s | peitschend | `bestiary-snap` |
| `airshipLeak` | Zelle bekommt ein Loch | 2,76 s | Zischen mit Pfeifton | Synthese |
| `airshipIgnite` | Zelle fängt Feuer | 2,24 s | Einatmen, dann Stichflamme | `airship-ignite` |
| `airshipGroan` | Gerippe biegt sich, bricht, fällt zusammen | 2,89 s | Metall, klagend | `airship-groan` |
| `airshipCrash(s)` | Aufschlag, danach die letzten Pfeifen einzeln | Bruchzeit + 4,09 s | schwer, am Ende eine Pfeife, die nicht aufhört | `airship-crash` |

## Offen

- Balance ungespielt (Leben der Zellen, Tempo der Lampen, Häufigkeit).

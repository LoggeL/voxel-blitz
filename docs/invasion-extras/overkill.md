# Overkill: das Stilometer

Jeder menschliche Soldat hat einen Rang. Abwechslung und Wagemut heben ihn, Stillstand und Wiederholung lassen ihn
fallen. Der Server erkennt Tricks an dem, was die Schadenskette ohnehin meldet, und benennt sie. Zahlen und Namen stehen
in `shared/invasion/extras/overkill.js`, die Erkennung in `server/modes/conquest/invasion/extras/overkill/tricks.js`.

## Ränge

| Rang | Wort | ab Punkten | Verlust je Sekunde |
|---|---|---|---|
| D | DULL | 0 | 2 |
| C | CRUDE | 60 | 4 |
| B | BRUTAL | 140 | 6 |
| A | AWFUL | 250 | 9 |
| S | SACRILEGE | 390 | 13 |
| SS | SCHISM | 560 (Ende bei 640) | 17 |

- Abschuss: leicht 10, mittel 22, schwer 55, Belagerung 110, Boss 250. Ein abgeschossenes Teil gibt 6.
- Langeweile: Jeder der letzten 6 Abschüsse mit derselben Waffe nimmt dem nächsten 30 %, bis auf 10 %.
- Unterstützungsrufe zählen 35 %. Gebaute Geschütze und die Sentry zählen nicht.
- Der Verlust beginnt 2,2 s nach der letzten Tat. Ein verlorener Lebenspunkt kostet 0,5, der Tod lässt 35 % übrig.
- Taten im Abstand von höchstens 5 s bilden die Kette (`x14`).
- Gespielt wird nur im Angriff. Jede Bauphase beginnt wieder bei D. Bots haben kein Meter.

## Tricks

| Trick | Wofür | Punkte | Nachschub höchstens |
|---|---|---|---|
| BOWLING | ab 3 Überfahrenen, erneut bei 6 und 10 (Abstand je höchstens 1,8 s) | 90 + 12 je weiterem | 12 |
| RETURN TO SENDER | Tod durch Munition oder Explosion des Chors, die der Soldat ausgelöst hat | 45 | 6 |
| SKEET | Flieger mit etwas erlegt, das nicht dafür gedacht ist (Panzergranate, Handgranate, Messer ...) | 60 | 8 |
| TIMBER | von Turm oder Mauer erschlagen, erneut bei 4 und 8 | 100 + 14 | 12 |
| DOMINO | 2, 4, 6 tödliche Folgeexplosionen im Abstand von höchstens 2,6 s | 110 + 20 | 12 |
| CLOSE SHAVE | Abschuss zu Fuß mit höchstens 12 Lebenspunkten | 80 | 8 |
| LETTER OPENER | schwere Maschine im Nahkampf erledigt | 150 | 20 |
| HOLE IN ONE | Granate oder Geschoss höchstens 0,9 m neben einer offenen Schwachstelle (ab mittlerer Panzerung, mindestens 12 % Schaden) | 100 | 12 |
| LEFTOVERS | Einheit erledigt, der alle Teile (mindestens 2) fehlen | 45 | 6 |
| HIGH DIVE | Abschuss im Fall ab 9,5 m/s oder am Fallschirm | 75 | 8 |
| BAPTISM | in den letzten 9 s selbst verwundet, dann von Flut oder Brückensturz geholt | 70 | 8 |
| GRAVEDIGGER | Abschuss bis 9 s nach dem eigenen Tod | 120 | 12 |
| FRIENDLY LIGHTNING | von der Entladung einer MOTH erschlagen | 80 | 8 |
| SPECIAL DELIVERY | abgeschossener Flieger fällt auf seine Leute | 110 | 12 |
| CONGREGATION | 5, 10, 15 in einer Explosion | 90 + 10 | 12 |
| NEEDLEWORK | 3, 5, 7 mit einem Schuss | 100 + 20 | 12 |
| LONG DISTANCE | Handwaffe ab 140 m, zu Fuß | 45 | 6 |
| CUT SHORT | schwere Maschine, während sie ausholt | 70 | 10 |
| WHOLE TOOLBOX | 4 verschiedene Waffen in 14 s | 90 | 10 |

Für andere Extras reserviert: `homerun`, `bellhop`, `allaboard`, `express`, `shortcircuit`, `boarding`, `icarus`,
`bigone`. Aufruf: `policy.extras.get('overkill')?.trick(playerId, 'homerun')`. Das liefert `false` außerhalb des
Angriffs, für Bots und für unbekannte Namen.

Derselbe Trick ist innerhalb von 45 s nur noch 60, 35 und 20 % wert. Nachschub gibt es höchstens zur Hälfte dessen, was
die beteiligten Maschinen eingebracht haben, und höchstens 60 je Soldat und Welle. Erfahrungspunkte gibt es keine.

## Ganz oben

- **ALL STOPS OUT**: Wer SS erreicht, lädt 12 s lang doppelt so schnell nach. Alle sehen Orgelpfeifen auf seinem Rücken,
  die bei jedem Schuss Feuer spucken, und hören eine Pfeife je Schuss. Danach fällt das Meter auf 300 (A), der nächste
  Lauf ist frühestens nach weiteren 25 s möglich. Der Tod beendet ihn sofort.
- **TUTTI**: 3 lebende Soldaten gleichzeitig auf S oder höher (bei weniger Menschen alle; allein zählt erst SS). Die
  ganze Linie samt Bots lädt 10 s lang doppelt so schnell, dazu einmal 40 Nachschub. Danach 90 s Pause.
- Am Ende der Welle nennt ein Banner den Trick der Welle und wem er gelang. Der Abschlussbericht zeigt BEST TRICK und
  BEST RANK.

Gegenmittel braucht das Extra nicht: Es macht den Chor nicht stärker. Gegen Dauerfeuer hilft die Langeweile, gegen das
Sammeln von Nachschub die Obergrenze je Welle.

## Debug

`inv:debug:x:overkill_<Wort>`: `d c b a s ss` setzt den Rang und hält das Meter an, `go` lässt es weiterlaufen,
`<trick>` oder `<trick>_<Anzahl>` vergibt einen Trick, dazu `stops`, `tutti` und `wave` (Banner der Welle).

## Klänge

Alle 8 [Rezepte](../../public/js/invasion/audio/extras/overkill.js) wurden mit Spielwerten gerendert und abgehört.
5 nutzen die [Klangbank](../audio/invasion-sounds.md#overkill). Fehlt eine Aufnahme, spielt das vollständige Syntheserezept.
Bei `Synthese` erzeugt das Spiel den Klang immer selbst.
Die Zeiten gelten für typische Spielwerte und schließen den Ausklang ein.

| Name | Rolle | Länge | Stimmung | Aufnahmegruppe oder Synthese |
| --- | --- | --- | --- | --- |
| `overkillTrick` | Trick wird benannt, höher bei wertvolleren | 0,37 s | trockener Stempel, zwei helle Pfeifen im Quartabstand | Synthese |
| `overkillRank` | Rang steigt, je Rang eine Pfeife mehr | 0,68 s | Stempel und Orgelakkord, stolz | `overkill-rank` |
| `overkillDrop` | Rang fällt | 0,27 s | einer Pfeife geht die Luft aus | Synthese |
| `overkillStops` | ALL STOPS OUT beginnt | 1,21 s | Register werden gezogen, volle Orgel | `overkill-stops` |
| `overkillStopsEnd` | ALL STOPS OUT oder TUTTI endet | 0,59 s | Akkord sackt ab | Synthese |
| `overkillPipe` | je Schuss, höchstens alle 85 ms | 0,13 bis 0,17 s | tiefe Pfeife, kurze Basslinie | `overkill-pipe` |
| `overkillTutti` | TUTTI beginnt | 1,58 s | Pauke, Dur-Akkord, Glocke | `overkill-tutti` |
| `overkillWave` | Trick der Welle | 0,63 s | fünf Schläge und eine offene Quinte | `encore-clap`, `relics-note` |

## Offen

- Punkte, Verlust und Nachschub sind gerechnet, nicht erspielt.
- Auf dem Telefon im Querformat fehlt der Name des Tricks, solange das FIELD MANUAL offen ist: Darunter ist kein Platz.
- Raketenwerfer und Archer anderer Spieler laden an der Figur weiter im normalen Tempo nach.
- Die beiden neuen Zeilen im Abschlussbericht sind nur im Test geprüft, nicht im Bild.
- Erschlägt ein Turm Einheiten, zählt TIMBER für den, dem die Schadenskette den Einsturz zuschreibt.

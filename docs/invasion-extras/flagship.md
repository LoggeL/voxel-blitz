# REQUIEM, das Schlachtschiff

Neunzig Meter gepanzerte Kathedrale mit drei Zwillingsgeschützen unter dem Kiel. Bis zur letzten Welle ist es eines der
Schiffe, die im Hintergrund über den Himmel ziehen. In Welle 12 löst es sich aus der Flotte und legt sich mit der
Breitseite über das Feld, während am Boden die CATHEDRAL läuft. Die Partie ist erst gewonnen, wenn beide liegen.

Zahlen: `shared/invasion/extras/flagship.js` und `shared/invasion/units/requiem.js`. Server:
`server/modes/conquest/invasion/extras/flagship/`, Client: `public/js/invasion/extras/flagship/`, Modell
`units/models/requiem.js`. Test: `node tools/invasion/x-flagship-test.mjs`.

## Wann es kommt

Welle 12: mit dem vierten Vorstoß, spätestens wenn die CATHEDRAL noch 45 % HP hat oder fällt. In der Zugabe in den Wellen
17, 23, 29 und so weiter, 40 s nach Beginn des Angriffs. Anflug 17 s, in dieser Zeit schießt es nicht.

## Was es tut

- **Drei Geschütze** (alle 9 s, je zwei Granaten, Flugzeit 3,4 s, immer mit Ring; Radius 6,5 m, 92 Schaden, 950 an
  Bauten). Gut die Hälfte der Schüsse geht auf Bauwerke bis 110 m hinter dem Posten, Mörsergruben, Katapulte und Railguns
  zuerst. Eine Wand aus Mörsern hält also nicht mehr allein die Welle auf.
- **Das Auge** (alle 36 s) lädt 6,5 s lang sichtbar und brennt dann in 4,2 s eine 64 m lange Linie quer vor den Posten.
  Die Linie liegt vorher am Boden. Wer in dieser Zeit 1000 Schaden ins offene Auge bringt, blendet das Schiff: 8 s lang
  schießt nichts an ihm, und es verliert 7 % HP.
- **Flak** gegen alles, was in 135 m fliegt. Der Stoß wird enger, je ruhiger man fliegt; Ausweichen macht ihn wieder weit.
- **Landekapseln** (alle 23 s): 6 + 1 je Mensch (höchstens 10) leichte Gegner, aber nur, wenn das Feld fast leer ist. Eine
  Atempause gibt es in der letzten Welle damit nicht.
- **Es kommt näher**: jede Minute 10 m heran und 2,5 m tiefer, viermal. Wer es nicht angreift, hat es am Ende direkt über
  sich, dafür in Reichweite der Türme.

## Wie man es herunterholt

12.000 HP oder alle drei Geschütze (je 2400 HP, HP +50 % je weiteren Menschen, dazu die Schwierigkeit). Ein verlorenes
Geschütz kostet 8 % HP. Raketen, Panzer, AT-Türme und Railgun treffen am besten, EMP legt es 6 s lahm. Mörser reichen
nicht hinauf. Luftschlag und Napalm platzen auf der Hülle, wenn sie im Weg ist.

Der Absturz dauert 9 s, der Boden darunter ist markiert. Es reißt auf 80 m Länge Krater, trifft Freund wie Feind (130 an
Soldaten, 1400 an Einheiten) und brennt aus.

## Debug

`inv:debug:x:flagship_go` (kommt), `flagship_run` (sofort in Position), `flagship_eye`, `flagship_salvo`,
`flagship_pods`, `flagship_near`, `flagship_gun_a` (Geschütz A weg, ebenso `b` und `c`), `flagship_down`.
`inv:debug:skip` überspringt es mit der Welle.

## Töne

Alle synthetisch (`public/js/invasion/audio/extras/flagship.js`), **noch ungehört**.

| Name | Rolle | Länge |
| --- | --- | --- |
| `flagshipHorn` | verlässt die Flotte: drei Rufe aus Orgelpfeifen, jeder tiefer | 7 s |
| `flagshipGun` | Hauptgeschütz, je Turm etwas tiefer | 1,5 s |
| `flagshipCharge` | das Auge lädt, steigender Akkord | 6,5 s |
| `flagshipBeam` | die Linie brennt | 4,2 s |
| `flagshipBlind` | das Auge platzt, der Strom fällt ab | 2 s |
| `flagshipDying` | Absturz | 9 s |
| `flagshipCrash` | Aufschlag | 3 s |

## Offen

Ungespielt: HP, Schusstakt und der Zeitpunkt sind geschätzt. Töne ungehört.

# REQUIEM, das Schlachtschiff

Neunzig Meter gepanzerte Kathedrale mit drei Zwillingsgeschützen unter dem Kiel. Bis zur letzten Welle ist es eines der
Schiffe, die im Hintergrund über den Himmel ziehen. In Welle 12 löst es sich aus der Flotte und legt sich mit der
Breitseite über das Feld, während am Boden die CATHEDRAL läuft. Die Partie ist erst gewonnen, wenn beide liegen.

Zahlen: `shared/invasion/extras/flagship.js` und `shared/invasion/units/requiem.js`. Server:
`server/modes/conquest/invasion/extras/flagship/`, Client: `public/js/invasion/extras/flagship/`, Modell
`units/models/requiem.js`. Test: `node tools/invasion/x-flagship-test.mjs`.

## Wann es kommt

- **Welle 9 (Vorstoß 2)**: Ein einzelnes Vorhut-Schlachtschiff (`hpFactor: 0.78`) löst sich aus der Flotte, damit das Team Geschütze, Flak und den blockschneidenden Augenlaser schon vor dem Finale kennenlernt.
- **Welle 12 (Finale)**: Eine **Zweier-Staffel (`REQUIEM I` und `REQUIEM II`)** flankiert die CATHEDRAL auf Nord- und Südflanke. Schiff I kommt mit Vorstoß 2, Schiff II mit Vorstoß 4 (spätestens wenn die CATHEDRAL unter 50 % HP fällt oder Schiff I sinkt). Die Partie ist erst gewonnen, wenn die CATHEDRAL und alle Schlachtschiffe liegen.
- **Zugabe (Encore)**: In Welle 17 einzeln, ab Welle 23 (23, 29, …) als Zweier-Staffel. Anflug 14 s, in dieser Zeit schießt es nicht.

## Was es tut

- **Drei Geschütze** (alle 7,2 s, je zwei Granaten, Flugzeit 2,9 s, immer mit Ring; Radius 7,0 m, 104 Schaden, 1200 an Bauten). Knapp 60 % der Schüsse gehen auf Bauwerke bis 110 m hinter dem Posten, Mörsergruben, Katapulte und Railguns zuerst.
- **Das Auge (blockschneidender Laser)** (alle 23 s) lädt 4,8 s lang sichtbar und schneidet dann in 4,6 s eine 68 m lange, brennende Schneise quer über Graben und Befestigungen. Der Strahl schneidet kontinuierlich (1 m Schrittweite) durch Terrain-Blöcke (bis 2 Blöcke tief, Boden verbrannt) sowie durch Spielermauern, Beton-, Stahl-, Ziegel- und Gebäudeblöcke entlang der Strahlbahn. Wer 1000 Schaden ins offene Auge bringt, blendet das Schiff 8 s lang (-7 % HP).
- **Flak** gegen alles, was in 145 m fliegt. Der Stoß wird enger, je ruhiger man fliegt; Ausweichen macht ihn wieder weit.
- **Landekapseln** (alle 22 s): 6 + 1 je Mensch (höchstens 10) leichte Gegner, solange das Feld nicht voll ist.
- **Es kommt näher**: alle 45 s 10 m heran und 2,5 m tiefer, viermal.

## Wie man es herunterholt

12.000 HP oder alle drei Geschütze (je 2400 HP, HP +50 % je weiteren Menschen, dazu die Schwierigkeit). Ein verlorenes
Geschütz kostet 8 % HP. Raketen, Panzer, AT-Türme und Railgun treffen am besten, EMP legt es 6 s lahm. Mörser reichen
nicht hinauf. Luftschlag und Napalm platzen auf der Hülle, wenn sie im Weg ist.

Der Absturz dauert 9 s, der Boden darunter ist markiert. Es reißt auf 80 m Länge Krater, trifft Freund wie Feind (130 an
Soldaten, 1400 an Einheiten) und brennt aus.

## Debug

`inv:debug:x:flagship_go` (erstes Schiff), `flagship_add` (weiteres Schiff in Formation, bis 3), `flagship_fleet` / `flagship_fleet_3` (Staffel), `flagship_run` (sofort in Position), `flagship_eye` / `flagship_eye_all`, `flagship_salvo`, `flagship_pods`, `flagship_near`, `flagship_gun_a` (ebenso `b` und `c`), `flagship_down`. `inv:debug:skip` überspringt wartende Schiffe mit der Welle.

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

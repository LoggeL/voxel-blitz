# Encore: Endlosmodus, Doktrinen, Rekorde

Gründe weiterzuspielen und wiederzukommen. Server: `server/modes/conquest/invasion/extras/encore/`, Zahlen und
Namen: `shared/invasion/extras/encore.js`, Client: `public/js/invasion/extras/encore/`, Test:
`node tools/invasion/x-encore-test.mjs`.

## ENCORE

- Ist Welle 12 gewonnen (beim CATHEDRAL erst nach dem ganzen Finale), ist der Sieg gebucht: Match, Sieg und
  Siegbonus werden sofort bezahlt, danach nie wieder. Dann fragt ein Feld unter dem oberen Panel 20 s lang
  GO HOME oder ENCORE und nennt den Namen von Welle 13.
- Mehrheit für ENCORE: weiter mit einer normalen Bauphase. Gleichstand oder Schweigen: nach Hause, Sieg. Sind alle
  Stimmen da, schließt die Frage nach 1,5 s. Bots zählen nicht; ohne Menschen endet das Match wie bisher.
- Die Wellen kommen aus dem Seed des Matches: zehn Stücke in gemischter Reihenfolge (ALL THE BELLS, NOTHING BUT LEGS,
  TWO ABBOTS, THE LOW CEILING, A WALL WITH FEET, SMOKE BREAK, THE RAMS, NO BRAKES, RUSH HOUR, THE ORGAN, BOTH HANDS,
  BUILDING INSPECTION), jedes einmal, bevor eines wiederkommt. Jede fünfte ist ein Bosstreffen: 15 THE BASILICA
  BRINGS FAMILY, 20 THE CATHEDRAL, AGAIN, AND HER SISTER, 25 THE WHOLE CHAPTER, 30 FAMILY REUNION, dann von vorn.
- Druck: +7 % Punkte je Welle bis höchstens das 2,2-fache (Bosswellen 75 % davon), alle vier Wellen ein Vorstoß mehr
  (bis 6), immer öfter zwei oder drei Seiten zugleich. Bis Welle 22 werden die Pausen zwischen den Vorstößen halb so
  lang und die Geduld mit einem langsamen Vorstoß sinkt auf 65 %. Lebenspunkte bleiben, wie sie sind. Die Grenzen
  des Directors (Einheiten auf dem Feld, höchstens 380 je Welle) gelten weiter.
- Nachschub: der Wellenbonus wächst nach Welle 12 nicht mehr. Krater und Schutt auch nicht.
- Ein CATHEDRAL der Encore beendet nichts. Fällt die letzte Linie, ist das keine Niederlage: HELD OUT TO WAVE 19.
- Jede Encore-Welle bekommt eine Litanei, wenn das Extra `litany` da ist (`policy.extras.get('litany')`).

## Doktrinen

In der ersten Bauphase liegen drei von neun Karten aus (30 s ab dem ersten Soldaten am Boden). Die meistgenannte
gilt für das ganze Match; ohne Stimmen oder bei Gleichstand mit BY THE BOOK bleibt das Spiel, wie es ist.

| Doktrin | gut | schlecht | was man anders macht |
|---|---|---|---|
| SCRAP ECONOMY | Wrackkerne zahlen vierfach, Abschüsse +25 % | geräumte Wellen zahlen nichts | hinaus und Kerne holen |
| GLASS CANNONS | Türme schießen anderthalbmal so schnell | 35 % Haltbarkeit, zerspringen im Umkreis von 6 m | Türme einzeln und hinter Mauern |
| LAST STAND | jeder Turm kommt mit dem ersten Modul | Linie 5 ist gestrichen | vorn halten |
| OPEN HOUSE | im 32 m breiten Streifen vor dem Posten kostet alles die Hälfte | Tore stehen offen, alle kommen durch die Mitte | eine Todesgasse |
| NIGHT SHIFT | Maschinen sehen halb so weit, Nacht von Anfang an | Türme reichen nur 68 % weit | herankommen lassen |
| AIR MAIL | Rufe kosten die Hälfte und kommen doppelt so oft | Türme kosten anderthalbmal so viel | aus der Luft halten |
| BRICKLAYERS | Mauern, Tore, Draht zum halben Preis, in der Welle fünfmal so schnell | sechs Geschütztürme je Linie | Labyrinthe |
| SHORT BREAKS | Wellenbonus +65 % | 40 % der Bauzeit | im Gefecht bauen |
| SCORCHED EARTH | eine gefallene Linie sprengt sich nach 4 s und zahlt 1500 | nichts wird zurückgeholt | geordnet weichen |

Preise rechnet `buildPrice()` in `shared/invasion/build.js` für Server und Bauleiste gleich; die Leiste zeigt den Preis
der Stelle, auf die man zielt. Reparatur und Verkauf richten sich nach dem bezahlten Preis.

## Rekorde

- `profile.invasion.best`: `{ "veteran-2": 15 }`, weiteste überstandene Welle je Schwierigkeit und Teamgröße (1 bis 4,
  5 = fünf oder mehr; es zählt die größte Zahl Menschen, die je im Match war).
- Verträglich in beide Richtungen, Datei und Postgres: ältere Profile laden ohne das Feld, die vorige Version lässt es
  beim Laden fallen und läuft weiter (danach fehlen ihr die Rekorde, sonst nichts). Keine Migration.
- Zu sehen im Menü unter INVASION (bester), in der Rüstkammer unter UNLOCKS (alle) und auf dem Endbildschirm
  (NEW RECORD oder YOUR RECORD).
- Bosse über Welle 12 zählen in die Obergrenze der Einheiten-XP, sonst wäre der Endlosmodus eine XP-Farm.

## Bedienung

Tastatur: Pfeil links, unten, rechts für die Karten, Pfeil hoch für BY THE BOOK. Handy: antippen. Controller: R3 geht
die Karten durch, gehalten stimmt ab (nicht im Baumodus). Nach der eigenen Stimme klappt das Feld zu einem Streifen
zusammen, auf dem Handy auch im Baumodus; ein Klick darauf öffnet es wieder. Es lässt sich nur lebend und außerhalb des Einsatzbildschirms bedienen.

Aktion: `inv:x:encore:vote:<encore|home|none|doktrin>`

## Debug

- `inv:debug:x:encore_vote` Welle 12 gewonnen, die Frage kommt
- `inv:debug:x:encore_wave_<n>` direkt in Encore-Welle n (ab 13)
- `inv:debug:x:encore_doctrine_<id>` Doktrin setzen (`scrap glass laststand openhouse night airmail bricks breaks scorched none`)

## Klänge

Alle 10 [Rezepte](../../public/js/invasion/audio/extras/encore.js) wurden mit Spielwerten gerendert und abgehört.
7 nutzen die [Klangbank](../audio/invasion-sounds.md#encore). Fehlt eine Aufnahme, spielt das vollständige Syntheserezept.
Bei `Synthese` erzeugt das Spiel den Klang immer selbst.
Die Zeiten gelten für typische Spielwerte und schließen den Ausklang ein.

| Name | Rolle | Länge | Stimmung | Aufnahmegruppe oder Synthese |
| --- | --- | --- | --- | --- |
| `encoreCards` | Karten werden ausgeteilt, Tischglocke | 1,69 s | Büro | `encore-cards` |
| `encoreStamp` | eigene Stimme | 0,21 s | Stempel, trocken | `calls-slap` |
| `encoreTick` | letzte fünf Sekunden | 0,08 s | Metronom aus Holz | Synthese |
| `encoreDoctrine` | Doktrin gilt | 1,37 s | Schreibmaschine, Schublade | Synthese |
| `encoreAsk` | Welle 12 gehalten, Frage | 5,9 s | stolze Orgelkadenz, die einen Akkord zu früh aufhört | `airship-solo` |
| `encoreGo` | es geht weiter | 5,42 s | Blasebalg, tiefe Pfeifen, Moll | `encore-go` |
| `encoreHome` | nach Hause | 4,36 s | alter Lastwagen hupt und springt an | `encore-home` |
| `encoreApplause` | letzte Linie gefallen | 5,08 s | der Eiserne Chor klatscht höflich | `encore-clap` |
| `encoreGlass` | Turm unter GLASS CANNONS zerspringt | 1,41 s | Gewächshaus | `encore-glass` |
| `encoreFuse` | Ladungen unter SCORCHED EARTH | 4,05 s | Piepen, das schneller wird | Synthese |

## Offen

- Der Controllerweg (R3) ist nur geschrieben, nicht mit einem Gerät probiert.
- `tools/postgres-test.mjs` braucht Docker und lief hier nicht; geprüft ist nur, was der Store schreiben würde.
- Balance der Doktrinen und der Wellen ab 13 ist gerechnet, nicht gespielt.
- Vor der Abstimmung gebaute Türme werden unter einer Doktrin mit deren Preis angezeigt (Reparatur, Verkauf);
  der Server rechnet mit dem bezahlten.
- Tote auf dem Einsatzbildschirm sehen die Frage erst, wenn sie wieder am Boden sind.
- Auf Welle 12 hält der Sieg auch dann, wenn die Encore sofort verloren geht; der Rekord bleibt dann 12.

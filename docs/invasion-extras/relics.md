# Relikte (`relics`)

Waffen aus toten Maschinen. Schwere, aufgestiegene und Belagerungs-Einheiten lassen manchmal ein RELIKT zurück: ein
Lichtschacht auf dem Feld, darunter das Teil. Wer darüberläuft, nimmt es in beide Hände (die Waffe ist so lange weg)
und trägt es, bis die Ladung leer ist. Eine halbe Minute lang ein Ungeheuer, mitten im Getümmel statt hinter der Mauer.

| Relikt | Code | FEUER | ZIELEN |
|---|---|---|---|
| THE CLAPPER | 0 | Schwung: Kleine fliegen, Große verlieren das getroffene Teil | Schlag in den Boden, Glockenton, Welle wirft alles um |
| THE PIPE ORGAN | 1 | halten = Tonleiter, loslassen = eine Rakete je Ton; sechs = Akkord mit Zusatzschlag | halten = alle auf ein Ziel |
| THE HALO SAW | 2 | werfen; kurz vor der Rückkehr noch einmal = sauberer Fang, nächster Wurf schneller | in der Hand halten und schneiden |
| THE COLLECTION | 3 | Topf werfen: er bleibt in der Luft stehen, sammelt Kleine ein, zerdrückt sie, lässt los | vorher loslassen |

Der Feuertopf heißt in der Anzeige THE COLLECTION, weil es schon eine Einheit CENSER gibt; die id bleibt `censer`.
Von den beiden Fassungen des Topfs ist es die Schwerkraftkugel: ein Feuerteppich ist ein zweiter Molotow, ein Knäuel
aus vierzehn Maschinen, das sich dreht, sieht man über das ganze Feld.

## Zahlen (`shared/invasion/extras/relics.js`)

- **Fund**: je Welle eins (bis zwei Menschen), sonst zwei; nie zwei gleiche im Spiel, nicht zweimal hintereinander
  dasselbe. Chance 34 %, +22 % je Wrack ohne Fund; Belagerungsgerät ab 85 %. Liegt 75 s, die letzten 12 s flackert das Licht.
  Aufheben: drüberlaufen (1,7 m), auch für den, der es hingelegt hat (nach 2,5 s). Im Finale fällt nichts Neues.
- **Ladung** 100: 1,2/s fürs Tragen, dazu je Einsatz. Klöppel 2 / 8, Orgel 1,5 je Ton, Säge 3 je Wurf und 5,5/s beim
  Schneiden, Topf 13. Voll benutzt sind das 25 bis 40 s. Hingelegt behält es seine Ladung.
- **Klöppel**: Schwung alle 0,6 s, trifft nach 0,13 s, 4,1 m, 155°; Kleine fliegen 15 bis 40 m, mittig getroffen und nach
  oben gezielt am weitesten. Schwere 170 + 130 aufs Teil. Bodenschlag alle 1,5 s, Welle 11 m, Große taumeln 3 s
  (Schwachstellen offen), höchstens alle 7 s.
- **Orgel**: 170 ms je Ton, 95 m, 125 im Umkreis 3,4 m; Akkord 240 im Umkreis 7,5 m. Die Raketen steigen zuerst: sie
  fliegen über die eigene Mauer.
- **Säge**: 31 m/s, +14 % je sauberem Fang (bis 5), 7 Abpraller, sucht sich nach jedem Treffer das nächste Ziel in 15 m,
  nach 1,7 s kehrt sie um. Klein 150, groß 120 + 240 aufs Teil. Fangfenster 420 ms; ohne Fang 0,5 s Pause und Stufe weg.
- **Topf**: fliegt höchstens 1,3 s und bleibt von selbst stehen, sobald er über dem dicksten Haufen (ab 3) hinaus ist, steht 2,7 s, 10,5 m, hält 14 Kleine, 230 beim Schließen (früher losgelassen weniger).
- **Nahkampfrelikte** (Klöppel, Säge): der Träger nimmt 30 % weniger Schaden vom Chor. Kein Schutz bei Orgel und Topf.
- **Server**: 0,01 bis 0,03 ms je Tick im Einsatz gegen 120 Einheiten, sonst nichts. **Client**: bis elf Zeichenaufrufe für zwei liegende, keiner ohne.
- **Flüge**: über `unit.motion`, mit Prüfung gegen Wände und Boden; Landung immer auf gültigem Boden (`findFloor`), Schaden
  nach Fallgeschwindigkeit. Ab 25 m `overkill.trick(player, 'homerun')`, wenn es das Extra gibt.

**Was dagegen hilft (Gegenseite):** kein Gewehr, keine Granate, kein Medkit, solange die Hände voll sind; das Licht zeigt
auch dem Chor nichts, aber der Träger steht vorn. Kanzeln, Türme und Panzer kann man damit nicht bedienen. Tod legt es hin.
**Was Spieler dadurch anders machen:** hinausgehen und es holen, bevor es erlischt; Deckung für den Träger; vor der Mauer
kämpfen; Haufen abwarten statt Einzelne erschießen; den Fang üben.

Abschüsse zählen als normale Abschüsse, keine Meisterschaft, keine zusätzlichen XP. Bots heben nichts auf.

## Bedienung

FEUER und ZIELEN wie immer (Maus, Pad, Touch). Ablegen: `L` (Taste „Waffe ablegen“) oder jede Art, die Waffe zu wechseln;
nur das Mausrad nicht, das dreht man beim Schwingen zu leicht. Im Baumodus schlägt nichts. Klöppel und Topf nehmen ZIELEN
als einen Schlag je Druck, Orgel und Säge als Halten (Touch: antippen rastet ein). Karte links neben der Waffenkarte, wo die
Leiste der Unterstützung steht darüber; auf dem Telefon über den Daumentasten. Sie zeigt Name, Ladung und die Tasten, nach
12 s nur noch Name und Balken, dazu kurz „FLEW 41 M“ oder was die Hände gerade tun. MELEE, LOAD und MEDKIT verschwinden auf
dem Telefon, solange ein Relikt getragen wird.

## Debug

`inv:debug:x:relics_<clapper|organ|saw|censer>` in die Hände · `relics_lay_<id>` sieben Meter vor die Füße ·
`relics_charge_<n>` Ladung setzen. Test: `node tools/invasion/x-relics-test.mjs`.

## Dateien

Server `server/modes/conquest/invasion/extras/relics/` (`index` Fund/Tragen/Aktionen, `toss` Flüge, `kit` Treffer und Sicht,
eine Datei je Relikt). Client `public/js/invasion/extras/relics/` (`forge` Modelle, `hands` erste Person, `field` am Boden,
`carriers` andere Soldaten, `flight` alles in der Luft, `card` + `public/styles/invasion-x-relics.css`). Aktionen
`inv:x:relics:use:a|b|r[:0]`, `inv:x:relics:drop`; Ereignisse und Zustand stehen oben in `shared/invasion/extras/relics.js`.

## Klänge

Alle 25 [Rezepte](../../public/js/invasion/audio/extras/relics.js) wurden mit Spielwerten gerendert und abgehört.
18 nutzen die [Klangbank](../audio/invasion-sounds.md#relics). Fehlt eine Aufnahme, spielt das vollständige Syntheserezept.
Bei `Synthese` erzeugt das Spiel den Klang immer selbst.
Die Zeiten gelten für typische Spielwerte und schließen den Ausklang ein.

| Name | Rolle | Länge | Stimmung | Aufnahmegruppe oder Synthese |
| --- | --- | --- | --- | --- |
| `relicsTorn` | Teil reißt aus dem Wrack | 1,44 s | Metall reißt, ein hoher Glockenton bleibt | `calls-crack`, `calls-ring` |
| `relicsLand` | es schlägt auf | 1,04 s | schwer, dumpf, klingt nach | `contraptions-land` |
| `relicsTake` | aufgehoben | 1,56 s | Griff, Riemen, dann wacht es auf | `bestiary-knock`, `airship-manual`, `calls-ring` |
| `relicsGone` | erlischt am Boden | 0,85 s | Seufzer nach unten | Synthese |
| `relicsSpent` | Ladung leer, zerfällt | 0,97 s | Werk läuft aus, letzter Anschlag | `contraptions-grind`, `calls-slap` |
| `relicsFar` | weiter Flug | ca. 1,1 bis 1,7 s | drei trockene Glockentöne aufwärts | Synthese |
| `relicsSwing` | Klöppel, Schwung | 0,32 s | kurzer, kräftiger Luftzug vor dem Treffer | Synthese |
| `relicsHeave` | Klöppel, Ausholen | 0,49 s | Anheben, dann Sturz | Synthese |
| `relicsStrike` | Schwung trifft Kleine | 0,76 s | Knochen und Bronze, sehr hart | `relics-strike` |
| `relicsStrikeBig` | Schwung trifft Großes | 1,77 s | großer Glockenschlag, Arm bleibt stehen | `relics-strike-big` |
| `relicsToll` | Bodenschlag | 3,48 s | riesige tiefe Glocke, Erde, Druckwelle | `airship-dong`, `calls-ring` |
| `relicsClatter` | Maschine landet | ca. 0,4 bis 0,81 s | Scheppern, je nach Wucht | `calls-slap`, `calls-crack` |
| `relicsNote` | Orgel, Ton 1 bis 6 beim Halten | 0,34 bis 0,68 s, letzter Ton 1,14 s | gedackte Pfeife, sechster Ton mit Akkord | `relics-note`, `airship-manual` |
| `relicsVolley` | Raketen gehen los | 0,53 bis 0,64 s | kurzer Abschuss, die Pfeifen setzen dicht nacheinander ein | Synthese |
| `relicsPop` | Rakete schlägt ein, auf ihrem Ton | 0,41 bis 1,03 s | Knall mit Glocke | `relics-pop` |
| `relicsChord` | Zusatzschlag der sechsten Rakete | 2,26 s | tiefer Schlag, Tasten klappen zu, Glocken klingen nach | `relics-chord` |
| `relicsThrow` | Säge geht | 0,59 s | singendes Blech, je Stufe höher | `contraptions-swoosh`, `bestiary-snap` |
| `relicsPing` | Abpraller Wand / Panzer / Schnitt | 0,6 s | scharfer Metallanriss, drei Tonhöhen nach Trefferart | `relics-ping` |
| `relicsCatch` | sauber gefangen | 0,74 s | Leder klatscht, Ton je Stufe höher | Synthese |
| `relicsFumble` | nicht sauber | 0,39 s | dreimal ungeschickt | `encore-clap` |
| `relicsGrind` | Schneiden im Metall (wiederholt) | 0,4 s | Trennscheibe | `contraptions-grind` |
| `relicsSpin` | Säge dreht frei (wiederholt) | 0,56 s | leises Sirren | Synthese |
| `relicsLob` | Topf geht | 0,39 s | Kette läuft aus | `contraptions-swoosh` |
| `relicsWell` | Topf steht und zieht | Zugzeit, meist 2,7 s | tiefer, pulsierender Sog steigt bis zum Zuschlagen | `relics-well` |
| `relicsCrush` | Topf schließt | 1,19 s | hohler Schlag, Steinchen prasseln nach | `relics-crush` |

## Offen

- Nicht gespielt: Gewichte, Kosten und Fundhäufigkeit sind gerechnet, nicht erlebt.
- Verbündete Bots heben keine Relikte auf und machen dem Träger keinen Platz.

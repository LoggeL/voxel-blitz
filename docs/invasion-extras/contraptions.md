# Contraptions

Vier Bauten, die Maschinen bewegen, statt nur auf sie zu schießen. Sie stehen am Ende des Baumenüs (Tasten Shift+5 bis Shift+8, Rad, Steuerkreuz und Touch-Leiste wie bei allen anderen), werden von den Baudrohnen aufgestellt und lassen sich reparieren, verkaufen und nach dem Fall wieder aufbauen. Zahlen: `shared/invasion/extras/contraptions.js`, Katalog: `shared/invasion/build.js`.

| Bau | Kosten | HP | Limit je Linie | Bauzeit im Angriff |
| --- | --- | --- | --- | --- |
| SPRING PLATE | 250 | 450 | 4 | 3,5 s |
| THRESHER | 700 | 1500 | 2 | 7 s |
| WRECKING ARM | 1200 | 1100 | 1 | 9 s |
| JUNK TREBUCHET | 850 | 850 | 1 | 8 s |

## Was sie tun

**SPRING PLATE** (3 x 3, flach, versperrt keinen Weg). 0,17 s nach dem ersten Schritt schleudert sie alles Leichte 20 m und alles Mittlere 13 m weit in ihre Blickrichtung, höchstens fünf auf einmal, und braucht dann 4,2 s zum Spannen. Schwere und Riesen fliegen nicht: Sie klemmen die Platte 7 s lang und beschädigen sie (70 oder 220, dazu 28/s, solange sie darauf stehen). Ein Soldat, der auf der Platte springt, wird mitgeworfen, hoch genug für jede Mauer und ohne Fallschaden. Wer nur darüberläuft, bleibt stehen. Beim Bauen zeigt ein Ring den Landepunkt.

**THRESHER** (6 breit, 2 tief, zwei Pfosten mit 4 m offener Lücke). Die Wegsuche der Maschinen führt durch die Lücke. Leichte werden in einem Biss gefressen, Mittlere gut eine halbe Sekunde lang festgehalten und zerlegt, ihr Schrott fliegt nach hinten hinaus. Jede Mahlzeit füllt die Trommel, zu viele auf einmal verstopfen sie, ein Schwerer sofort: Er verliert dabei ein Teil und 330 HP, der Drescher 120 HP. Verstopft steht die Trommel 6,5 s, qualmt und lässt alle durch, dann läuft sie 1,5 s rückwärts und spuckt aus, was in ihr steckt. Steht ein Soldat oder Fahrzeug in der Lücke, hält sie an.

**WRECKING ARM** (3 x 3, Kran 14 m hoch, Kugel 11 m vor dem Fuß). Die Winde hält die Kugel auf einer Seite. Sie lässt los, wenn ein Schwerer in die Bahn läuft oder dort eine Gruppe steht (fünf Leichte, Mittlere zählen anderthalbfach). Dabei rechnet sie mit der Zeit, die die Kugel bis zu genau dieser Stelle braucht. Danach ist die Kugel ein echtes Pendel: 44 Schaden je m/s, Teile von Schweren 78 je m/s, bis zu 13 m/s am tiefsten Punkt. Kleine und Mittlere fliegen weg, Schwere werfen die Kugel zurück, Mauern auch und nehmen dabei Schaden. Soldaten werden nur weggestoßen. Nach dem Ausschwingen zieht die Winde sie in 5,2 s wieder hoch, abwechselnd auf beide Seiten. Wird der Kran zerstört, fällt er in Blickrichtung um und trifft 1,7 s später alles auf 23 m Länge (260 Schaden).

**JUNK TREBUCHET** (3 x 3, Reichweite 26 bis 125 m, braucht freien Himmel). Es wirft nur, was es hat: Es startet mit zwei Ladungen und zieht Wracks aus 24 m Umkreis (drei leichte, zwei mittlere oder ein schweres ergeben eine Ladung, aus dem Thresher zählt doppelt) und lose Trümmerblöcke aus 14 m heran. Höchstens acht liegen bereit. Ziel ist die dichteste Gruppe, nie näher als 8 m an einem Soldaten. Die Ladung fliegt 2 bis 4 s sichtbar und landet, wo sie landet: Trümmer 120 Schaden auf 3,6 m, Schrottbündel 150 auf 4,3 m, ein Rumpf 330 auf 5 m, der noch zweimal weiterspringt. Eine leichte Maschine, die dem gespannten Arm zu nahe kommt, wird selbst geworfen.

**Fliegen und Fallen.** Geworfene Maschinen fliegen auf einer festen Bahn (`api.fling`, `u.motion.kind === 'fling'`) und landen nur auf Boden, von dem aus sie weiterlaufen können. Eine Wand auf der Bahn beendet den Flug an ihrem Fuß. Aufprall: 34 plus 11 je Meter Fallhöhe, an einer Wand 70 mehr, danach 1,5 s benommen. Wer darunter steht, bekommt 60 ab. Im Wasser ist jede Maschine verloren. Bosse, Flieger und feste Maschinen fliegen nie.

## Zusammenspiel

- Platte vor Minen, Draht oder Fluss: Der Flug endet dort, wo der Schaden wartet.
- Thresher neben Trebuchet: Was die Trommel frisst, wird zur doppelten Munition.
- Kran über einer Lücke: Die Menge steht genau in der Bahn.

- Kunststück `homerun` für den Erbauer: ein Wurf, der tötet oder mehrere umwirft, sechs Mahlzeiten der Trommel in 8 s, drei Gefällte oder ein Schwerer in einem Schwung, ein Treffer des Trebuchets in vier Maschinen. Höchstens alle 6 s je Bau.

## Gegenspiel

Schwere zuerst schicken: Sie klemmen die Platte und öffnen den Thresher. Der Kran trifft nur seine eigene Ebene, daneben ist man sicher, und unter 0,5 m Bodenfreiheit laufen MITES hindurch. Das Trebuchet hat nahe Ziele, Dächer und Schrottmangel gegen sich. CANTOR, TEMPLAR und ABBOT nehmen Kran und Trebuchet gern aufs Korn, CANTOR und ABBOT auch den Thresher.

## Debug

`inv:debug:build:springplate_<x>_<z>_<0..3>`, ebenso `thresher`, `wreckarm`, `trebuchet`; Ziele mit `inv:debug:spawnat:<unit>_<x>_<z>`. Ebener Platz bei Dornfeld: x 788 bis 806, z 91 bis 109.

Test: `node tools/invasion/x-contraptions-test.mjs`

## Sounds

Alle 17 [Rezepte](../../public/js/invasion/audio/extras/contraptions.js) wurden mit Spielwerten gerendert und abgehört.
14 nutzen die [Klangbank](../audio/invasion-sounds.md#contraptions). Fehlt eine Aufnahme, spielt das vollständige Syntheserezept.
Bei `Synthese` erzeugt das Spiel den Klang immer selbst.
Die Zeiten gelten für typische Spielwerte und schließen den Ausklang ein.

| Name | Rolle | Länge | Stimmung | Aufnahmegruppe oder Synthese |
| --- | --- | --- | --- | --- |
| `contraptionsSpring` | Platte schnappt | 0,81 s | Schlag, dann singende Feder | `contraptions-spring` |
| `contraptionsJam` | Schwerer klemmt die Platte | 0,7 s | gequältes Blech | `contraptions-jam` |
| `contraptionsRatchet` | Platte spannt sich, je Zahn | 0,08 s | trockenes Klicken | Synthese |
| `contraptionsDrum` | Trommel läuft, überlappt sich | 1,36 s | Diesel, Ketten, leise | `contraptions-drum` |
| `contraptionsGrind` | Trommel frisst | 0,5 bis 0,77 s | grob, metallisch | `contraptions-grind` |
| `contraptionsChoke` | Trommel verstopft | 1,62 s | Schlag, absterbender Motor, Dampf | `contraptions-choke` |
| `contraptionsClear` | Motor springt wieder an | 1,33 s | immer schnellere Zündungen, kurzer Luftstoß | Synthese |
| `contraptionsWinch` | Winde unter Last | Zugzeit, meist 1,5 s | Brummen und Sperrklinke | `contraptions-winch` |
| `contraptionsSwoosh` | Kugel geht durch den tiefsten Punkt | 0,81 s | tonnenschwere Luft | `contraptions-swoosh` |
| `contraptionsBallHit` | Kugel trifft klein oder groß | 0,84 bis 1,68 s | Glocke aus Schrott | `contraptions-ball-hit` |
| `contraptionsCreak` | Trebuchet nimmt Last auf | 1,01 s | Knarren | `contraptions-creak` |
| `contraptionsTreb` | Wurf und Anschlag des Arms | 1,71 s | Schnappen, Luft, Wumms | `contraptions-treb` |
| `contraptionsPick` | Schrott wird herangezogen | 1,63 s | leichtes Rasseln, dann ein heller Anschlag | Synthese |
| `contraptionsLand` | Ladung, Kran oder Kugel schlägt ein | 1,1 bis 1,73 s | schwer, danach Kleinteile | `contraptions-land`, `contraptions-ball-hit` |
| `contraptionsThud` | geworfene Maschine landet | 0,57 s | dumpf mit Geklapper | `calls-slap` |
| `contraptionsSplash` | und landet im Wasser | 0,96 s | Platschen, Kurzschluss | `contraptions-splash` |
| `contraptionsTopple` | Kran kippt | 1,78 s | Bolzen, langes Stöhnen | `contraptions-topple` |

## Offen

- Kran, gemessen auf flachem Testfeld mit echtem Verhalten, je acht frische Läufe: Ein einzelner STILT oder SEXTON löst jedes Mal einen Schwung aus, wird im Schnitt gut zweimal getroffen und überlebt. Bei 14 ACOLYTES schwingt er in 4 von 8 Läufen, bei 8 WARDENS in 5 von 8, und fällt dann rund fünf je Schwung.
- Balance ist ungespielt, besonders Preis und Wirkung des Krans und die Zahl der Platten je Linie.
- Der Einschlag einer Trebuchet-Ladung und das Zurückwerfen einer Maschine sind nur im Test geprüft, nicht auf einem Bild.
- Der Kran prüft beim Bauen nicht, ob Häuser in der Bahn stehen; die Kugel prallt dann nur ab. Beim Platzieren zeigt ein Ring die Bahn.

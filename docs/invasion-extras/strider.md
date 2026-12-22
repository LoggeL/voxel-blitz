# strider: die REFECTORY

Eine Suppenküche der Iron Choir auf sechs Beinen, rund 18 m hoch. Sie kommt über die Mitte, steigt über Mauern und
Gräben, bleibt vor der Linie stehen und teilt Essen aus. Das Essen ist Infanterie. Man kann ihr aufs Dach steigen.

## Wann

- Einmal je Match in Welle 8, 9 oder 11 (gewürfelt, nie zusammen mit der BASILICA in Welle 10). Sie ersetzt dort
  andere schwere Einheiten im Wert von 20 % der Wellenpunkte, sie kommt nicht obendrauf.
- Nicht im Finale: Dort beginnt nach den Regeln der Extras nichts Neues, und die Bühne gehört der CATHEDRAL.

## Was sie tut

| | |
| --- | --- |
| Marsch | 1,3 m/s an der Linie, weit draußen doppelt so schnell; hält 8 m vor der Postenmitte |
| Öfen | alle 15 s: Glocke, Türen auf, ein Tablett kommt an Ketten herunter. Vor der Linie wird jeder Gang schwerer |
| Seitengeschütze | je Seite eines, alle 6,2 s, Ring 1,5 s vorher; 58 Schaden, 4,2 m; Bauwerke 900 |
| Bauchofen | wer darunter steht, bekommt einen Ring und nach 1,5 s die Asche; 75 Schaden, 6,2 m; Bauwerke 1100 |
| Dachwache | vier ACOLYTES |

Die Tabletts laufen durch die normalen Grenzen für lebende Einheiten; von ihren eigenen leben höchstens 14 zugleich.

## Wie man sie loswird

15 000 HP, SIEGE-Panzerung. Drei Wege, alle zählen gleich viel:

1. **Öfen**: Der Kern hinter den Türen ist offen, solange sie serviert (höchstens 26 % der HP je Fenster) und solange sie
   kniet (höchstens 30 %).
2. **Beine**: 2400 HP je Bein. Bricht eines, rutscht sie, kniet 14 s, die Ofentüren springen auf und auf beiden Seiten
   hängen Kabelleitern (vorwärts dagegenlaufen genügt, sie reichen auch in Krater und ziehen einen in die Mitte). Sind auf der Seite noch zwei Beine übrig, steht sie wieder auf, sonst bleibt sie unten.
3. **Aufs Dach**: über die Leitern, vom Dach eines Hauses, aus einem Fahrzeug, mit der Federplatte. Oben entweder eine
   Granate (oder Rakete) in die offene **Luke** oder 4 s am **Ventil** neben dem Kessel stehen. Die Luke ist offen, solange
   serviert oder gekniet wird, und dauerhaft, wenn sie abgeschossen ist (700 HP). Kein Tastendruck, nur hingehen.

Danach pfeifen fünf Sekunden lang die Schornsteine, dann platzt sie: 260 Schaden, 15 m. Wer oben steht, muss herunter.
Wer sie vom Dach aus gesprengt hat, bekommt den OVERKILL-Trick `boarding`, falls es dieses Extra gibt.

Übrig bleibt ihre Vorderfront mit ein paar Beinen auf einem begehbaren Schutthaufen, bis das Match endet. Fest sind nur
Haufen und Mauerfüße, die Beine und die Front selbst sind Bild: Man kann hindurchlaufen, die Wege bleiben frei.

## Mitfahren

Das Dach ist ein eigener, stillstehender Raum (`shared/moving-deck.js`). Wer darauf steht, wird vom Server und von der
Vorhersage des Clients mit demselben Bewegungscode in Dachkoordinaten gerechnet und erst danach mit der Lage der Küche in die
Welt gesetzt. Deshalb zittert nichts, egal wie groß die Verzögerung ist. Wer abspringt, nimmt den Schwung mit.
Andere bewegte Plattformen können dasselbe benutzen: `policy.movingDeck()` liefert Raum und Lage.

## Ausprobieren

`INVASION_DEBUG=1`, als Kaufaktion:

| Befehl | Wirkung |
| --- | --- |
| `inv:debug:spawnat:refectory_<x>_<z>` | hinstellen |
| `inv:debug:x:strider_serve` | sofort servieren |
| `inv:debug:x:strider_kneel` (`_l1` bis `_r3`) | ein Bein brechen |
| `inv:debug:x:strider_board` (`_bots`) | sich selbst (oder drei Bots) aufs Dach setzen |
| `inv:debug:x:strider_blow` | Kessel hochjagen |

Test: `node tools/invasion/x-strider-test.mjs`.

## Klänge

Alle 11 [Rezepte](../../public/js/invasion/audio/extras/strider.js) wurden mit Spielwerten gerendert und abgehört.
Alle nutzen die [Klangbank](../audio/invasion-sounds.md#strider). Fehlt eine Aufnahme, spielt das vollständige Syntheserezept.
Die Zeiten gelten für typische Spielwerte und schließen den Ausklang ein.

| Name | Rolle | Länge | Stimmung | Aufnahmegruppe oder Synthese |
| --- | --- | --- | --- | --- |
| `strider_step` | Fuß setzt auf | 0,92 s | Bodenschlag, dann klingt ein Kochtopf nach | `strider-step` |
| `strider_bell` | es wird serviert | 2,01 s | Essensglocke, drei höfliche Schläge, viel zu groß | `strider-bell` |
| `strider_doors` | Ofentüren gehen auf | 2,09 s | Scharniere, das Feuer atmet aus | `strider-doors` |
| `strider_slam` | Türen zu; die Front fällt ins Wrack | 1,18 s | Gusseisen auf Gusseisen | `strider-slam` |
| `strider_kneel` | ein Bein bricht | 2,88 s | Balken bricht, Sturz, Geschirr hinterher | `strider-kneel` |
| `strider_rise` | steht wieder auf | 2,76 s | Kolben, ein beleidigter Kessel | `strider-rise` |
| `strider_pour` | Bauchofen, Warnung und Asche | Warnzeit + 1,09 s | Luftholen, dann Kohlen | `strider-pour` |
| `strider_clink` | Granate fällt in die Luke | 1,08 s | Klirren, Rollen, Pause | `strider-clink` |
| `strider_valve` | das Ventil dreht sich | 0,47 s | Quietschen und ein Dampfstoß | `strider-valve` |
| `strider_boil` | die letzten fünf Sekunden | Warnzeit, meist 5 s | drei Schornsteine pfeifen sich zum Akkord hoch, Nieten fliegen | `strider-boil` |
| `strider_crockery` | Kessel und Küche brechen auseinander | 4,22 s | Kessel platzt, ab 0,9 s fallen Töpfe und Scherben | `strider-crockery` |

## Offen

- Die Balance ist ungespielt: wie oft Bots ein Bein brechen, ob 14 s zum Aufsteigen reichen.
- Bots steigen nicht von selbst auf, sie schießen auf Beine, Geschütze und Öfen.
- Kniet sie auf Mauern oder Gebäuden, kann eine Leiter verstellt sein; die auf der anderen Seite hängt immer auch.
- Wer beim Mitfahren schießt, trifft auf bis zu 0,2 m versetzt, weil Server und Bild die Küche nicht im selben Moment sehen.
- Beim Knien folgen die Trefferzonen der Unterschenkel dem Bild nur ungefähr.

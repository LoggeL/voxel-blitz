# Litaneien (Extra `litany`)

Ab Welle 3 stehen zwei von drei Wellen unter einer **Litanei**: einer Regel, die die ganze Welle verändert, für beide Seiten. Sie steht fest, sobald die Bauphase davor beginnt (Chip unter
der Linienanzeige, Funkspruch, Glocke mit Orgel), und gilt, bis die letzte Maschine dieser Welle liegt. Danach gibt es eine
kleine Zulage: 150 + 15 je Wellennummer, durch die übliche Einkommensrechnung (`economy.income`).

Gezogen wird aus dem Seed der Partie. Von je drei Wellen (3-5, 6-8, ...) bleibt eine still, Welle 3 nie; keine Litanei kommt
wieder, bevor alle dran waren. Boss- und Sonderwellen bekommen nur, was zu ihnen passt (`avoid` in der Tabelle). Im Finale
endet eine laufende Litanei, neue beginnen nicht.

Beginnt die Welle, sagt die Textzeile Namen und Regel noch einmal an. Spricht gerade der Funk, wartet sie bis zu 15 s auf ihn.

Zahlen: `shared/invasion/extras/litany.js`. Regeln: `server/modes/conquest/invasion/extras/litany/rules/`, eine Datei je
Litanei. Bild und Ton: `public/js/invasion/extras/litany/`, `public/js/invasion/audio/extras/litany.js`.

## Die acht

| Litanei | Was sich ändert | Zahlen | Was man dagegen tut |
| --- | --- | --- | --- |
| LOW GRAVITY | Alles fällt langsam. Leichte Läufer setzen in 8-13 m langen Bögen über Gräben und Mauern, Explosionen heben an, was sie nicht töten. Trümmer schweben weg, Kies steigt auf. | Schwerkraft ×0,3, eigener Sprung 4,6 statt 1,3 m, Schaden in der Luft ×1,5 | Wände helfen weniger. In der Luft weicht niemand aus und schießt niemand: dort treffen, mit Granaten hochwerfen. Selbst auf Dächer springen. Oder die [GRAVITY ENGINE](#gravity-engine) abschießen. |
| HELIUM CHOIR | Halb so groß, fast doppelt so viele, schnell, mit Fistelstimme, jeder an einem Gasballon. Tote sausen als Luftballon davon und platzen. | Größe 0,55-0,8, Leben ×0,45, Schaden ×0,65, Tempo ×1,35, Anzahl ×1,7; Zulage und XP je Einheit entsprechend kleiner | Flächenschaden, Drähte, MG-Türme. Kleine Ziele nah herankommen lassen. |
| GIANTS’ MASS | Ein Drittel so viele, dafür doppelt so hoch. Der Boden bebt unter jedem Schritt. | Größe 2,3 / 2 / 1,45 / 1,2, Leben ×3 bis ×1,5, Schaden ×1,5, Tempo ×0,82 | Die Schwachstellen wachsen mit: auf den Kern zielen. Schwere Waffen, einzeln ausschalten. |
| MARTYRDOM | Auf jedem Kopf brennen Kerzen, und jede Maschine geht beim Sterben hoch, auch zwischen ihren Nachbarn. | Radius 3,6-9 m, Soldaten 34-95, Nachbarn 150-340, Mauern 40-420, Zündung nach 170-330 ms, höchstens 5 je Tick | Abstand halten, in die Mitte schießen, Ketten auslösen. Nichts direkt an der Mauer töten. |
| VIGIL | Lichter aus. Man sieht nur ihre Augen. Sie schießen auf Mündungsfeuer, auf den, der sie trifft, auf alles unter 13 m und auf alles im Licht einer Leuchtkugel. | Mündungsfeuer 2,2 s, Leuchtkugel alle 13-19 s, 11 s lang, Radius 24 m | Schießen, umziehen. Aus dem Licht bleiben und es nutzen: dort sind auch sie zu sehen. |
| THE HOUR | Eine haushohe Glocke hängt aus den Wolken. Alle 30 s schlägt sie, und alle Maschinen knien; danach kommen sie schneller. | Erster Schlag nach 22 s, 3 s Anschwingen, 3,2 s Knien, Schaden ×1,6, dann 7 s Tempo ×1,5. Der Chip zählt („THEY KNEEL IN 12“), die ersten zwei Schläge einer Partie sagt auch die Textzeile an. | Nachladen, bevor sie schlägt. Schwere Waffen und Rufe für den Schlag aufheben, danach in Deckung. |
| PROCESSION | Die Welle kommt auf einer Bahn als Kolonne im Gleichschritt, fünf nebeneinander, vorn ein Banner. Kurz vor dem Posten oder an einer Mauer bricht sie auseinander. | Tempo 3,1 m/s, Bruch 34 m vor dem Posten, Halt 3,5 s, wenn der Träger fällt, danach nimmt der nächste das Banner auf | Träger erschießen, Halt ausnutzen, Artillerie in die Kolonne. Minen und Mörser auf die eine Bahn. |
| HOLY OIL | Der Boden ist geölt. Soldaten rutschen, Maschinen verlieren den Halt, reißen andere mit und liegen auf dem Rücken. Explosionen, die eine Maschine treffen, setzen das Öl in Brand. | Griffigkeit ×0,11, Ausrutscher alle 4-11 s, liegt 0,7-1,5 s, Schaden im Liegen ×1,35, Feuer 3,4 m, 5 s, 26/s, höchstens eins je 0,9 s | Früh bremsen, nicht am Abgrund laufen. Granaten in liegende Haufen. Schwere Maschinen rutschen nicht. |

Fest verbaute Geschütze und Bosse behalten ihr eigenes Verhalten; Bosse knien nicht, rutschen nicht und sehen im Dunkeln.

## GRAVITY ENGINE

LOW GRAVITY hängt an einer Maschine: Über dem mittleren Fabrikator der umkämpften Linie schwebt ein Ring mit orangem Kern, aus dem ein
violetter Strahl in den Himmel geht. Fehlt der mittlere Fabrikator, trägt sie der, der dem Posten am nächsten liegt.

- **Schutz.** Solange die Schildkuppel darunter steht, nimmt sie keinen Schaden, auch nicht aus der Luft. Erst die Masten der Kuppel
  zerstören (oder die Kuppel überlasten, oder EMP), dann ist der Kern offen. Am Wegpunkt steht, was als Nächstes dran ist.
- **Zerstört** (3000 HP, der Kern zählt doppelt): Alle Flieger verlieren 60 % ihrer Gesundheit und fallen, alle anderen taumeln
  1,6 s, die Litanei ist vorbei und zahlt sofort. Wer den Fabrikator darunter sprengt, holt sie mit herunter.
- **Front.** Wechselt die Front, zieht sie zum nächsten Fabrikator um.

Regeln: `server/modes/conquest/invasion/extras/litany/engine.js`, Einheit `gravitor`. Test: `node tools/invasion/explain-test.mjs`.

## Für andere Extras

`policy.extras.get('litany')?.api`:

- `current()` Id der laufenden Litanei oder `null`, `next()` die angesagte
- `list` alle Ids in Tabellenreihenfolge
- `force(id | null)` während einer Welle sofort, sonst für die nächste; `null` = still
- `draw(wave, character?)` was das Buch für eine Welle vorsieht, auch über Welle 12 hinaus (reine Funktion aus Seed und Welle)

Auf der Leitung: `x_litany_next [Index, Welle]`, `x_litany_on [Index, Welle]`, `x_litany_done [Index, Supply]`,
`x_litany_flare [x, y, z, ms, Radius]`, `x_litany_swing [ms]`, `x_litany_toll [Einheiten]`, `x_litany_halt [x, y, z]`,
`x_litany_break [x, y, z, Einheiten]`. Zustand: `x.litany = { id, wave, on }`, bei THE HOUR dazu `t` (Serverzeit des nächsten
Schlags) und `p` (Ort der Glocke), bei PROCESSION `b` (Nummern der Bannerträger), bei LOW GRAVITY `e` (Id des Fabrikators unter der GRAVITY ENGINE) und
`o` (1 = Kern offen). Ihre Ansagen sind gewöhnliche `banner`-Zeilen. Bit 16 der Einheiten-Flags sagt, dass eine
Einheit gerade taumelt, kniet, marschiert oder rutscht.

## Debug

- `inv:debug:x:litany_<id>`: `gravity helium giants martyrdom vigil hour procession oil`. In der Welle sofort, in der
  Bauphase für die nächste Welle (auch für ein folgendes `wave:<n>`)
- `inv:debug:x:litany_off` die nächste Welle bleibt still, die laufende endet
- `inv:debug:x:litany_toll` das, was die Litanei ab und zu tut, jetzt: Glocke in 3 s, Leuchtkugel, alle rutschen aus

## Töne

Alle 16 [Rezepte](../../public/js/invasion/audio/extras/litany.js) wurden mit Spielwerten gerendert und abgehört.
8 nutzen die [Klangbank](../audio/invasion-sounds.md#litany). Fehlt eine Aufnahme, spielt das vollständige Syntheserezept.
Bei `Synthese` erzeugt das Spiel den Klang immer selbst.
Die Zeiten gelten für typische Spielwerte und schließen den Ausklang ein.

| Name | Rolle | Länge | Stimmung | Aufnahmegruppe oder Synthese |
| --- | --- | --- | --- | --- |
| `litanyCall` | Ansage der nächsten Litanei, mit dem Chip | 3,65 s | eine Glocke, zwei Orgelstimmen fragen, die dritte antwortet nicht | `calls-ring`, `airship-manual` |
| `litanyOn` | die Welle beginnt | 3,09 s | voller, schwellender Akkord auf Trommel, feierlich drohend | Synthese |
| `litanyDone` | ausgesungen, Zulage | 2,46 s | Akkord sackt ab, Balg atmet aus, zwei kleine Glöckchen | Synthese |
| `litanySwing` | die Glocke schwingt an | Schwingzeit, meist 3 s | ächzende Kette, schweres Joch, wachsende Unruhe | `contraptions-creak` |
| `litanyToll` | der Schlag | 5,2 s | haushohe Bronze, im Bauch, mit langsamer Schwebung | `calls-toll`, `calls-ring` |
| `litanyFlare` | Leuchtkugel des Chors | 3,93 s | dumpfer Abschuss, Pfiff, langes Zischen | Synthese |
| `litanyDeflate` | toter Helium-Kämpfer fliegt | Flugzeit, 0,8 bis 1,6 s | hohes, flatterndes Quietschen bis zur Landung | `litany-deflate` |
| `litanyPop` | er platzt | 0,25 s | trockener Knall, klein | `litany-pop` |
| `litanySqueak` | Schlachtruf der Kleinen | ca. 0,15 s | Quietschen, eifrig | Synthese |
| `litanyGiant` | ein Riese räuspert sich | 2 s | sehr tief, langsam | `airship-groan` |
| `litanyFuse` | Kerzen in der Nähe (< 9 m) | 0,68 s | trockenes Knistern, Warnung | Synthese |
| `litanyStep` | Taktschlag der Kolonne, 1,62 je s | 0,36 s | viele Füße, jede zweite mit Trommel | `litany-step` |
| `litanyHalt` | Banner gefallen | 1,26 s | der Orgel geht die Luft aus, Füße stolpern | Synthese |
| `litanyBreak` | sie brechen aus | 1,36 s | zweistimmiges Horn bricht ab, leise Schritte darunter | Synthese |
| `litanySlip` | jemand rutscht aus | 0,67 s | Rüstung schlägt auf und klappert nach | `calls-slap` |
| `litanyFloat` | jemand schwebt vorbei | 1,8 s | gläsernes Gleiten, entrückt | Synthese |

## Offen

- Die Balance über eine ganze Partie ist noch offen.
- Der Schockring der Glocke wurde nach der letzten Korrektur (Shader-Kante, Helligkeit) in keiner Aufnahme mehr gesehen; Glocke, Chip und Knien zeigen den
  Schlag auch ohne ihn.
- Auf dem Handy steht der Name links über der Minikarte statt unter der Linienanzeige, die Regel daneben (Hochformat: neben READY).
- Granaten, Raketen und Fahrzeuge behalten normale Schwerkraft und Griffigkeit.
- Die Trefferzonen bleiben auch bei liegenden, taumelnden und knienden Maschinen aufrecht (beim Knien sinken sie mit ab).

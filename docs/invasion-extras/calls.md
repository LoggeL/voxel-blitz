# Extra `calls`: vier neue Unterstützungsrufe

BELL DROP, FREIGHT 404, DECOY REGIMENT und HORNETS stehen auf der zweiten Seite der Hotbar.
Zahlen: `shared/invasion/extras/calls.js`, Preise und Abklingzeiten: `SUPPORT_CALLS` in `shared/invasion/rules.js`.
Server: `server/modes/conquest/invasion/support/calls/<id>.js` und `support/knock.js` (werfen, läuten).
Client: `public/js/invasion/support/{bell,freight,decoys,hornets,toll}.js`, Modelle über `forge.js`,
Klang und Bahnhinweis in `public/js/invasion/extras/calls/index.js`.

## Die Rufe

| Ruf | Preis | Pause | Vorlauf | Wofür |
| --- | --- | --- | --- | --- |
| BELL DROP | 550 | 110 s | 4,0 s | dicker Haufen, gepanzerte Ziele öffnen, danach Deckung |
| FREIGHT 404 | 600 | 120 s | 4,2 s, manchmal bis 2,6 s mehr | alles auf einer Linie von 112 m |
| DECOY REGIMENT | 350 | 80 s | 2,2 s | Feuer abziehen, Zeit gewinnen |
| HORNETS | 425 | 85 s | 1,8 s | Flieger, Gelenke, Sensoren |

**BELL DROP.** Aufschlag 6,5 m Radius, 2600 Schaden; darunter bleibt nichts stehen. Der eine große Schlag reicht 26 m,
lässt Maschinen 3,2 s taumeln (Bosse 1,1 s) und öffnet ihre Schwachstellen für 6,5 s, auch solche, die sonst
geschlossen sind. Die Glocke bleibt 75 s als Deckung stehen. Jede große Explosion und jeder schwere Rumpf an ihr lässt sie
läuten: Welle von 14 m, 1,3 s Taumeln, höchstens alle 2,2 s, ein Riss mehr. Nach dem siebten Mal zerspringt sie
(8 m, 700 Schaden). *Gegenmittel:* Der Schatten und die Pfeife warnen 4 s lang. Die Glocke trifft auch eigene Bauten
und macht auch den Maschinen Deckung.

**FREIGHT 404.** Wird wie ein Luftschlag als Linie gezielt. Schienen rollen sich aus, wo der Boden fehlt, auf Böcken; an beiden
Enden steht ein Tunnel ohne Berg. Hupe, Licht, dann Lok und fünf Wagen mit 34 m/s. Leichte Maschinen fliegen, schwere
werden zur Seite geschoben (1700 / 2300 Schaden). Mit 40 % Chance steht DELAYED auf der Tafel. Riesen ab 2,4 m Radius halten den Zug auf:
sie nehmen 3600, der Zug entgleist und seine Wagen gehen nacheinander hoch (11 m, 1300 je Wagen).
Soldaten auf dem Gleis verlieren 8 HP, viel Höhe gewinnen sie und einen Brief von der Bahn.
*Gegenmittel:* Wer die Linie verlässt, dem passiert nichts; schnelle Einheiten schaffen das. Eigene Bauten auf dem Gleis
nehmen 55 % des Schadens.

**DECOY REGIMENT.** Zehn Gummisoldaten und ein Panzer, 55 s lang. Maschinen halten sie für doppelt so nah, wie sie sind.
Vier Treffer, dann pfeift einer davon. Der Panzer hält 16 aus; stehen genug Einheiten um ihn (4 Punkte, schwere zählen 2,
Belagerung 4), bläht er sich 1,1 s auf und geht mit einer echten Ladung hoch (9,5 m, 1250).
*Gegenmittel:* Flächenwaffen räumen das Regiment auf einmal ab. Sie halten keine Kugel auf und nehmen keinen Posten zurück.

**HORNETS.** 30 Drohnen in sechs Schwärmen, 15 s, 60 m. Zuerst Flieger (2,2facher Schaden, langsamer), dann Teile, dann der Rest.
Wer Hornissen in den Sensoren hat, sieht niemanden. *Gegenmittel:* Nach sieben Stichen ist das Opfer durch, und jedes Opfer
kostet den Schwarm eine Drohne; gegen Panzerung ohne freie Teile tun sie fast nichts, für einen Haufen leichter Einheiten sind sie zu wenige.

## Bedienung

- Taste `-` (Aktion `callPage`, umbelegbar) blättert; 5 bis 0 gelten für die sichtbare Seite. Das Feld rechts zeigt 1/2 oder 2/2,
  Seite 2 hat bernsteinfarbene Rahmen.
- Controller: Steuerkreuz unten geht durch alle bereiten Rufe beider Seiten, im Zielmodus blättern Y und LB.
- Touch: Antippen des Seitenfelds. Die Leiste ist nicht breiter als vorher, der Streifen darüber ist frei.

## Debug

`inv:debug:x:calls_<bell|freight|decoys|hornets>[_<Meter voraus>[_<Vierteldrehungen>]]`, kostenlos, vor dem Absender.
Ohne Angaben: bell 24 m, freight 26 m quer zum Blick, decoys 14 m, hornets 10 m.
Test: `node tools/invasion/x-calls-test.mjs` (Server und Client-Darstellung zusammen).

## Klänge (`public/js/invasion/audio/extras/calls.js`, synthetisch, von niemandem gehört)

| Name | Rolle | Länge | Stimmung |
| --- | --- | --- | --- |
| `callsBellFall` | Glocke fällt | bis 4 s | tiefer werdendes Pfeifen, die Glocke summt schon im Wind |
| `callsToll` | Aufschlag und großer Schlag | 8 s | riesig, langsam schwebend, 87 Hz |
| `callsRing` | Glocke antwortet | 4 s | kleiner, mit jedem Riss schnarrender |
| `callsBellBurst` | Glocke zerspringt | 1,8 s | falscher letzter Ton, Scherben |
| `callsRails` | Schienen rollen aus | 1,8 s | Klirren, immer schneller |
| `callsHorn` | Hupe | 2,3 s | fünfstimmiger Dampfakkord, kurz, lang |
| `callsTrain` | Vorbeifahrt | 5 s | Masse, Schienenstöße im Vierertakt |
| `callsSlap` | Maschine getroffen, gelandet | 0,3 bis 0,7 s | Blech gegen mehr Blech |
| `callsDerail` | Entgleisung | 2 s | Kreischen, sechs Schläge |
| `callsBonk` | Soldat und Zug | 0,9 s | Rumms, Helm, aufsteigender Ton |
| `callsPump` | Regiment steht auf | 1,1 s | Zischen und Plopp, neunmal |
| `callsPoke` | Treffer auf Gummi | 0,15 s | Quietschen |
| `callsSqueal` | Gummisoldat fliegt | 2,7 s | peinlich, Panzer eine Oktave tiefer |
| `callsFuse` | Panzer bläht sich | 1,1 s | Gummi unter viel zu viel Druck, Piepen |
| `callsSag` | Dienstschluss | 3 s | ein langer Seufzer |
| `callsHive` | Kiste springt auf | 1 s | Klappen, Anlaufen der Motoren |
| `callsBuzz` | Schwarm, überlappt sich | 1,15 s | klein und wütend |
| `callsSting` | Stich | 0,05 s | trockenes Ticken |
| `callsHivePops` | Rest geht hoch | 0,8 s | Knallfrösche |

## Offen

- Preise und Schaden sind gerechnet, nicht gespielt.
- Die Klänge hat niemand gehört.
- Bots rufen bisher keine Unterstützung, auch keine der alten; das bleibt so.
- Tricks für `overkill`: `express` (sechs Abschüsse mit einem Zug) und `bellhop` (fünf unter einer Glocke).

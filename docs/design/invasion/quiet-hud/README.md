# Invasion: die ruhige Anzeige

Mit den zehn Extras standen in einem Angriff bis zu 17 Felder gleichzeitig auf dem Schirm, und bis zu sechs davon
meldeten dasselbe Ereignis. Drei Entwürfe (`quiet-a`, `quiet-b`, `quiet-c`, Prompts daneben), gewählt ist **A**.

## Regeln

1. **Keine Kästen.** Schrift und Symbole stehen mit Schatten direkt auf dem Bild.
2. **Eine Stimme.** Alles in Worten kommt über eine einzige Textzeile (`public/js/invasion/voice.js`, `radio/`). Ansagen
   und Funk wechseln sich ab, nur Dringendes fällt dem Funk ins Wort. Was die Ansage gesagt hat, wiederholt der Funk nicht.
3. **Im Angriff nur, was man zum Kämpfen braucht.** Linien, Welle, Restgegner, Boss, Karte, Munition, Leben, Rufe.
   Truppliste, Rang, Kartenhinweis, Preise und Namen der Rufe gibt es zwischen den Wellen
   (`body[data-inv-phase]`, `public/styles/invasion-quiet.css`).
4. **Bekanntes tritt zurück.** Feldhandbuch und Reliktname zeigen sich einige Sekunden, wenn sie neu sind.
5. **Wegpunkte beschriften sich beim Hinsehen.** Ein Fabrikator ist eine Raute, Entfernung und Zustand stehen daran nur
   in der Bildmitte. Von den Linien ist draußen nur die markiert, um die gekämpft wird.

## Wo was steht

| Ort | Inhalt |
| --- | --- |
| oben Mitte | Linien, Welle, Restgegner; darunter der Boss; darunter ein Zeiger, wo jemand gebraucht wird |
| unten Mitte | die Textzeile, darunter Nachschub und Rufe, dazwischen Berthas Ladung als Linie |
| unten links | Karte |
| unten rechts | Munition, Granaten, Leben; mit einem Relikt in der Hand dessen Ladung |
| rechts | Stil-Note |

## Ergebnis

`result-desktop.jpg` (1440 × 900), `result-portrait.jpg` (390 × 844), `result-landscape.jpg` (844 × 390), aufgenommen mit
`tools/invasion/capture-game.mjs`. Abweichungen von A: Der Zustand des Bosses steht als Wort am Balken, weil sich danach
richtet, wann man schießt. Am Handy bleiben die Knöpfe umrandet.

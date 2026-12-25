# Invasion: im Spiel erklären, was die Dinge tun

Nach der ersten ganzen Partie (24.12.2026) war klar, was niemand verstanden hatte: Feldmodule, WRECKING ARM und TREBUCHET, die Glocke,
die niedrige Schwerkraft, BERTHA und die Ausrüstung, die unten auf dem Einsatzbildschirm stand. Je drei Entwürfe mit ImageGen (Prompts
daneben), gewählt sind **build-a** und **deploy-a**.

## Baumodus (build-a)

Eine Zeile über den Bauwerken statt eines weiteren Kastens: Name und Zweck links, wogegen es hilft und welche Module es nimmt rechts.
Die Modulkarte sagt „UPGRADE · PICK ONE“ und steht im Baumodus über der Leiste, damit sie die Textzeile in der Mitte nicht verdeckt.
Am fertigen Turm ohne Modul steht außerhalb des Baumodus eine kurze Aufforderung mit der Taste.

Verworfen: **b** (Bauwerke in vier Gruppen mit Überschriften, Text frei darüber), weil sich die gelernten Tasten verschieben, und
**c** (Karte mit Zeichnung rechts neben der Leiste), weil sie ein weiterer Kasten ist (Regel aus `../quiet-hud/README.md`).

## Einsatzbildschirm (deploy-a)

Zwei Schritte in Lesereihenfolge: „1 YOUR LOADOUT“ oben, „2 WHERE“ darunter mit der Karte als flachem Streifen, Einsatzorten und DEPLOY
rechts. Jeder Platz erklärt sich in einem Satz, Rufe zeigen ihren Preis. Conquest behält seinen Bildschirm.

Verworfen: **b** (Liste links, Karte rechts), weil die Auswahl schmal wird, und **c** (Ausrüstung unter der Karte), weil sie genau dort
übersehen wurde.

Abweichung vom Entwurf: Am Handy steht nur die Zahl des Preises, und quer liegen Ausrüstung und Karte nebeneinander.

## Ergebnis

Aufgenommen mit `tools/invasion/capture-game.mjs`:

| Datei | Zeigt |
| --- | --- |
| `result-deploy.jpg` | Einsatzbildschirm, 1280 × 720 |
| `result-deploy-portrait.jpg`, `result-deploy-landscape.jpg` | dasselbe am Handy |
| `result-build.jpg`, `result-build-portrait.jpg` | Erklärzeile und Modulkarte |
| `result-engine.jpg` | GRAVITY ENGINE, Kern offen |

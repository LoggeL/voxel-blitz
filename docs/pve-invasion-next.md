# Invasion: Backlog für die nächste Session

Stand 17.12.2026. Zusammengeführt aus den Reviews und nach Priorität sortiert. Die Punkte sind noch nicht einzeln nachgeprüft, Zeilennummern können sich verschoben haben, und Aussagen zu Performance und Mobile sind teils nur abgeschätzt.

## Aus der Spielrunde vom 24.12.2026

Erledigt (Branch `feature/invasion-playtest`): klare Fehler (Paket 1) sowie Druck und Finale (Paket 2, siehe „Druck" in
`pve-invasion.md` und `invasion-extras/flagship.md`) und Verständlichkeit (Paket 3: Erklärzeile und Hinweise im Baumodus, Ansage der
Wellenregel, GRAVITY ENGINE, Straßentrupp, neuer Einsatzbildschirm, siehe `design/invasion/explain/README.md`). Alles ungespielt, neue
Töne ungehört. Idee aus der Runde, nicht vereinbart: die Knie der CATHEDRAL sichtbar als Schildgeneratoren.

## Vor dem Deploy

1. **Rollback absichern (Migration 5)**
   Der erste Start legt Migration 5 an, und der alte Build startet danach nicht mehr. Vor dem Push `pg_dump` ziehen, `ADD COLUMN IF NOT EXISTS` verwenden und den Rückweg dokumentieren (Zeile 5 aus `vb_schema_migrations` löschen).
   `server/persistence/schema-invasion.sql:2`, `server/persistence/postgres.js:110`

2. **Den Push selbst absichern**
   Kein `git add -A`, denn der `node_modules`-Symlink wird nicht ignoriert und könnte im Hauptcheckout die echten Module ersetzen. In Dokploy prüfen, dass `INVASION_DEBUG` nicht gesetzt ist (sonst hat jeder God-Mode), und das Image einmal mit Conquest, einem anderen Modus und Invasion booten.
   `.gitignore`, `server/modes/conquest/invasion/policy.js:73`

3. **Serverlast neben laufendem Conquest messen und begrenzen**
   Alle Räume teilen sich einen Node-Prozess, und auf der VoxelBox droht eine späte Welle auch Conquest ruckeln zu lassen; dort den Tick-p95 messen und gleichzeitige Invasion-Räume begrenzen. Die wahrscheinlichsten Bremsen sind Flowfields, die nach jeder Blockänderung neu rechnen, und ungeteilte Flood-Fills beim Einsturz.
   `server/modes/conquest/invasion/units/nav.js:304`, `server/modes/conquest/invasion/destruction.js:686`

4. **Sieg über die CATHEDRAL kann als Niederlage enden**
   Der Boss zählt während seines 4,3 Sekunden langen Zusammenbruchs noch als eroberende Einheit, sodass die letzte Linie fallen kann. Sterbende Einheiten aus der Zählung nehmen und `overrun` in dieser Zeit sperren.
   `server/modes/conquest/invasion/units/behaviors/cathedral.js:352`, `server/modes/conquest/invasion/lines.js:176`

5. **Support-Rufe und Raketen wirken nicht auf die CATHEDRAL**
   Lance, Napalm, Sentry und Raketen auf normale Panzerung machen 0 Schaden, fühlen sich aber teils wie Treffer an. Schaden auf das nächste Knie bzw. beim Knien aufs Herz leiten und echte Immunität mit Sound und Hinweis zeigen.
   `server/modes/conquest/invasion/units/behaviors/cathedral.js:349`

6. **Welle 1 überrumpelt neue Spieler**
   Die 60 Sekunden Bauzeit laufen schon während Laden und Deploy-Screen, und bei Wellenstart bleibt der Baumodus offen, sodass Linksklick Wände setzt statt zu schießen. Timer erst starten, wenn ein Mensch lebt, und den Baumodus bei Angriffsbeginn schließen.
   `server/modes/conquest/invasion/director.js:270`, `public/js/invasion/build/index.js:429`

7. **XP-Farm mit Sandsäcken schließen**
   Das Startbudget kauft 25 Sandsäcke, die ohne jeden Kampf die vollen 250 XP bringen, und in jeder neuen Lobby geht das wieder. Bau-XP erst zahlen, wenn eine Welle geschafft ist und die Struktur noch steht.
   `server/career-invasion.js:95`

## Offen nach den zehn Extras (22.12.)

- Entschieden: Artilleriebeschuss ist fair, Panik ist in Ordnung. `BARRAGE.*` und `STRAY.*` bleiben, wie sie sind.
- Noch niemand hat eine ganze Partie mit allen Extras gespielt. Zuerst ansehen: wie voll die Wellen 8 bis 11 werden (Litanei, REFECTORY
  oder EVENSONG, Bertha), was die neuen Rufe kosten, wie oft Relikte fallen. Offene Punkte je Extra stehen auf seiner Seite.
- Die Anzeige ist nach dem Urteil „gottlos überladen“ ausgemistet (`docs/design/invasion/quiet-hud/README.md`): eine
  Textzeile, keine Kästen, im Angriff nur das Nötige. Offen ist, ob jemand im Spiel etwas vermisst, zuerst Truppliste und Preise der Rufe.
- Die Klänge haben zwei Hörmodelle beurteilt, kein Mensch. In der letzten Runde gewinnen 12 von 20 geänderten Klängen; bei
  acht (`overkillTrick`, `contraptionsPick`, `contraptionsClear`, `crush-stone`, `chute`, `loop-flight`, `relicsSwing`,
  `outpost-charge`) widerspricht sich das Modell von Runde zu Runde, dort entscheidet das Ohr.
- Controller: Leitstand der Bertha, Abstimmung (R3) und zweite Hotbar-Seite sind geschrieben, aber mit keinem Gerät geprobt.
- Rekorde (`profile.invasion.best`) sind mit dem Dateispeicher geprüft, nicht mit PostgreSQL (`tools/postgres-test.mjs` braucht Docker).

## Offen nach der Belagerungs-Welle (22.12.)

- Module, Abrisstrupps, Störfeuer und Batterien sind nur mit Tests und stummen Aufnahmen geprüft, nicht gespielt. Zu stellen sind
  zuerst `STRAY.everyS`, `STRAY.panic`, `BARRAGE.everyS` und `BARRAGE.shell.damage`.
- Alle neuen Klänge sind synthetisch (`audio/synth.js`) und noch ungehört.
- Verbündete Soldaten rüsten keine Türme um.

## Offen nach dem Umbau (21.12.)

Erledigt sind damit die Punkte 5, 8, 12, 13, 15 (Reparatur im Angriff), 16, 24 und der Marker-Teil von 23.

- Balance ist mit Bots gerechnet (`tools/invasion/balance-sim.mjs`), nicht mit Menschen gespielt. Welle 8 gehört noch
  weitgehend den MG-Türmen.
- Keine eigenen Sounds: Einsturz, Droppod-Türen, Pylon, Raketenabwehr, Truppsignal, TEMPLAR-Schild.
- Verbündete bauen nichts Neues und bemannen keine Türme.
- Die große Karte ist quadratisch und bei 1024 × 320 m zu zwei Dritteln leer.
- Der Staub einstürzender Türme ist recht weiß, der Rauch des lüftenden TEMPLAR sehr dicht.
- Serverkosten auf der Produktions-CPU sind nicht gemessen.

## Offen nach der Feedback-Welle (17.12.)

- Balance von Wellenkurve, BASILICA, VIGILs, Zurückholen und Bots ist gerechnet
  und getestet, aber nicht durchgespielt.
- GUNSHIP: mit Controller und Touch feuert es entlang der Nase statt aufs
  Fadenkreuz; Bauchkanone im Spiel und Bots als Piloten ungeprüft.
- Keine eigenen Sounds für Railgun-Geschütz, BASILICA, VIGIL und MASON.
- Die Blitze der TESLA COIL könnten nahe der Mündung schwarz rendern (bei der
  Railgun trat das mit demselben Effekt auf).

## Offen nach der Modular-Welle (17.12. abends)

Aus dem zweiten Playtest (31 min, Transkript in mitschrift). Leitsatz: Gegner modular, keine Stat-Bombs.
Gebaut: Teile mit Folgen bei allen Einheiten (siehe "Teile und ihre Folgen" in `pve-invasion.md`),
Schadensstufen und Schrott, Trefferarten (Teil/Panzerung/geblockt), Boss-Teileleiste und Kraftfeld,
Eingänge >= 150 m, Fabricator-Sperre über 2 Wellen mit Wachgeschützen, Angriffsrichtung im HUD,
CANDLE, ZEALOT, Gegner-Rauch, mehr Luft, Respawn an der Front, Nachschub, Krater-Bergung.

- Balance ungespielt: Wirkung der Teile (Ketten, Schaufel, Beine), CANDLE-Schwärme (bis ca. 19 Lufteinheiten
  in W11), Spray und Rauch, Fabricator-Wachen (70 Supply je VIGIL, kleines Farm-Risiko).
- Gunship: fliegt vorwärts, beschleunigt aber träge (ca. 9 m in 3 s) und stirbt bei 50-60 m Höhe an Türmen
  und Klippen. "Kommt nicht vorwärts" ließ sich nicht reproduzieren; im Playtest beobachten.
- Armory-Loadout im Stil von Helldivers (Ausrüstung aus einer Armory, Soldaten zusammenstellen) statt des
  Conquest-Klassensystems: nicht angefangen.
- "Riesiger Core, der schießt" (Transkript 05:20): unklar, was gemeint war; nachfragen.
- Idee Endwelle: FACTORY-STRIDER (laufende Fabrik, die Einheiten ausspuckt) neben der BASILICA.
- Thema: Spieler lesen die Gegner teils als Untote statt heilige Maschinen; mehr Orgel, Glocken, Gold.
- Keine eigenen Sounds: Teile-Abwurf, Rauchwurf, CANDLE-Schrei/Zischen, ORGANIST-Wangenkanonen, "geblockt"
  (benutzt heute `scrape()`), Fabricator-Sperre, Bergung eines Panzers.
- Fabricator-Markierungen auf der Minikarte, Linienleiste auf Touch (eine Zeile höher) ansehen.
- Ketten brechen bei Schwärmen (MITE/ACOLYTE) noch nicht; Schwellwert 200 wird in 8 s nicht erreicht.

## Spürbar besser

8. **Trefferzonen zählen falsch**
   Kopfschüsse auf kniende, beißende oder kletternde Gegner bekommen keinen Multiplikator, und geschlossene Schwachpunkte schlucken Treffer. Außerdem spult die Lag-Kompensation die Hitboxen zurück, aber nicht die Pose.
   `server/sim/combat.js:782`, `shared/player-hitboxes.js:288`, `server/modes/conquest/invasion/units/system.js:215`

9. **Guter Treffer und Panzertreffer müssen sich unterscheiden**
   Panzerung blitzt und klingt heute fast wie ein Schwachpunkt, und Turm-Kills spielen den eigenen Kill-Marker. Flash, Sound, Marker und Schadenszahl nach Trefferart trennen und Unterbrechungen mit Fortschrittsring und eigenem Cue zeigen.
   `public/js/combat/feedback.js:286`, `public/js/ui/damage-numbers.js:42`

10. **Gefahren lesbar machen**
    Freundliche und feindliche Bodenringe sehen fast gleich aus, abgebrochene Angriffe warnen weiter, und bei STILT suggeriert der Ring ein Ausweichen, das nicht funktioniert. Auch fehlen Warntöne für mehrere gefährliche Angriffe, und eigene Türme klingen wie Gegner.
    `server/modes/conquest/invasion/units/behaviors/stilt.js:115`, `public/js/invasion/audio/cues.js:29`

11. **Zeigen, woher der Angriff kommt und wie es um die Linie steht**
    Die Angriffsseiten zeigt der Client jetzt (Linienleiste, Minikarten-Kompass, Push-Hinweis; `public/js/invasion/hud/front.js`). Offen: Nach einem Rückzug hängt die Eroberungsanzeige 120 Sekunden ohne Erklärung bei 50 %; hier gehören ein Countdown und eine Warnung vor Ablauf hin.
    `server/modes/conquest/invasion/director.js:195`, `public/js/invasion/hud/model.js:103`

12. **ABBOT-Kampf (Welle 6) reparieren**
    Die Koax-Schüsse erreichen stehende Spieler kaum, und ein Kettenbruch überspringt seinen Kanonen-Reload. Am Wellenende wird er zudem als Nachzügler zur Autoverfolgung, und am Posten kann man sich hinter ihn stellen und gefahrlos den Kern leerschießen.
    `server/modes/conquest/invasion/units/behaviors/abbot.js:199`, `server/modes/conquest/invasion/units/stragglers.js:25`

13. **CATHEDRAL-Kampf (Welle 12) verständlich machen**
    Der Bossbalken bleibt durch 12.000 Knie-HP voll, und das Herzfenster kann 16 Sekunden lang vom Team weg zeigen. Knie-HP und Herzfenster anzeigen, den Boss beim Knien zu einem Spieler drehen und das HUD in der Bildmitte solange ausdünnen.
    `server/modes/conquest/invasion/units/behaviors/cathedral.js:346`, `public/js/invasion/hud/index.js:257`

14. **Bauen weniger mühsam machen**
    Reparieren geht nur Stück für Stück, eingestürzte Teile sind vergessen, und eine Wandreihe reißt beim Ziehen ab. Dazu Halten-zum-Reparieren, Geisterpläne mit „Alles neu bauen“, fixierte Ausrichtung beim Ziehen und keine Bautasten mehr auf Shift.
    `server/modes/conquest/invasion/policy.js:499`, `public/js/invasion/build/index.js:323`

15. **Dominante Verteidigungen schließen**
    Wände lassen sich mitten in der Welle sofort und billig voll heilen, Türme können Gegner direkt am Spawn abfangen, und lange Labyrinthe werden nie aufgebrochen. Reparatur im Angriff kanalisieren, Spawns freihalten und die Pfadkosten fürs Durchbrechen deckeln.
    `server/modes/conquest/invasion/policy.js:499`, `server/modes/conquest/invasion/units/nav.js:127`

16. **Bots sollen wirklich helfen**
    Der Medic kommt nicht, wenn man 20 Meter vor der Mauer liegt, leergeschossene Bots bleiben stumm stehen, und auf „Need Medic“, „Need Ammo“ oder Befehle reagiert keiner. Menschen priorisieren, Munition nachfüllen und Comm-Anfragen an Bots vergeben.
    `server/modes/conquest/invasion/allies.js:586`, `server/bots.js:528`

17. **Respawn fair machen**
    „Front Line“ setzt einen teils kommentarlos eine Linie zurück, ein Recon-Beacon kann mitten in die Horde spawnen, und „Line n“ gibt keinen Spawnschutz. Gegnernähe auch gegen Choir-Einheiten prüfen und den tatsächlichen Spawnort anzeigen.
    `server/modes/conquest/invasion/policy.js:305`, `server/modes/conquest/deploy.js:268`

18. **Schwierigkeitskurve und Wellenprofil**
    Welle 2 und 6 haben harte Sprünge, Gegner können bei ihrem ersten Auftritt schon als Elite kommen, und ein schneller Boss-Kill löscht große Teile von Welle 12. Außerdem spielen sich 7 und 11 nicht wie versprochen, und zuletzt gelistete Heavies fallen still aus dem Budget.
    `shared/invasion/rules.js:172`, `server/modes/conquest/invasion/director.js:57`

19. **Controller spielbar machen**
    Mit Pad kann man weder Ready melden noch Wände reparieren oder verkaufen, und Y wechselt beim Durchblättern der Bauteile die Waffe. Auch das erste Tutorial nennt die falsche Taste.
    `public/js/invasion/hud/index.js:196`, `public/js/invasion/build/index.js:251`, `public/js/invasion/tutorial/steps.js:13`

20. **Handy spielbar machen**
    Ein Zielwisch, der auf einem Support-Icon beginnt, scharft den Ruf, und der nächste „Schuss“ kostet bis zu 550 Team-Supply. Außerdem liegt Verkaufen im Querformat rechnerisch außerhalb des Bildschirms, und Halten auf Place baut keine Reihe.
    `public/js/invasion/build/ui.js:36`, `public/styles/invasion-build.css:225`

21. **Client-Performance auf schwächeren Laptops**
    Nach dem Shader-Warmup kommen noch Punktlichter dazu (möglicher Freeze beim Matchstart), und alte 8-GB-Laptops mit Intel-Grafik landen automatisch auf High. Lichter vor dem Warmup anlegen, die GPU bei Auto prüfen und Schatten ferner Gegner begrenzen.
    `public/js/invasion/fx/sky.js`, `public/js/engine/graphics-quality.js:73`

## Ideen

22. **Fahrzeuge und Support-Rufe ausbalancieren**
    Der Heli ist in großer Höhe fast risikolos, während der Jeep solo ohne Schützen wenig taugt. Bei den Rufen sind Napalm, EMP und Resupply gegen Airstrike bzw. Munitionskiste kaum je die richtige Wahl.
    `server/modes/conquest/invasion/units/api.js:441`, `shared/invasion/rules.js:247`

23. **Koop-Kommunikation**
    Y soll auch Roboter für das ganze Team markieren, und ein Feed soll zeigen, wer Supply ausgibt oder wessen Turm verkauft. Dazu geteilte Baupläne als Geister und ein Debrief mit einer Zeile pro Mitspieler.
    `server/modes/conquest/spotting.js:174`, `server/modes/conquest/invasion/support/index.js:53`

24. **Trümmer als Gameplay**
    Ein auf Roboter gekippter Turm sollte Kills geben und Verbündete verschonen, eine einstürzende Wand die Angreifer davor treffen und Schutt sie bremsen. Trümmer, die eine Bresche versiegeln, sollten man gegen Supply räumen können.
    `server/modes/conquest/invasion/destruction.js:675`, `server/modes/conquest/invasion/structures/index.js:340`

25. **Gründe für den zweiten Run**
    XP und Abzeichen nach Schwierigkeit, „Neue Bestleistung: Welle 9“ im Ergebnis und ein paar Invasion-eigene Unlocks. Größer gedacht: eine gewürfelte Doktrin pro Match und ein Endlosmodus „Hold On“ nach Welle 12.
    `server/career-invasion.js:120`, `server/modes/conquest/invasion/policy.js:399`

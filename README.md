# Uebertre1ber · FACEIT-Dashboard

[Live-Dashboard](https://sharete.github.io/uebertre1ber-dashboard/) für die CS2-Crew. Die Startseite zeigt das ELO-Ranking. Im Vergleich können bis zu fünf Spieler ausgewählt werden. Die Profilansicht enthält Verlauf, Matches, Maps, Mitspieler und Highlights.

## Entwicklung

Node.js ab Version 20 und npm werden benötigt. Vom Repo-Stamm aus starten.

```sh
npm ci
npm run offline
npm test
python -m http.server 8080 --bind 127.0.0.1
```

[Lokale Vorschau](http://127.0.0.1:8080/) über HTTP öffnen. Die Detailansichten laden JSON nach und benötigen einen Webserver. Inter und Chart.js liegen unter `vendor/`. Avatare und Länderflaggen sind optional. Das Layout kommt vollständig aus `dashboard.css`.

- `npm run offline` erzeugt `index.html` aus dem vorhandenen Datenstand ohne API, Discord oder Änderungen an den Archiven. Das Datum des letzten Abrufs bleibt erhalten.
- `npm start` holt neue Daten mit `FACEIT_API_KEY`, erzeugt die Website und aktualisiert die JSON-Dateien. Der optionale Discord-Versand setzt konfigurierte Ziele voraus. Beim ersten Lauf oder nach mindestens 24 Stunden Pause wird der Versandstand ohne Nachversand eingerichtet.
- `npm test` prüft das erzeugte Paket, die Darstellung unsicherer Eingaben, Berechnungen, Zeiträume, Benachrichtigungslogik und Spielerverwaltung mit lokalen Daten und Testfällen.
- `node manage-players.js list` zeigt die aktiven Spieler. Für `add NAME`, `remove NAME` und `import-links` vorab die gewünschte Änderung prüfen. Der Import ersetzt die Liste erst, wenn alle Namen aufgelöst wurden.

## Kennzahlen

Die Zeiträume Tag, Woche ab Montag, Monat und Jahr beginnen in Europe/Berlin und betreffen den ELO-Trend. Der Aktivitätswert zählt Spieler mit mindestens einem Match in den sieben Tagen vor dem Datenstand. Die Platzierung bleibt bei Suche und Sortierung erhalten. Gleichstände teilen sich den Rang.

30, 60 und 100 beziehen sich auf die letzten verfügbaren Spiele jedes Spielers. Unbekannte Ergebnisse sind keine Niederlagen. Die Winrate zählt nur entschiedene Spiele. K/D wird aus den Summen und ADR nach Rundenzahl gewichtet berechnet. Bestwerte erfordern ein vollständiges Fenster für die jeweilige Kennzahl. Rollen und Konstanz sind eigene Heuristiken, keine offiziellen FACEIT-Statistiken.

Ein ELO-Punkt benötigt einen bestätigten Wert. Ein Match ohne ELO bleibt als Lücke erhalten. Einzelne Änderungen benötigen einen passenden API-Wert oder zwei eindeutig zugeordnete benachbarte Messungen. Für N Spiele werden N Änderungen benötigt. Die Vergleichsachse richtet die jeweils neuesten Matches rechts aus. Ein gemeinsames Spiel erfordert dieselbe Match-ID und dasselbe Team in allen gewählten Fenstern.

## Aufbau

- `index.js`, `src/api.js`, `src/cache.js`, `src/pipeline.js`, `src/notifier.js` übernehmen Abruf, Snapshots, Awards und Versand.
- `src/stats.js` berechnet die Kennzahlen. `src/view-model.js` verwaltet die Auswahl der Daten für die Oberfläche.
- `index.template.html`, `dashboard.css` und `dashboard.js` bilden das Frontend. `src/renderer.js` erzeugt die veröffentlichte Seite. Änderungen am Template mit `npm run offline` übernehmen.
- Für das alte Archivformat (Version 1) wird beim ersten Profilaufruf zusätzlich der historische ELO-Cache geladen. Neue Version-2-Profile enthalten bereits zugeordnete Matchdaten. Die Offline-Auswertung kann fehlende Roster und ältere, nicht gespeicherte Spiele nicht rekonstruieren.
- Das Update ist in GitHub Actions alle 30 Minuten, bei bestimmten Änderungen auf main und manuell vorgesehen. Der Zeitstempel im Dashboard zeigt den tatsächlichen Datenstand.

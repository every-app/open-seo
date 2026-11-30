# Stand (lippistudio-Fork)

Fork von [every-app/open-seo](https://github.com/every-app/open-seo) (`upstream`), unser Fork ist
`lippistudio/open-seo` (`origin`). Zweck: selbst gehostetes SEO-Werkzeug (Keyword-, Ranking- und Seitenanalysen über
DataForSEO) für die Kunden-Websites des Studios. Die übrigen Dateien stammen vom Hersteller.

## Stand

Stand: 2026-11-30 · Status: **aktiv** (läuft auf brainlap unter http://localhost:3001)

- Fertig: eigener Commit auf `chore/ignore-backups-compose-dataforseo-env` – Backups beim Selbsthosten ignoriert,
  DataForSEO-Key wird an die Laufzeit durchgereicht (Key nur aus dem Tresor).
- Fertig: Branch mit `upstream/main` (v0.1.32) abgeglichen; die Standalone-Container laufen mit
  `restart: unless-stopped` und starten mit Docker beim Hochfahren von selbst.
- Funktionstest 2026-11-30: über die MCP-Schnittstelle (Key `api/openseo-mcp`) echte DataForSEO-Abfragen für
  Deutschland (`locationCode` 2276, `languageCode` de): Keyword-Kennzahlen in 3 s, Google-Ergebnisseite in 23 s,
  beides mit Daten. Die Projekte stehen standardmäßig auf USA/Englisch; für deutsche Kunden das Land im Projekt
  umstellen oder bei jeder Abfrage mitgeben.
- Browser-Test 2026-11-30: Anmeldung und Keyword Research in der Oberfläche auf brainlap
  („webdesign hamburg“, Deutschland): Kennzahlen, Trend, 17 Google-Treffer und 122 Keyword-Ideen. Die Oberfläche ist
  nur auf brainlap selbst erreichbar; von einem anderen Rechner aus per SSH-Tunnel
  (`ssh -N -L 3001:127.0.0.1:3001 brainlap`).
- Offen: `offen liste --projekt OpenSEO`

## Betrieb

Start (einmalig bzw. nach einem Update):

```sh
cd /home/agenticengineering/dev/OpenSEO
COMPOSE_FILE=deploy/standalone/compose.yaml secret-run DATAFORSEO_API_KEY=api/dataforseo -- docker compose up -d
```

- Der Key steckt danach in der Container-Konfiguration und bleibt über Neustarts erhalten; `.env` bleibt ohne Key.
- Anmeldung: Passwort-Modus (`AUTH_MODE=password` in `.env`), Port 3001.
- Daten liegen in den Docker-Volumes `openseo-standalone_*`.
- Fallstrick: `docker compose pull` lädt alle Images gleichzeitig und scheitert dann an der Namensauflösung
  („lookup ghcr.io: no such host“). Die Images nacheinander mit `docker pull <image>` holen, dann
  `docker compose up -d --pull never`.

## Floorplan

Die Karte des Projekts liegt in `floorplan/` (`floorplan/index.html` im Browser öffnen; Fragen an die Karte:
`node floorplan/serve.mjs`). Nach Änderungen an Code, Dateien oder Struktur mit dem Skill `floorplan` aktualisieren und
mit committen; `floorplan/.cache/` bleibt draußen.

## Prüfen

Prüflauf: 2026-11-29 – ./pruefen.sh   (299 Testdateien, 2130 Tests, alle grün; 53 s. Ein Worker wurde bei Speicherknappheit abgebrochen, `QueryState.test.ts` lief einzeln grün)

Start: `pnpm install --frozen-lockfile`, dann `pnpm dev`; Anleitung für Agenten: `AGENTS.md`.

Wichtig: Die Abhängigkeiten müssen mit **pnpm** und dem festgeschriebenen Stand installiert werden. Mit `npm`
entsteht ein anderer Baum (u. a. eine andere `@better-auth/core`), dann schlagen 13 Testdateien mit Fehlern fehl, die
nach Programmfehlern aussehen, aber keine sind.

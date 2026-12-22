# SidelineOS-runbook

Modulares **Event-Runbook- & Ablaufplanungs-Plugin** für **SidelineOS (`@sidelineos/plugin-sdk` v3.0)** – zur inhaltlichen Strukturierung von Trainings, Spieltagen, Trainingslagern und Team-Terminen inkl. Verzahnung mit **Calendar**, **Attendance**, **Playbook**, **Video** und **pdfme**.

## Funktionsumfang

- **Universal Entity-Embed & Privat↔Space-Bibliothek:** Runbooks werden wie Playbook-Spielzüge oder Videos explizit per Entity-Picker in Termine oder Beiträge eingebunden (kompakte Vorschau mit Zeitplan, Checkliste & Öffnen-Link). Eigene private Vorlagen, Bausteine und unverknüpfte Entwürfe sind für den Ersteller direkt im Space nutzbar und als eigenständige Kopie zwischen Privat und Space übertragbar.
- **Zwei-Pass-Zeit-Engine:** Fortlaufende Zeitkette aus Startzeit + Dauer, optionale Fixzeit-Anker, **koppelbare parallele Zeitslots** mit automatischer Zeit-Verhandlung (Treffpunkte) sowie flexible Slots **„Bis zum nächsten Anker“**.
- **3-Regeln-Kollaboration:** Sichtbarkeit, Verantwortung und delegiertes Schreibrecht je Block (Rollen, `userTags`, Mitglieder & freie Track-Labels) – serverseitig ohne Daten-Leak durchgesetzt.
- **Erweiterbarer Block-Baukasten:** Eigene wiederkehrende Blocktypen in Inhalt und visueller Form gestalten und über das einheitliche **Import / Export**-Menü (`.runbook.json`, `.runbook-block.json`, `.runbook-pack.json`, `.runbook.md`, `pdfme`) austauschen.

## Lokale Entwicklung & Prüfung

```bash
npm install
npm run dev          # Interaktive SDK-v3.0-Host-Vorschau auf Port 3000
npm run lint         # TypeScript-Typprüfung (tsc --noEmit)
npm run build        # Baut Vorschau + dist/client.js, dist/client.css & dist/server.js
npm test             # Automatisierte Domain-, Backend- & Vertrags-Tests
npm run pack:plugin  # Erzeugt build-release/runbook.tar.gz + .sha256
```

## Dokumentation

- [01 · Überblick](docs/01-ueberblick.md)
- [02 · Nutzer-Dokumentation](docs/02-nutzer-dokumentation.md)
- [03 · Administration](docs/03-administration.md)
- [04 · Entwicklung](docs/04-entwicklung.md)

## Lizenz

GNU Affero General Public License v3.0 (`AGPL-3.0-only`), siehe [`LICENSE`](LICENSE).

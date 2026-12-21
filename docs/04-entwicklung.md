---
title: "Entwicklung"
description: "Architektur, PostgreSQL-Schema, Zwei-Pass-Zeit-Engine, SDK-v3-API, pdfme-Feldmapping und Tests."
section: entwicklung
order: 40
pluginId: "runbook"
category: "organisation"
audience:
  - developer
---

# Entwicklung – SidelineOS-runbook (SDK v3.0)

## 1. Lokales Setup & Skripte

```bash
npm install
npm run dev          # Lokale SDK-v3.0-Host-Vorschau auf Port 3000
npm run lint         # TypeScript-Typprüfung (tsc --noEmit)
npm run build        # Vorschau + dist/client.js, dist/client.css & dist/server.js
npm test             # Automatisierte Domain-, Backend- & Vertrags-Tests
npm run pack:plugin  # USTAR .tar.gz + SHA-256 unter build-release/
```

## 2. Datenbank-Schema (`plugin_runbook`)

Migration `migrations/001_init_plugin_runbook.sql` legt zwei isolierte Tabellen im Schema `plugin_runbook` an (kein direkter Zugriff auf `core.*` oder fremde Plugin-Schemas):

- `block_definitions`: Benutzerdefinierte Blocktypen je `(scope_type, scope_id, slug)` inkl. Visual-Konfiguration, Feldschema, Standard-Zeitmodus und Standard-Regeln.
- `runbooks`: Event-Runbooks (`kind = 'event'`), Entwürfe (`draft`) und Vorlagen (`template`) inkl. indizierter `event_uri` für O(1)-Calendar-Lookups.

## 3. Zwei-Pass-DAG-Zeit-Engine (`src/domain/timing.ts`)

1. **Pass 1 (Vorwärts-Verhandlung):** Topologische Auswertung über Track-Sequenzen, gemeinsame Phasen, `mergeTrackIds`-Treffpunkte und explizite `couplings` (`after_end` / `sync_start`) sowie Fixzeit-Anker (`fixedStartTime`). Zyklische Abhängigkeiten werden vor dem Speichern abgewiesen (`400 COUPLING_CYCLE`).
2. **Pass 2 (Anker-Füllung):** Löst alle `durationMode = 'until_next_anchor'`-Slots gegen den frühesten nachfolgenden Anker (Fixzeit, gekoppelter Treffpunkt, nächste gemeinsame Phase oder `runbook.endTime`) auf.

## 4. `pdfme`-Feldmapping (`module=runbook`)

Standardisierte 1:1-Felder in `inputs[0]` (für Profile `master`, `group`, `notice`):

`spaceName`, `runbookTitle`, `runbookSubtitle`, `eventTitle`, `eventDate`, `eventTime`, `eventLocation`, `viewProfile`, `metaSummary`, `checklistTable` (`[Block, Punkt, Status]`), `timelineTable` (`[Zeitraum, Dauer, Gruppe, Titel, Verantwortlich, Details]`), `generatedDate`.

## 5. Build-Vertrag (6 Core-Externals & CSS-Zero-Leak)

- `dist/client.js` externalisiert strikt `react`, `react/jsx-runtime`, `react-dom`, `react-dom/client`, `lucide-react` und `@sidelineos/plugin-sdk`.
- `dist/client.css` kapselt alle Regeln unter `.sl-runbook-scope` und nutzt ausschließlich `--sl-*`-Theme-Tokens.
- `dist/server.js` enthält keinerlei Runtime-Import von `@sidelineos/plugin-sdk`.

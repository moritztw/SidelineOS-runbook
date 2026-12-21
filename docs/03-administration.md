---
title: "Administration"
description: "Installation, Berechtigungen, Space-Regeln, pdfme-Vorlagen und Datensicherheit."
section: administration
order: 30
pluginId: "runbook"
category: "organisation"
audience:
  - admin
---

# Administration – SidelineOS-runbook

## 1. Installation & Freischaltung

Das Plugin wird als signiertes Release-Archiv (`runbook.tar.gz`) im SidelineOS-Core installiert und je Bereich (*Space*) oder im persönlichen Bereich aktiviert.

## 2. Rollen & Sicherheit

- **SPACE_ADMIN / STAFF:** Vollständige Struktur-, Vorlagen-, Block-Baukasten- und Freigabeverwaltung.
- **MEMBER:** Sieht ausschließlich freigegebene Blöcke (`visibleFor`); verborgene interne Blöcke werden serverseitig entfernt. Delegierte Mitglieder mit `editableBy` dürfen gezielt ihre zugewiesenen Blöcke bearbeiten und Koppelungen setzen.
- **Lesemodus:** Archivierte (`409`) und gesperrte (`423`) Bereiche sowie Gäste (`GUEST`) sind strikt schreibgeschützt.

## 3. Verzahnung mit anderen Modulen

- **Kalender:** Registriert automatisch die Entity-Slots `tab`, `badge` und `header-action` an Terminen.
- **Anwesenheit (`attendance`):** Zeigt bei Aktivierung automatisch erwartete Zusagen pro Termin und Positionsgruppe.
- **PDF (`pdfme`):** Vorlagen mit Modul-Tag `runbook` erscheinen automatisch im Export-Dialog (Option A Direkt-PDF & Option C Handoff inkl. `/me`-Fallback bei gesperrten Spaces).

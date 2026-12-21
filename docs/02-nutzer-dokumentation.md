---
title: "Nutzer-Dokumentation"
description: "Bedienung von Event-Runbooks, parallelen Tracks, Slot-Koppelungen, Block-Baukasten und Import/Export."
section: nutzer
order: 20
pluginId: "runbook"
category: "organisation"
audience:
  - user
---

# Nutzer-Dokumentation – Event-Runbooks

## 1. Runbook an einen Termin andocken

Öffne einen Termin im Kalender und wechsle auf den Reiter **Runbook**. Dort kannst du:

- eine passende **Vorlage anwenden**,
- einen bestehenden **Entwurf verknüpfen** oder
- auf einer **leeren Fläche** starten.

## 2. Zeitberechnung, Fixzeit-Anker & Koppelungen

- **Auto-Kette:** Jeder Block mit Minuten-Dauer knüpft nahtlos an den Vorgänger an.
- **Fixzeit-Anker:** Eine manuell eingetragene Uhrzeit hat Vorrang; alle nachfolgenden Blöcke rechnen ab dieser Uhrzeit weiter.
- **Bis zum nächsten Anker:** Blöcke ohne feste Minuten-Dauer füllen automatisch die Zeit bis zum nächsten Fixzeit-Block, gekoppelten Treffpunkt, zur nächsten gemeinsamen Phase oder zum Event-Ende.
- **Parallele Slots koppeln:** Über **Koppeln** verknüpfst du Untergruppen (z. B. *Offense* + *Defense*) zu einem gemeinsamen Treffpunkt – die Startzeit wird automatisch aus dem Programm verhandelt.

## 3. Drei klare Regeln je Block

In der Fußzeile jeder Karte stehen **Sichtbar für**, **Verantwortlich für** und **Schreibrecht für**. Co-Trainer mit delegiertem Schreibrecht füllen ihre Slots selbstständig aus, ohne fremde Bereiche zu verändern.

## 4. Block-Baukasten & Import / Export

Im Bereich **Block-Baukasten** erstellst du eigene Bausteine mit beliebigen Modulen (Text, Checkliste, Tabelle, Steckbrief) und visueller Form. Über das Menü **Import / Export** lassen sich Runbooks (`.runbook.json`, `.runbook.md`), einzelne Blöcke (`.runbook-block.json`), ganze Pakete (`.runbook-pack.json`) und PDF-Pläne (`pdfme`) austauschen.

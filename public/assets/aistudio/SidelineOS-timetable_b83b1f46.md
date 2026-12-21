# SidelineOS: Event-Runbook & Ablaufplanung
**Ein universelles Planungs-Plugin für Training, Spieltag und alles dazwischen**

---

## 1. Die Ausgangsidee: Weg von starren Formularen, hin zum „Event-Runbook“

In der Vereins- und Teamorganisation scheitern klassische Planungstools oft an einem grundlegenden Widerspruch: Entweder sind sie **zu starr** (ein reines Trainings-Tool taugt nicht für den Spieltag) oder **zu unübersichtlich** (ein gigantisches Formular mit Dutzenden leeren Feldern).

Mit dem neuen Planungs-Plugin für **SidelineOS** lösen wir diesen Konflikt auf, indem wir nicht „Trainings“ oder „Spieltage“ abbilden, sondern ein **Event-Runbook** – einen modularen, lebendigen Ablaufplan, der sich an jeden Termin im Kalender andocken lässt. 

Ob reguläres Mannschaftstraining, Auswärtsspiel, Trainingslager, Tryout oder Vorstandssitzung: Das System folgt immer derselben, ruhigen visuellen Logik.

---

## 2. Das UI-Konzept im Überblick

![UI](SidelineOS-timetable_ui.jpeg)

Wie im UI-Entwurf zu sehen, fügt sich das Plugin nahtlos in die redaktionelle, aufgeräumte Designsprache von SidelineOS ein. Statt überladener Kalender-Raster liest sich der Plan von oben nach unten wie ein klar strukturiertes Dokument, unterteilt in drei Bereiche:

### A. Kontext & Meta-Blöcke (Der obere Bereich)
Direkt unter dem Termin-Header liegen kompakte Informationskarten. Sie bündeln alles, was für das gesamte Event relevant ist, aber keinen festen Zeitpunkt im Ablauf hat:
* **Treffpunkt & Ort:** Platzbelegung, Kabinennummer, Treffpunkt-Zeit oder Stadionadresse.
* **Equipment & Packlisten:** Interaktive Checklisten, auf denen Betreuer oder Coaches Hütchen, Bälle, Trikots oder Tape direkt abhaken können.
* **Fokus & Scouting:** Allgemeine Schwerpunkte für das Training oder taktische Hinweise und Gegneranalysen für den Spieltag.

### B. Die Timeline mit parallelen Tracks (Der Hauptbereich)
Das Herzstück des Plugins ist die chronologische Zeitleiste. Sie bildet die Realität auf dem Trainingsplatz oder am Spieltag ab:
* **Gemeinsame Phasen (Volle Breite):** Wenn das gesamte Team zusammenarbeitet (z. B. *18:30 – 18:45 Warmup* oder *Team-Period*), erstreckt sich der Zeit-Slot über die gesamte Breite.
* **Parallele Gruppen-Tracks (Split-Periods):** Teilt sich das Team auf (z. B. *18:45 – 19:15 Indy-Perioden*), spaltet sich die Zeile horizontal in mehrere Spalten nebeneinander auf – etwa für *Offense*, *Defense* und *Linemen*. Jeder sieht sofort, was parallel passiert, ohne dass der Überblick verloren geht.
* **Integrierte Verknüpfungen (Attachments):** Statt künstlicher Sonderblöcke tragen Zeit- und Info-Blöcke ihre Inhalte direkt in sich. Über dezente Chips innerhalb eines Slots lassen sich bestehende Inhalte aus anderen SidelineOS-Plugins anhängen – etwa ein konkreter Drill aus dem **Drill-Plugin** oder ein Spielzug-Skript aus dem **Playbook**.

### C. Perspektivwechsel & Vorlagen (Die linke Sidebar)
Über die linke Navigationskarte steuern Nutzer ihre Sicht auf den Plan:
* **Schnellfilter:** Mit einem Klick auf *„Nur meine Slots“* oder eine Positionsgruppe wie *„Offense“* blendet die Ansicht alles Irrelevante aus.
* **Vorlagen-System:** Neue Termine müssen nie bei Null beginnen. Das System schlägt automatisch passende Pläne aus ähnlichen Terminen vor, erlaubt aber ebenso das Laden jeder anderen Vorlage oder den Start auf einer leeren Fläche.

---

## 3. Kollaboration & Rechte: Drei klare Regeln statt komplizierter Rollen

Ein zentrales Problem in Trainerstäben und Organisationsteams ist die Abstimmung: *Wer muss was wissen, wer leitet es, und wer darf es bearbeiten?* 

Das Runbook-Plugin löst diese Frage auf jedem einzelnen Block – egal ob Meta-Karte oder Zeit-Slot – über genau **drei transparente Werte**, die direkt in der Fußzeile jeder Karte sichtbar sind:

1. **Sichtbar für (`👁`):** Steuert die Relevanz und Vertraulichkeit. Interne Coaches-Notizen oder reine Betreuer-Packlisten bleiben für Spieler unsichtbar, während Position-Slots gezielt für die jeweilige Gruppe eingeblendet werden.
2. **Verantwortlich für (`👤`):** Rein inhaltliche Zuständigkeit. Zeigt dem Team und auf Ausdrucken klar an, wer diesen Abschnitt auf dem Platz oder am Spieltag leitet (z. B. der Athletik-Coach beim Warmup oder ein Position-Coach in seiner Gruppe).
3. **Schreibrecht für (`✎`):** Delegiert die Feinplanung. Der Head Coach gibt den groben zeitlichen Rahmen vor und weist einzelnen Co-Trainern das Schreibrecht für ihre jeweiligen Zeit-Slots zu. Diese öffnen den Termin, sehen genau ihren Bereich und füllen ihn eigenständig mit ihren Drills und Notizen, ohne den Gesamtplan versehentlich zu verändern.

---

## 4. Vom digitalen Plan auf den Platz (PDF-Export)

Sobald alle Slots gefüllt sind, wird aus dem digitalen Runbook mit einem Klick ein druckfertiges Dokument über das **PDF-Plugin (`pdfme`)**. Durch die strukturierte Trennung von Gruppen, Sichtbarkeiten und Zeitblöcken lassen sich aus ein und demselben Plan verschiedene Ansichten exportieren:
* **Der Master-Plan** für den Head Coach mit allen parallelen Tracks und Notizen.
* **Kompakte Gruppen- oder Spieler-Pläne**, die nur die relevanten Zeiten und Treffpunkte enthalten.
* **Aushänge** für Kabine oder Seitenlinie.

---

## 5. Fazit: Warum dieser Ansatz skaliert

Indem das Plugin konsequent auf **generische Bausteine (Meta-Blöcke, Zeit-Slots, Verknüpfungen)** und **drei universelle Steuerungsfelder (Sichtbar, Verantwortlich, Schreibrecht)** setzt, bleibt die Oberfläche ruhig und intuitiv – wächst aber mühelos mit jedem Anwendungsfall mit, den Vereine in SidelineOS abbilden möchten.

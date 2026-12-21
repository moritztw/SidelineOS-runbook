import type {
  CalculatedSlotTiming,
  RunbookRecord,
  ScheduleCalculationResult,
  SlotCoupling,
  TimelineSection,
  TimelineSlot,
} from './types';

const MINUTES_PER_DAY = 24 * 60;

/** Parst "HH:mm" in Minuten ab 00:00 (oder null bei ungültigem Format). */
export function parseTimeToMinutes(raw: string | null | undefined): number | null {
  if (!raw || typeof raw !== 'string') return null;
  const match = /^(\d{1,2}):(\d{2})$/.exec(raw.trim());
  if (!match) return null;
  const hours = Number.parseInt(match[1], 10);
  const mins = Number.parseInt(match[2], 10);
  if (hours < 0 || hours > 23 || mins < 0 || mins > 59) return null;
  return hours * 60 + mins;
}

/** Formatiert Minuten ab 00:00 (auch >= 1440 bei Mitternachtsübergang) als "HH:mm". */
export function formatMinutesToTime(totalMinutes: number | null): string {
  if (totalMinutes === null || !Number.isFinite(totalMinutes)) return 'Offen';
  const normalized = ((Math.round(totalMinutes) % MINUTES_PER_DAY) + MINUTES_PER_DAY) % MINUTES_PER_DAY;
  const h = Math.floor(normalized / 60);
  const m = normalized % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

interface DependencyEdge {
  fromSlotId: string;
  toSlotId: string;
  mode: 'after_end' | 'sync_start';
  isCoupling: boolean;
  label?: string;
}

function getOrderedSections(sections: readonly TimelineSection[]): TimelineSection[] {
  return [...sections].sort((a, b) => a.sortOrder - b.sortOrder);
}

function getOrderedSlots(slots: readonly TimelineSlot[]): TimelineSlot[] {
  return [...slots].sort((a, b) => a.sortOrder - b.sortOrder);
}

/**
 * Baut alle gerichteten Abhängigkeitskanten zwischen Slots auf:
 * 1. Implizite Sequenz-Kanten innerhalb derselben Spur (Track)
 * 2. Implizite Abschnitts-Übergänge (vorheriger Abschnitt -> nächster Abschnitt)
 * 3. Merge-Kanten für Treffpunkt-Slots (`mergeTrackIds`)
 * 4. Explizite Koppelungen (`runbook.couplings`)
 */
function buildDependencyGraph(
  sections: readonly TimelineSection[],
  slots: readonly TimelineSlot[],
  couplings: readonly SlotCoupling[]
): { edges: DependencyEdge[]; slotMap: Map<string, TimelineSlot>; sectionIndex: Map<string, number> } {
  const orderedSections = getOrderedSections(sections);
  const sectionIndex = new Map<string, number>();
  orderedSections.forEach((sec, idx) => sectionIndex.set(sec.id, idx));

  const slotMap = new Map<string, TimelineSlot>();
  for (const s of slots) slotMap.set(s.id, s);

  const edges: DependencyEdge[] = [];
  const edgeKeys = new Set<string>();
  const addEdge = (edge: DependencyEdge) => {
    if (edge.fromSlotId === edge.toSlotId) return;
    if (!slotMap.has(edge.fromSlotId) || !slotMap.has(edge.toSlotId)) return;
    const key = `${edge.fromSlotId}->${edge.toSlotId}:${edge.mode}:${edge.isCoupling ? 'c' : 's'}`;
    if (edgeKeys.has(key)) return;
    edgeKeys.add(key);
    edges.push(edge);
  };

  let prevSectionTailSlots: TimelineSlot[] = [];

  for (const section of orderedSections) {
    const secSlots = getOrderedSlots(slots.filter((s) => s.sectionId === section.id));
    if (secSlots.length === 0) continue;

    if (section.layout === 'full') {
      let prev: TimelineSlot | null = null;
      for (const slot of secSlots) {
        if (!prev) {
          for (const tail of prevSectionTailSlots) {
            addEdge({
              fromSlotId: tail.id,
              toSlotId: slot.id,
              mode: 'after_end',
              isCoupling: false,
            });
          }
        } else {
          addEdge({
            fromSlotId: prev.id,
            toSlotId: slot.id,
            mode: 'after_end',
            isCoupling: false,
          });
        }
        prev = slot;
      }
      prevSectionTailSlots = prev ? [prev] : prevSectionTailSlots;
    } else {
      // Paralleler Abschnitt: Jeder Track führt seine eigene Sequenz;
      // Merge-Slots (`mergeTrackIds`) koppeln die betroffenen Tracks dynamisch an einem Treffpunkt.
      const lastSlotByTrack = new Map<string, TimelineSlot>();

      for (const slot of secSlots) {
        const coveredTracks =
          slot.mergeTrackIds.length > 0
            ? slot.mergeTrackIds
            : [slot.trackId];

        const isMergeMeetup = slot.mergeTrackIds.length > 1;

        for (const tid of coveredTracks) {
          const prevInTrack = lastSlotByTrack.get(tid);
          if (prevInTrack) {
            addEdge({
              fromSlotId: prevInTrack.id,
              toSlotId: slot.id,
              mode: 'after_end',
              isCoupling: isMergeMeetup,
              label: isMergeMeetup ? 'Treffpunkt' : undefined,
            });
          } else {
            for (const tail of prevSectionTailSlots) {
              addEdge({
                fromSlotId: tail.id,
                toSlotId: slot.id,
                mode: 'after_end',
                isCoupling: false,
              });
            }
          }
          lastSlotByTrack.set(tid, slot);
        }
      }

      const uniqueTails = new Map<string, TimelineSlot>();
      for (const tail of lastSlotByTrack.values()) {
        uniqueTails.set(tail.id, tail);
      }
      prevSectionTailSlots = Array.from(uniqueTails.values());
    }
  }

  for (const c of couplings) {
    addEdge({
      fromSlotId: c.dependsOnSlotId,
      toSlotId: c.targetSlotId,
      mode: c.mode,
      isCoupling: true,
      label: c.label,
    });
  }

  return { edges, slotMap, sectionIndex };
}

/**
 * Prüft mittels Kahn-Algorithmus, ob der Abhängigkeitsgraph (inkl. optionaler neuer Koppelung)
 * einen Zyklus enthält. Verhindert Ring-Koppelungen bereits vor dem Speichern.
 */
export function detectCouplingCycle(
  sections: readonly TimelineSection[],
  slots: readonly TimelineSlot[],
  couplings: readonly SlotCoupling[],
  candidateCoupling?: Omit<SlotCoupling, 'id' | 'runbookId' | 'createdBy'>
): { hasCycle: boolean; cycleSlotIds: string[] } {
  const allCouplings: SlotCoupling[] = candidateCoupling
    ? [
        ...couplings,
        {
          id: '__candidate__',
          runbookId: '',
          createdBy: '',
          ...candidateCoupling,
        },
      ]
    : [...couplings];

  if (candidateCoupling && candidateCoupling.targetSlotId === candidateCoupling.dependsOnSlotId) {
    return { hasCycle: true, cycleSlotIds: [candidateCoupling.targetSlotId] };
  }

  const { edges, slotMap } = buildDependencyGraph(sections, slots, allCouplings);
  const inDegree = new Map<string, number>();
  const outgoing = new Map<string, string[]>();

  for (const id of slotMap.keys()) {
    inDegree.set(id, 0);
    outgoing.set(id, []);
  }

  for (const edge of edges) {
    outgoing.get(edge.fromSlotId)?.push(edge.toSlotId);
    inDegree.set(edge.toSlotId, (inDegree.get(edge.toSlotId) ?? 0) + 1);
  }

  const queue: string[] = [];
  for (const [id, deg] of inDegree.entries()) {
    if (deg === 0) queue.push(id);
  }

  let visited = 0;
  while (queue.length > 0) {
    const current = queue.shift()!;
    visited += 1;
    for (const next of outgoing.get(current) ?? []) {
      const nextDeg = (inDegree.get(next) ?? 1) - 1;
      inDegree.set(next, nextDeg);
      if (nextDeg === 0) queue.push(next);
    }
  }

  if (visited === slotMap.size) {
    return { hasCycle: false, cycleSlotIds: [] };
  }

  const cycleSlotIds = Array.from(inDegree.entries())
    .filter(([, deg]) => deg > 0)
    .map(([id]) => id);

  return { hasCycle: true, cycleSlotIds };
}

/**
 * Zwei-Pass-DAG-Zeitketten-Engine für Event-Runbooks:
 * - Pass 1 (Vorwärts-Verhandlung): Berechnet Start-/Endzeiten für feste Dauern,
 *   Fixzeit-Anker (`fixedStartTime`) und gekoppelte Treffpunkte (`max(Vorgänger)`).
 * - Pass 2 (Anker-Füllung): Löst alle `until_next_anchor`-Slots auf, indem ihre Endzeit
 *   auf den frühesten nachfolgenden Anker (Fixzeit, Treffpunkt, nächste gemeinsame Phase
 *   oder Runbook-Endzeit) gesetzt wird.
 */
export function computeRunbookSchedule(
  runbook: Pick<RunbookRecord, 'startTime' | 'endTime' | 'sections' | 'slots' | 'couplings'>
): ScheduleCalculationResult {
  const runbookStartMinutes = parseTimeToMinutes(runbook.startTime) ?? 18 * 60;
  const rawEndMinutes = parseTimeToMinutes(runbook.endTime);
  const runbookEndMinutes =
    rawEndMinutes !== null
      ? rawEndMinutes < runbookStartMinutes
        ? rawEndMinutes + MINUTES_PER_DAY
        : rawEndMinutes
      : null;

  const { edges, slotMap, sectionIndex } = buildDependencyGraph(
    runbook.sections,
    runbook.slots,
    runbook.couplings
  );

  // Topologische Sortierung (mit deterministischer Ordnung nach Abschnitt & sortOrder)
  const inDegree = new Map<string, number>();
  const incoming = new Map<string, DependencyEdge[]>();
  const outgoing = new Map<string, DependencyEdge[]>();

  for (const id of slotMap.keys()) {
    inDegree.set(id, 0);
    incoming.set(id, []);
    outgoing.set(id, []);
  }

  for (const edge of edges) {
    incoming.get(edge.toSlotId)?.push(edge);
    outgoing.get(edge.fromSlotId)?.push(edge);
    inDegree.set(edge.toSlotId, (inDegree.get(edge.toSlotId) ?? 0) + 1);
  }

  const sortSlotIds = (a: string, b: string) => {
    const sa = slotMap.get(a)!;
    const sb = slotMap.get(b)!;
    const secDiff = (sectionIndex.get(sa.sectionId) ?? 0) - (sectionIndex.get(sb.sectionId) ?? 0);
    if (secDiff !== 0) return secDiff;
    return sa.sortOrder - sb.sortOrder;
  };

  const ready = Array.from(inDegree.entries())
    .filter(([, deg]) => deg === 0)
    .map(([id]) => id)
    .sort(sortSlotIds);

  const topoOrder: string[] = [];
  while (ready.length > 0) {
    const curr = ready.shift()!;
    topoOrder.push(curr);
    for (const edge of outgoing.get(curr) ?? []) {
      const nextDeg = (inDegree.get(edge.toSlotId) ?? 1) - 1;
      inDegree.set(edge.toSlotId, nextDeg);
      if (nextDeg === 0) {
        ready.push(edge.toSlotId);
        ready.sort(sortSlotIds);
      }
    }
  }

  const cycleSlotIds = Array.from(inDegree.entries())
    .filter(([, deg]) => deg > 0)
    .map(([id]) => id);
  const hasCycle = cycleSlotIds.length > 0;

  // Bei Zyklus (defensiver Fallback): verbleibende Slots in definierter Reihenfolge anhängen
  if (hasCycle) {
    for (const id of [...cycleSlotIds].sort(sortSlotIds)) {
      topoOrder.push(id);
    }
  }

  // Pass 1: Vorwärts-Verhandlung
  const startMinById = new Map<string, number>();
  const pass1EndMinById = new Map<string, number>();
  const overlapById = new Map<string, number>();
  const negotiatedFromById = new Map<string, string[]>();
  const negotiatedReasonById = new Map<string, string | null>();

  for (const slotId of topoOrder) {
    const slot = slotMap.get(slotId)!;
    const inEdges = incoming.get(slotId) ?? [];

    let naturalStart = runbookStartMinutes;
    const couplingSources: string[] = [];
    let winningCouplingSource: string | null = null;

    for (const edge of inEdges) {
      const depStart = startMinById.get(edge.fromSlotId);
      const depEnd = pass1EndMinById.get(edge.fromSlotId);
      if (depStart === undefined || depEnd === undefined) continue;

      const constraintMin = edge.mode === 'sync_start' ? depStart : depEnd;
      if (edge.isCoupling) {
        couplingSources.push(edge.fromSlotId);
      }
      if (constraintMin >= naturalStart) {
        naturalStart = constraintMin;
        if (edge.isCoupling) {
          winningCouplingSource = edge.fromSlotId;
        }
      }
    }

    const parsedFixed = parseTimeToMinutes(slot.fixedStartTime);
    let fixedAnchorMin: number | null = null;
    if (parsedFixed !== null) {
      // Mitternachtsübergang berücksichtigen, falls Fixzeit deutlich vor Startzeit liegt (z. B. 00:30 nach 22:00)
      fixedAnchorMin =
        parsedFixed < runbookStartMinutes - 180 ? parsedFixed + MINUTES_PER_DAY : parsedFixed;
    }

    let finalStart = naturalStart;
    let overlapMinutes = 0;

    if (fixedAnchorMin !== null) {
      finalStart = fixedAnchorMin;
      if (naturalStart > fixedAnchorMin) {
        overlapMinutes = naturalStart - fixedAnchorMin;
      }
    }

    startMinById.set(slotId, finalStart);
    overlapById.set(slotId, overlapMinutes);

    const uniqueCouplingSources = Array.from(new Set(couplingSources));
    negotiatedFromById.set(slotId, uniqueCouplingSources);

    if (uniqueCouplingSources.length > 0 && fixedAnchorMin === null) {
      const names = uniqueCouplingSources
        .map((id) => slotMap.get(id)?.title)
        .filter(Boolean)
        .slice(0, 3);
      const prefix = slot.mergeTrackIds.length > 1 ? 'Verhandelter Treffpunkt' : 'Gekoppelt nach';
      negotiatedReasonById.set(
        slotId,
        winningCouplingSource || names.length > 0
          ? `${prefix}: ${names.join(' + ')}`
          : prefix
      );
    } else {
      negotiatedReasonById.set(slotId, null);
    }

    if (slot.durationMode === 'fixed_duration') {
      const dur = Math.max(1, Math.round(slot.durationMinutes ?? 15));
      pass1EndMinById.set(slotId, finalStart + dur);
    } else {
      // Pass 1: flexibler Slot belegt vorläufig 0 Minuten, damit er nachfolgende Anker nicht künstlich wegschiebt
      pass1EndMinById.set(slotId, finalStart);
    }
  }

  // Pass 2: Anker-Füllung für alle `until_next_anchor`-Slots
  const bySlotId: Record<string, CalculatedSlotTiming> = {};
  let hasOverlap = false;
  let maxEndMinutes = runbookStartMinutes;

  for (const slotId of topoOrder) {
    const slot = slotMap.get(slotId)!;
    const startMinutes = startMinById.get(slotId) ?? runbookStartMinutes;
    const isFixedAnchor = parseTimeToMinutes(slot.fixedStartTime) !== null;
    const negotiatedFromSlotIds = negotiatedFromById.get(slotId) ?? [];
    const isNegotiated = negotiatedFromSlotIds.length > 0 && !isFixedAnchor;
    let overlapMinutes = overlapById.get(slotId) ?? 0;

    let endMinutes: number | null = null;
    let effectiveDurationMinutes: number | null = null;
    let anchorTargetLabel: string | null = null;
    let openEnd = false;

    if (slot.durationMode === 'fixed_duration') {
      const dur = Math.max(1, Math.round(slot.durationMinutes ?? 15));
      endMinutes = startMinutes + dur;
      effectiveDurationMinutes = dur;
    } else {
      // Finde frühesten erreichbaren Folge-Anker im Graphen (BFS über ausgehende Kanten)
      let bestAnchorMin: number | null = null;
      let bestAnchorLabel: string | null = null;

      const visited = new Set<string>([slotId]);
      const queue: Array<{ id: string; depth: number }> = [];

      for (const edge of outgoing.get(slotId) ?? []) {
        queue.push({ id: edge.toSlotId, depth: 1 });
      }

      while (queue.length > 0) {
        const { id: candidateId, depth } = queue.shift()!;
        if (visited.has(candidateId)) continue;
        visited.add(candidateId);

        const candidate = slotMap.get(candidateId)!;
        const candidateStart = startMinById.get(candidateId);
        const candidateHasFixed = parseTimeToMinutes(candidate.fixedStartTime) !== null;
        const candidateIsCoupled = (negotiatedFromById.get(candidateId)?.length ?? 0) > 0;
        const candidateSection = runbook.sections.find((s) => s.id === candidate.sectionId);
        const candidateIsSharedPhase = candidateSection?.layout === 'full';

        // Ein direkter Nachfolger (depth === 1) mit konkretem Startzeitpunkt (Fixzeit, gekoppelt,
        // gemeinsame Phase oder höherer Startzeitpunkt durch andere Tracks) dient als Anker!
        const actsAsAnchor =
          candidateStart !== undefined &&
          (candidateHasFixed ||
            candidateIsCoupled ||
            candidateIsSharedPhase ||
            (depth === 1 && candidateStart > startMinutes));

        if (actsAsAnchor && candidateStart !== undefined) {
          if (bestAnchorMin === null || candidateStart < bestAnchorMin) {
            bestAnchorMin = candidateStart;
            const kindHint = candidateHasFixed
              ? 'Fixzeit'
              : candidateIsCoupled
                ? 'Treffpunkt'
                : 'Nächste Phase';
            bestAnchorLabel = `bis ${formatMinutesToTime(candidateStart)} · ${candidate.title} (${kindHint})`;
          }
          // Nicht weiter hinter einen direkten Anker traversieren
          continue;
        }

        for (const nextEdge of outgoing.get(candidateId) ?? []) {
          if (!visited.has(nextEdge.toSlotId)) {
            queue.push({ id: nextEdge.toSlotId, depth: depth + 1 });
          }
        }
      }

      // Falls kein Slot-Anker gefunden wurde, greift optional die Runbook-Endzeit
      if (bestAnchorMin === null && runbookEndMinutes !== null) {
        bestAnchorMin = runbookEndMinutes;
        bestAnchorLabel = `bis ${formatMinutesToTime(runbookEndMinutes)} · Event-Ende`;
      }

      if (bestAnchorMin !== null) {
        if (bestAnchorMin >= startMinutes) {
          endMinutes = bestAnchorMin;
          effectiveDurationMinutes = bestAnchorMin - startMinutes;
          anchorTargetLabel = bestAnchorLabel;
        } else {
          endMinutes = startMinutes;
          effectiveDurationMinutes = 0;
          overlapMinutes = Math.max(overlapMinutes, startMinutes - bestAnchorMin);
          anchorTargetLabel = bestAnchorLabel;
        }
      } else {
        openEnd = true;
        endMinutes = null;
        effectiveDurationMinutes = null;
        anchorTargetLabel = 'Offenes Ende';
      }
    }

    if (overlapMinutes > 0) hasOverlap = true;
    if (endMinutes !== null && endMinutes > maxEndMinutes) {
      maxEndMinutes = endMinutes;
    } else if (startMinutes > maxEndMinutes) {
      maxEndMinutes = startMinutes;
    }

    bySlotId[slotId] = {
      slotId,
      startMinutes,
      endMinutes,
      startLabel: formatMinutesToTime(startMinutes),
      endLabel: endMinutes !== null ? formatMinutesToTime(endMinutes) : 'Offen',
      effectiveDurationMinutes,
      isFixedAnchor,
      isNegotiated,
      negotiatedFromSlotIds,
      negotiatedReason: negotiatedReasonById.get(slotId) ?? null,
      isUntilNextAnchor: slot.durationMode === 'until_next_anchor',
      anchorTargetLabel,
      openEnd,
      overlapMinutes,
      overlapWarning:
        overlapMinutes > 0
          ? `Zeitkonflikt: +${overlapMinutes} Min Überhang vor Anker`
          : null,
    };
  }

  return {
    runbookStartMinutes,
    runbookEndMinutes,
    totalDurationMinutes: Math.max(0, maxEndMinutes - runbookStartMinutes),
    bySlotId,
    hasOverlap,
    hasCycle,
    cycleSlotIds,
  };
}

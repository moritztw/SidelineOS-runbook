import { useState } from 'react';
import {
  AlertTriangle,
  Anchor,
  ArrowDown,
  ArrowUp,
  Columns3,
  Link2,
  Plus,
  Rows3,
  Trash2,
  Unlink,
  Users,
  X,
} from 'lucide-react';
import type { PluginLaufzeitKontext } from '@sidelineos/plugin-sdk';
import {
  clonePayloadWithFreshIds,
  createDefaultRules,
  createId,
  resolveBlockDefinition,
} from '../../domain/blocks';
import { canCoupleSlots, canEditBlock, isRunbookManager } from '../../domain/rules';
import { detectCouplingCycle } from '../../domain/timing';
import type {
  ActorContext,
  AttendanceSummaryData,
  BlockAttachment,
  BlockDefinition,
  BlockPayload,
  BlockRuleSet,
  CouplingMode,
  RunbookRecord,
  ScheduleCalculationResult,
  TimelineSection,
  TimelineSlot,
} from '../../domain/types';
import { BlockContentCard, type AvailableMemberOption } from './BlockRenderer';

interface TimelineViewProps {
  ctx: PluginLaufzeitKontext;
  runbook: RunbookRecord;
  schedule: ScheduleCalculationResult;
  actor: ActorContext;
  allBlockDefs: BlockDefinition[];
  visibleSlotIds: Set<string>;
  attendance: AttendanceSummaryData;
  availableTags: string[];
  availableMembers: AvailableMemberOption[];
  memberNamesByUuid: Record<string, string>;
  onUpdateStructure: (patch: Partial<RunbookRecord>) => Promise<void>;
  onPatchSlot: (slotId: string, patch: Record<string, unknown>) => Promise<void>;
  onAddCoupling: (payload: {
    targetSlotId: string;
    dependsOnSlotId: string;
    mode: CouplingMode;
    label?: string;
  }) => Promise<void>;
  onRemoveCoupling: (couplingId: string) => Promise<void>;
  onSaveSlotAsBlockTemplate: (slot: TimelineSlot) => void;
}

export function TimelineView({
  ctx,
  runbook,
  schedule,
  actor,
  allBlockDefs,
  visibleSlotIds,
  attendance,
  availableTags,
  availableMembers,
  memberNamesByUuid,
  onUpdateStructure,
  onPatchSlot,
  onAddCoupling,
  onRemoveCoupling,
  onSaveSlotAsBlockTemplate,
}: TimelineViewProps) {
  const manager = isRunbookManager(runbook, actor);
  const [couplingSlotId, setCouplingSlotId] = useState<string | null>(null);
  const [couplingDepId, setCouplingDepId] = useState<string>('');
  const [couplingMode, setCouplingMode] = useState<CouplingMode>('after_end');
  const [couplingError, setCouplingError] = useState<string | null>(null);
  const [addingSlotKey, setAddingSlotKey] = useState<string | null>(null);
  const [newTrackInputBySec, setNewTrackInputBySec] = useState<Record<string, string>>({});

  const timelineBlockDefs = allBlockDefs.filter(
    (d) => d.placement === 'timeline' || d.placement === 'both'
  );

  const orderedSections = [...runbook.sections].sort((a, b) => a.sortOrder - b.sortOrder);
  const allTrackLabels = Array.from(
    new Set(runbook.sections.flatMap((s) => s.tracks.map((t) => t.label)))
  );

  const handleAddSection = async (layout: 'full' | 'parallel') => {
    const secId = createId('sec');
    const tracks =
      layout === 'parallel'
        ? [
            { id: createId('trk'), label: 'Offense', tag: 'Offense' },
            { id: createId('trk'), label: 'Defense', tag: 'Defense' },
            { id: createId('trk'), label: 'Linemen', tag: 'Linemen' },
          ]
        : [];
    const newSec: TimelineSection = {
      id: secId,
      runbookId: runbook.id,
      title: layout === 'parallel' ? 'Parallele Gruppen-Phase' : 'Gemeinsame Phase',
      layout,
      sortOrder: runbook.sections.length,
      tracks,
    };

    const starterSlots: TimelineSlot[] =
      layout === 'full'
        ? [
            {
              id: createId('slot'),
              runbookId: runbook.id,
              sectionId: secId,
              trackId: 'shared',
              mergeTrackIds: [],
              blockTypeSlug: 'standard_slot',
              title: 'Gemeinsame Einheit',
              sortOrder: runbook.slots.length,
              durationMode: 'fixed_duration',
              durationMinutes: 15,
              fixedStartTime: null,
              payload: { richtext: '' },
              rules: createDefaultRules(),
              attachments: [],
            },
          ]
        : tracks.map((tr, i) => ({
            id: createId('slot'),
            runbookId: runbook.id,
            sectionId: secId,
            trackId: tr.id,
            mergeTrackIds: [],
            blockTypeSlug: 'standard_slot',
            title: `${tr.label} Indy`,
            sortOrder: runbook.slots.length + i,
            durationMode: 'fixed_duration',
            durationMinutes: 15,
            fixedStartTime: null,
            payload: { richtext: '' },
            rules: createDefaultRules({
              visibleFor: {
                allMembers: false,
                roles: ['SPACE_ADMIN', 'STAFF'],
                tags: tr.tag ? [tr.tag] : [],
                userUuids: [],
                trackLabels: [tr.label],
                freeText: [],
              },
            }),
            attachments: [],
          }));

    await onUpdateStructure({
      sections: [...runbook.sections, newSec],
      slots: [...runbook.slots, ...starterSlots],
    });
  };

  const handleMoveSection = async (secId: string, dir: -1 | 1) => {
    const idx = orderedSections.findIndex((s) => s.id === secId);
    const swapIdx = idx + dir;
    if (idx < 0 || swapIdx < 0 || swapIdx >= orderedSections.length) return;
    const reordered = [...orderedSections];
    [reordered[idx], reordered[swapIdx]] = [reordered[swapIdx], reordered[idx]];
    const normalized = reordered.map((s, i) => ({ ...s, sortOrder: i }));
    await onUpdateStructure({ sections: normalized });
  };

  const handleDeleteSection = async (secId: string) => {
    const remainingSlotIds = new Set(
      runbook.slots.filter((s) => s.sectionId !== secId).map((s) => s.id)
    );
    await onUpdateStructure({
      sections: runbook.sections.filter((s) => s.id !== secId),
      slots: runbook.slots.filter((s) => s.sectionId !== secId),
      couplings: runbook.couplings.filter(
        (c) => remainingSlotIds.has(c.targetSlotId) && remainingSlotIds.has(c.dependsOnSlotId)
      ),
    });
  };

  const handleAddTrackToSection = async (sec: TimelineSection) => {
    const rawLabel = (newTrackInputBySec[sec.id] ?? '').trim();
    if (!rawLabel || sec.tracks.length >= 4) return;
    const matchedTag = availableTags.find((t) => t.toLowerCase() === rawLabel.toLowerCase()) ?? null;
    const nextTracks = [
      ...sec.tracks,
      { id: createId('trk'), label: rawLabel, tag: matchedTag },
    ];
    await onUpdateStructure({
      sections: runbook.sections.map((s) => (s.id === sec.id ? { ...s, tracks: nextTracks } : s)),
    });
    setNewTrackInputBySec((prev) => ({ ...prev, [sec.id]: '' }));
  };

  const handleAddSlotFromDef = async (
    sectionId: string,
    trackId: string,
    def: BlockDefinition,
    mergeTrackIds: string[] = []
  ) => {
    const sec = runbook.sections.find((s) => s.id === sectionId);
    const tr = sec?.tracks.find((t) => t.id === trackId);
    const newSlot: TimelineSlot = {
      id: createId('slot'),
      runbookId: runbook.id,
      sectionId,
      trackId,
      mergeTrackIds,
      blockTypeSlug: def.slug,
      title: mergeTrackIds.length > 1 ? 'Gemeinsamer Treffpunkt' : def.name,
      sortOrder: runbook.slots.length,
      durationMode: def.defaultDurationMode,
      durationMinutes: def.defaultDurationMode === 'fixed_duration' ? (def.defaultDurationMinutes ?? 15) : null,
      fixedStartTime: null,
      payload: clonePayloadWithFreshIds(def.defaultPayload),
      rules: tr?.tag
        ? {
            ...def.defaultRules,
            visibleFor: {
              ...def.defaultRules.visibleFor,
              allMembers: false,
              roles: ['SPACE_ADMIN', 'STAFF'],
              tags: [tr.tag],
              trackLabels: [tr.label],
            },
          }
        : structuredClone(def.defaultRules),
      attachments: [],
    };
    await onUpdateStructure({ slots: [...runbook.slots, newSlot] });
    setAddingSlotKey(null);
  };

  const handleCreateMeetupSlot = async (sec: TimelineSection) => {
    if (sec.tracks.length < 2) return;
    const firstTwo = sec.tracks.slice(0, 2);
    // Finde jeweils letzten Slot der ersten zwei Tracks als automatische Koppelungs-Vorgänger
    const depSlotIds = firstTwo
      .map((tr) =>
        runbook.slots
          .filter((s) => s.sectionId === sec.id && (s.trackId === tr.id || s.mergeTrackIds.includes(tr.id)))
          .sort((a, b) => a.sortOrder - b.sortOrder)
          .pop()?.id
      )
      .filter((id): id is string => Boolean(id));

    const newSlotId = createId('slot');
    const newSlot: TimelineSlot = {
      id: newSlotId,
      runbookId: runbook.id,
      sectionId: sec.id,
      trackId: firstTwo[0].id,
      mergeTrackIds: firstTwo.map((t) => t.id),
      blockTypeSlug: 'standard_slot',
      title: `${firstTwo.map((t) => t.label).join(' + ')} · Treffpunkt`,
      sortOrder: runbook.slots.length,
      durationMode: 'fixed_duration',
      durationMinutes: 15,
      fixedStartTime: null,
      payload: {
        richtext: 'Gemeinsame Einheit der gekoppelten Untergruppen (Startzeit automatisch verhandelt).',
      },
      rules: createDefaultRules({
        visibleFor: {
          allMembers: false,
          roles: ['SPACE_ADMIN', 'STAFF'],
          tags: firstTwo.map((t) => t.tag).filter((t): t is string => Boolean(t)),
          userUuids: [],
          trackLabels: firstTwo.map((t) => t.label),
          freeText: [],
        },
      }),
      attachments: [],
    };

    const newCouplings = depSlotIds.map((depId) => ({
      id: createId('cpl'),
      runbookId: runbook.id,
      targetSlotId: newSlotId,
      dependsOnSlotId: depId,
      mode: 'after_end' as const,
      label: 'Treffpunkt',
      createdBy: actor.userUuid,
    }));

    await onUpdateStructure({
      slots: [...runbook.slots, newSlot],
      couplings: [...runbook.couplings, ...newCouplings],
    });
  };

  const handleDeleteSlot = async (slotId: string) => {
    await onUpdateStructure({
      slots: runbook.slots.filter((s) => s.id !== slotId),
      couplings: runbook.couplings.filter(
        (c) => c.targetSlotId !== slotId && c.dependsOnSlotId !== slotId
      ),
    });
  };

  const submitCoupling = async (targetSlot: TimelineSlot) => {
    setCouplingError(null);
    if (!couplingDepId) {
      setCouplingError('Bitte zuerst einen Bezugs-Slot wählen.');
      return;
    }
    const cycle = detectCouplingCycle(runbook.sections, runbook.slots, runbook.couplings, {
      targetSlotId: targetSlot.id,
      dependsOnSlotId: couplingDepId,
      mode: couplingMode,
    });
    if (cycle.hasCycle) {
      setCouplingError('Diese Koppelung würde einen zeitlichen Zirkelbezug erzeugen.');
      return;
    }
    try {
      await onAddCoupling({
        targetSlotId: targetSlot.id,
        dependsOnSlotId: couplingDepId,
        mode: couplingMode,
      });
      setCouplingSlotId(null);
      setCouplingDepId('');
    } catch (err) {
      setCouplingError(err instanceof Error ? err.message : 'Koppelung fehlgeschlagen.');
    }
  };

  const renderSlotCard = (slot: TimelineSlot, section: TimelineSection) => {
    const timing = schedule.bySlotId[slot.id];
    const def = resolveBlockDefinition(slot.blockTypeSlug, allBlockDefs);
    const editableContent = canEditBlock(slot.rules, runbook, actor);
    const incomingCouplings = runbook.couplings.filter((c) => c.targetSlotId === slot.id);
    const candidateDeps = runbook.slots.filter(
      (other) => other.id !== slot.id && canCoupleSlots(other, slot, runbook, actor)
    );
    const canCoupleThis = !actor.isReadOnly && candidateDeps.length > 0;

    const mergedTrackNames =
      slot.mergeTrackIds.length > 1
        ? section.tracks
            .filter((t) => slot.mergeTrackIds.includes(t.id))
            .map((t) => t.label)
            .join(' + ')
        : null;

    return (
      <div key={slot.id} className="space-y-2">
        {/* Präzise Zeit- & Steuerungszeile über dem Block */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <span className="sl-rb-mono font-semibold text-sl-heading">
              {timing ? `${timing.startLabel} – ${timing.endLabel}` : runbook.startTime}
            </span>
            <span className="text-sl-muted" aria-hidden="true">
              ·
            </span>
            <span className="sl-rb-mono text-sl-muted">
              {timing?.isUntilNextAnchor
                ? timing.effectiveDurationMinutes !== null
                  ? `~${timing.effectiveDurationMinutes} Min (bis Anker)`
                  : 'Bis Anker · Offen'
                : `${timing?.effectiveDurationMinutes ?? slot.durationMinutes ?? 15} Min`}
            </span>

            {timing?.isFixedAnchor && (
              <>
                <span className="text-sl-muted" aria-hidden="true">
                  ·
                </span>
                <span className="inline-flex items-center gap-1 font-medium text-sl-accent">
                  <Anchor className="w-3 h-3" />
                  Fixzeit
                </span>
              </>
            )}

            {mergedTrackNames && (
              <>
                <span className="text-sl-muted" aria-hidden="true">
                  ·
                </span>
                <span className="inline-flex items-center gap-1 font-medium text-sl-heading">
                  <Users className="w-3 h-3" />
                  Treffpunkt: {mergedTrackNames}
                </span>
              </>
            )}

            {timing?.negotiatedReason && (
              <>
                <span className="text-sl-muted" aria-hidden="true">
                  ·
                </span>
                <span className="inline-flex items-center gap-1 text-sl-accent">
                  <Link2 className="w-3 h-3" />
                  {timing.negotiatedReason}
                </span>
              </>
            )}

            {timing?.isUntilNextAnchor && timing.anchorTargetLabel && (
              <>
                <span className="text-sl-muted" aria-hidden="true">
                  ·
                </span>
                <span className="text-sl-muted">{timing.anchorTargetLabel}</span>
              </>
            )}
          </div>

          {/* Inline-Zeit- & Koppelungs-Steuerung für Schreibberechtigte */}
          {editableContent && (
            <div className="flex flex-wrap items-center gap-1.5 sl-rb-no-print">
              <select
                value={slot.durationMode}
                onChange={(e) => {
                  const nextMode = e.target.value as 'fixed_duration' | 'until_next_anchor';
                  void onPatchSlot(slot.id, {
                    durationMode: nextMode,
                    durationMinutes: nextMode === 'fixed_duration' ? (slot.durationMinutes ?? 15) : null,
                  });
                }}
                className="px-2 py-1 text-xs rounded border border-sl-border bg-sl-canvas text-sl-text"
                aria-label="Dauermodus"
              >
                <option value="fixed_duration">Minuten</option>
                <option value="until_next_anchor">Bis nächster Anker</option>
              </select>

              {slot.durationMode === 'fixed_duration' && (
                <input
                  type="number"
                  min={1}
                  max={480}
                  value={slot.durationMinutes ?? 15}
                  onChange={(e) => {
                    const val = Math.max(1, Math.min(480, Number.parseInt(e.target.value, 10) || 1));
                    void onPatchSlot(slot.id, { durationMode: 'fixed_duration', durationMinutes: val });
                  }}
                  className="w-16 px-2 py-1 text-xs sl-rb-mono rounded border border-sl-border bg-sl-canvas text-sl-text"
                  aria-label="Dauer in Minuten"
                />
              )}

              <input
                type="time"
                value={slot.fixedStartTime ?? ''}
                onChange={(e) =>
                  void onPatchSlot(slot.id, {
                    fixedStartTime: e.target.value ? e.target.value : null,
                  })
                }
                title="Optionale feste Startzeit (Anker)"
                className="px-2 py-1 text-xs sl-rb-mono rounded border border-sl-border bg-sl-canvas text-sl-text"
                aria-label="Feste Startzeit"
              />
              {slot.fixedStartTime && (
                <button
                  type="button"
                  onClick={() => void onPatchSlot(slot.id, { fixedStartTime: null })}
                  className="p-1 text-sl-muted hover:text-sl-heading rounded"
                  title="Fixzeit-Anker entfernen (zurück zur Auto-Kette)"
                  aria-label="Fixzeit-Anker entfernen"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}

              {canCoupleThis && (
                <button
                  type="button"
                  onClick={() => {
                    setCouplingError(null);
                    setCouplingSlotId((curr) => (curr === slot.id ? null : slot.id));
                  }}
                  className={`inline-flex items-center gap-1 px-2 py-1 text-xs rounded border whitespace-nowrap shrink-0 sl-rb-transition ${
                    couplingSlotId === slot.id || incomingCouplings.length > 0
                      ? 'border-sl-accent text-sl-accent bg-sl-surface'
                      : 'border-sl-border text-sl-muted hover:text-sl-heading bg-sl-surface-2'
                  }`}
                  title="Parallele Slots koppeln / Treffpunkt verhandeln"
                >
                  <Link2 className="w-3 h-3" />
                  Koppeln{incomingCouplings.length > 0 ? ` (${incomingCouplings.length})` : ''}
                </button>
              )}
            </div>
          )}
        </div>

        {/* Zeitkonflikt-Warnung (nur bei echtem Überhang vor Fixzeit-Anker) */}
        {timing?.overlapWarning && (
          <div className="flex items-center gap-2 px-3 py-1.5 rounded-md border border-amber-500/40 bg-amber-500/10 text-xs text-amber-700 dark:text-amber-300">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            <span>{timing.overlapWarning}</span>
          </div>
        )}

        {/* Koppelungs-Popover */}
        {couplingSlotId === slot.id && (
          <div className="p-3.5 rounded-lg border border-sl-border bg-sl-surface-2 space-y-3 text-xs sl-rb-no-print">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-sl-heading">
                Zeitslot koppeln (Startzeit aus Programm verhandeln)
              </span>
              <button
                type="button"
                onClick={() => setCouplingSlotId(null)}
                className="text-sl-muted hover:text-sl-heading"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {incomingCouplings.length > 0 && (
              <div className="space-y-1.5">
                <div className="text-sl-muted">Aktive Koppelungen:</div>
                {incomingCouplings.map((c) => {
                  const dep = runbook.slots.find((s) => s.id === c.dependsOnSlotId);
                  const depTiming = schedule.bySlotId[c.dependsOnSlotId];
                  return (
                    <div
                      key={c.id}
                      className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded border border-sl-border bg-sl-surface"
                    >
                      <span>
                        {c.mode === 'sync_start' ? 'Synchron starten mit' : 'Startet nach Ende von'}{' '}
                        <strong className="text-sl-heading">{dep?.title ?? c.dependsOnSlotId}</strong>
                        {depTiming && (
                          <span className="sl-rb-mono text-sl-muted ml-1.5">
                            ({c.mode === 'sync_start' ? depTiming.startLabel : depTiming.endLabel})
                          </span>
                        )}
                      </span>
                      <button
                        type="button"
                        onClick={() => void onRemoveCoupling(c.id)}
                        className="inline-flex items-center gap-1 text-red-600 hover:underline whitespace-nowrap shrink-0"
                      >
                        <Unlink className="w-3 h-3" />
                        Lösen
                      </button>
                    </div>
                  );
                })}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <select
                value={couplingMode}
                onChange={(e) => setCouplingMode(e.target.value as CouplingMode)}
                className="px-2.5 py-1.5 rounded border border-sl-border bg-sl-canvas text-sl-text"
              >
                <option value="after_end">Wartet auf Ende von …</option>
                <option value="sync_start">Startet synchron mit …</option>
              </select>
              <select
                value={couplingDepId}
                onChange={(e) => setCouplingDepId(e.target.value)}
                className="px-2.5 py-1.5 rounded border border-sl-border bg-sl-canvas text-sl-text sm:col-span-2"
              >
                <option value="">Bezugs-Slot auswählen …</option>
                {candidateDeps.map((cand) => {
                  const ct = schedule.bySlotId[cand.id];
                  const sec = runbook.sections.find((s) => s.id === cand.sectionId);
                  const trName = sec?.tracks.find((t) => t.id === cand.trackId)?.label ?? 'Gesamt';
                  return (
                    <option key={cand.id} value={cand.id}>
                      [{trName}] {cand.title} ({ct?.startLabel ?? ''} – {ct?.endLabel ?? ''})
                    </option>
                  );
                })}
              </select>
            </div>

            {couplingError && <div className="text-red-600 font-medium">{couplingError}</div>}

            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => void submitCoupling(slot)}
                className="px-3 py-1.5 rounded-md bg-sl-accent text-white font-medium hover:opacity-90 whitespace-nowrap shrink-0"
              >
                Koppelung speichern
              </button>
            </div>
          </div>
        )}

        {/* Inhalts-Karte (gleiche deklarative Block-Engine!) */}
        <BlockContentCard
          ctx={ctx}
          definition={def}
          title={slot.title}
          payload={slot.payload}
          rules={slot.rules}
          attachments={slot.attachments}
          canEditContent={editableContent}
          canEditRules={manager}
          availableTags={availableTags}
          availableMembers={availableMembers}
          availableTrackLabels={allTrackLabels}
          memberNamesByUuid={memberNamesByUuid}
          compact={section.layout === 'parallel' && slot.mergeTrackIds.length <= 1}
          onChangeTitle={(nextTitle) => void onPatchSlot(slot.id, { title: nextTitle })}
          onChangePayload={(nextPayload: BlockPayload) =>
            void onPatchSlot(slot.id, { payload: nextPayload })
          }
          onChangeRules={(nextRules: BlockRuleSet) =>
            void onPatchSlot(slot.id, { rules: nextRules })
          }
          onAddAttachment={(att: BlockAttachment) =>
            void onPatchSlot(slot.id, { attachments: [...slot.attachments, att] })
          }
          onRemoveAttachment={(attId: string) =>
            void onPatchSlot(slot.id, {
              attachments: slot.attachments.filter((a) => a.id !== attId),
            })
          }
          onSaveAsBlockTemplate={manager ? () => onSaveSlotAsBlockTemplate(slot) : undefined}
          onDelete={manager ? () => void handleDeleteSlot(slot.id) : undefined}
        />
      </div>
    );
  };

  return (
    <section className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="sl-rb-display text-base font-semibold text-sl-heading">
            Ablaufplan &amp; Timeline
          </h2>
          <p className="text-xs text-sl-muted mt-0.5">
            Start <span className="sl-rb-mono">{runbook.startTime}</span>
            {' · '}
            Gesamtdauer <span className="sl-rb-mono">{schedule.totalDurationMinutes} Min</span>
            {runbook.endTime && (
              <>
                {' · '}
                Ziel-Ende <span className="sl-rb-mono">{runbook.endTime}</span>
              </>
            )}
          </p>
        </div>

        {manager && (
          <div className="flex items-center gap-2 sl-rb-no-print">
            <button
              type="button"
              onClick={() => void handleAddSection('full')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-sl-border bg-sl-surface text-sl-heading hover:bg-sl-surface-2 whitespace-nowrap shrink-0"
            >
              <Rows3 className="w-3.5 h-3.5" />
              Gemeinsame Phase
            </button>
            <button
              type="button"
              onClick={() => void handleAddSection('parallel')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-sl-border bg-sl-surface text-sl-heading hover:bg-sl-surface-2 whitespace-nowrap shrink-0"
            >
              <Columns3 className="w-3.5 h-3.5" />
              Split-Period (Tracks)
            </button>
          </div>
        )}
      </div>

      {orderedSections.length === 0 ? (
        <div className="p-8 rounded-lg border border-dashed border-sl-border text-center space-y-2">
          <p className="text-sm font-medium text-sl-heading">Noch keine Timeline-Abschnitte</p>
          <p className="text-xs text-sl-muted">
            Starte mit einer gemeinsamen Phase oder einer Split-Period für parallele Gruppen.
          </p>
        </div>
      ) : (
        <div className="space-y-8">
          {orderedSections.map((sec, secIdx) => {
            const secSlots = runbook.slots
              .filter((s) => s.sectionId === sec.id && visibleSlotIds.has(s.id))
              .sort((a, b) => a.sortOrder - b.sortOrder);

            const mergeSlots = secSlots.filter((s) => s.mergeTrackIds.length > 1);

            return (
              <div
                key={sec.id}
                className="space-y-4 pb-6 border-b border-sl-border last:border-b-0"
              >
                {/* Abschnitts-Kopf */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0 flex-1">
                    <span className="sl-rb-mono text-xs text-sl-muted">
                      {String(secIdx + 1).padStart(2, '0')}
                    </span>
                    {manager ? (
                      <input
                        type="text"
                        value={sec.title}
                        onChange={(e) =>
                          void onUpdateStructure({
                            sections: runbook.sections.map((s) =>
                              s.id === sec.id ? { ...s, title: e.target.value } : s
                            ),
                          })
                        }
                        className="bg-transparent text-sm font-semibold text-sl-heading focus:outline-none focus:underline"
                      />
                    ) : (
                      <h3 className="text-sm font-semibold text-sl-heading">{sec.title}</h3>
                    )}
                    <span className="text-xs text-sl-muted">
                      {sec.layout === 'parallel'
                        ? `· ${sec.tracks.length} parallele Tracks`
                        : '· Volle Breite'}
                    </span>
                  </div>

                  {manager && (
                    <div className="flex items-center gap-1 sl-rb-no-print">
                      {sec.layout === 'parallel' && sec.tracks.length >= 2 && (
                        <button
                          type="button"
                          onClick={() => void handleCreateMeetupSlot(sec)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded border border-sl-border bg-sl-surface-2 text-sl-heading hover:bg-sl-canvas whitespace-nowrap shrink-0 mr-1"
                          title="Koppelt zwei Untergruppen an einem verhandelten Treffpunkt"
                        >
                          <Link2 className="w-3 h-3" />
                          Gruppen-Treffpunkt
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={secIdx === 0}
                        onClick={() => void handleMoveSection(sec.id, -1)}
                        className="p-1 text-sl-muted hover:text-sl-heading disabled:opacity-30"
                        aria-label="Abschnitt nach oben"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={secIdx === orderedSections.length - 1}
                        onClick={() => void handleMoveSection(sec.id, 1)}
                        className="p-1 text-sl-muted hover:text-sl-heading disabled:opacity-30"
                        aria-label="Abschnitt nach unten"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteSection(sec.id)}
                        className="p-1 text-sl-muted hover:text-red-600"
                        aria-label="Abschnitt entfernen"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </div>

                {/* A) Gemeinsame Phase (Volle Breite) */}
                {sec.layout === 'full' && (
                  <div className="space-y-4">
                    {secSlots.map((slot) => renderSlotCard(slot, sec))}
                    {manager && (
                      <div className="sl-rb-no-print">
                        {addingSlotKey === `${sec.id}:shared` ? (
                          <div className="p-3 rounded-lg border border-sl-border bg-sl-surface-2 flex flex-wrap items-center gap-2">
                            <span className="text-xs text-sl-muted mr-1">Baustein wählen:</span>
                            {timelineBlockDefs.map((def) => (
                              <button
                                key={def.slug}
                                type="button"
                                onClick={() => void handleAddSlotFromDef(sec.id, 'shared', def)}
                                className="px-2.5 py-1 text-xs font-medium rounded border border-sl-border bg-sl-surface text-sl-heading hover:border-sl-accent whitespace-nowrap shrink-0"
                              >
                                {def.name}
                              </button>
                            ))}
                            <button
                              type="button"
                              onClick={() => setAddingSlotKey(null)}
                              className="text-xs text-sl-muted hover:text-sl-heading ml-auto"
                            >
                              Abbrechen
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setAddingSlotKey(`${sec.id}:shared`)}
                            className="inline-flex items-center gap-1.5 text-xs font-medium text-sl-muted hover:text-sl-heading"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            Zeit-Slot hinzufügen
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {/* B) Paralleler Abschnitt (2–4 Spalten nebeneinander + optionale gekoppelte Treffpunkte) */}
                {sec.layout === 'parallel' && (
                  <div className="space-y-4">
                    <div
                      className={`grid grid-cols-1 gap-4 ${
                        sec.tracks.length === 2
                          ? 'lg:grid-cols-2'
                          : sec.tracks.length === 3
                            ? 'lg:grid-cols-3'
                            : 'lg:grid-cols-2 xl:grid-cols-4'
                      }`}
                    >
                      {sec.tracks.map((track) => {
                        const trackSlots = secSlots.filter(
                          (s) => s.trackId === track.id && s.mergeTrackIds.length <= 1
                        );
                        const tagStats =
                          attendance.available && track.tag
                            ? attendance.byTag[track.tag]
                            : undefined;

                        return (
                          <div
                            key={track.id}
                            className="space-y-3 rounded-lg border border-sl-border/80 bg-sl-surface-2/40 p-3"
                          >
                            <div className="flex items-center justify-between gap-2 pb-2 border-b border-sl-border/70">
                              <div className="min-w-0">
                                <div className="text-xs font-semibold text-sl-heading truncate">
                                  {track.label}
                                </div>
                                {tagStats && (
                                  <div className="text-[11px] text-sl-muted sl-rb-mono">
                                    {tagStats.accepted}/{tagStats.total} zugesagt
                                  </div>
                                )}
                              </div>
                              {manager && sec.tracks.length > 2 && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    void onUpdateStructure({
                                      sections: runbook.sections.map((s) =>
                                        s.id === sec.id
                                          ? { ...s, tracks: s.tracks.filter((t) => t.id !== track.id) }
                                          : s
                                      ),
                                      slots: runbook.slots.filter((sl) => sl.trackId !== track.id),
                                    })
                                  }
                                  className="text-sl-muted hover:text-red-600 sl-rb-no-print"
                                  aria-label={`Track ${track.label} entfernen`}
                                >
                                  <X className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>

                            <div className="space-y-3">
                              {trackSlots.map((slot) => renderSlotCard(slot, sec))}
                            </div>

                            {manager && (
                              <div className="pt-1 sl-rb-no-print">
                                {addingSlotKey === `${sec.id}:${track.id}` ? (
                                  <div className="p-2.5 rounded border border-sl-border bg-sl-surface space-y-1.5">
                                    <div className="flex flex-wrap gap-1.5">
                                      {timelineBlockDefs.map((def) => (
                                        <button
                                          key={def.slug}
                                          type="button"
                                          onClick={() =>
                                            void handleAddSlotFromDef(sec.id, track.id, def)
                                          }
                                          className="px-2 py-1 text-xs rounded border border-sl-border bg-sl-surface-2 text-sl-heading hover:border-sl-accent whitespace-nowrap shrink-0"
                                        >
                                          {def.name}
                                        </button>
                                      ))}
                                    </div>
                                    <button
                                      type="button"
                                      onClick={() => setAddingSlotKey(null)}
                                      className="text-xs text-sl-muted hover:text-sl-heading"
                                    >
                                      Abbrechen
                                    </button>
                                  </div>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => setAddingSlotKey(`${sec.id}:${track.id}`)}
                                    className="inline-flex items-center gap-1 text-xs font-medium text-sl-muted hover:text-sl-heading"
                                  >
                                    <Plus className="w-3.5 h-3.5" />
                                    Slot in {track.label}
                                  </button>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>

                    {/* Verhandelte Gruppen-Treffpunkte (koppeln 2+ Untergruppen im Parallel-Abschnitt) */}
                    {mergeSlots.length > 0 && (
                      <div className="space-y-3 pt-1">
                        {mergeSlots.map((ms) => renderSlotCard(ms, sec))}
                      </div>
                    )}

                    {/* Weiteren Track zur Split-Period hinzufügen */}
                    {manager && sec.tracks.length < 4 && (
                      <div className="flex items-center gap-2 sl-rb-no-print">
                        <input
                          type="text"
                          value={newTrackInputBySec[sec.id] ?? ''}
                          onChange={(e) =>
                            setNewTrackInputBySec((prev) => ({
                              ...prev,
                              [sec.id]: e.target.value,
                            }))
                          }
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              void handleAddTrackToSection(sec);
                            }
                          }}
                          placeholder="Weiteren Track anlegen (z. B. Special Teams) …"
                          className="w-64 px-2.5 py-1.5 text-xs rounded border border-sl-border bg-sl-canvas text-sl-text"
                        />
                        <button
                          type="button"
                          onClick={() => void handleAddTrackToSection(sec)}
                          className="px-3 py-1.5 text-xs font-medium rounded border border-sl-border bg-sl-surface text-sl-heading hover:bg-sl-surface-2 whitespace-nowrap shrink-0"
                        >
                          Track hinzufügen
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

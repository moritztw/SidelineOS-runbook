import { useState } from 'react';
import {
  AlertTriangle,
  Anchor,
  ArrowDown,
  ArrowUp,
  ChevronRight,
  Clock,
  Columns3,
  Layers,
  Link2,
  Plus,
  Rows3,
  Trash2,
  Unlink,
  UserCheck,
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
import { detectCouplingCycle, formatMinutesToTime } from '../../domain/timing';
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
  SubRunbookSlotSummary,
  TimelineSection,
  TimelineSlot,
} from '../../domain/types';
import {
  BlockContentCard,
  GovernanceFooter,
  RuleEditorPopover,
  type AvailableMemberOption,
} from './BlockRenderer';
import { SubRunbookModal, type SubRunbookAttachPayload } from './SubRunbookModal';

interface TimelineViewProps {
  ctx: PluginLaufzeitKontext;
  runbook: RunbookRecord;
  schedule: ScheduleCalculationResult;
  actor: ActorContext;
  currentDepth: number;
  allBlockDefs: BlockDefinition[];
  templates: RunbookRecord[];
  personalTemplates: RunbookRecord[];
  drafts: RunbookRecord[];
  personalDrafts: RunbookRecord[];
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
  onAttachSubRunbook: (slotId: string, payload: SubRunbookAttachPayload) => Promise<void>;
  onDetachSubRunbook: (slotId: string) => Promise<void>;
  onOpenSubRunbook: (slot: TimelineSlot, summary?: SubRunbookSlotSummary) => void;
}

export function TimelineView({
  ctx,
  runbook,
  schedule,
  actor,
  currentDepth,
  allBlockDefs,
  templates,
  personalTemplates,
  drafts,
  personalDrafts,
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
  onAttachSubRunbook,
  onDetachSubRunbook,
  onOpenSubRunbook,
}: TimelineViewProps) {
  const manager = isRunbookManager(runbook, actor);
  const [couplingSlotId, setCouplingSlotId] = useState<string | null>(null);
  const [couplingDepId, setCouplingDepId] = useState<string>('');
  const [couplingMode, setCouplingMode] = useState<CouplingMode>('after_end');
  const [couplingError, setCouplingError] = useState<string | null>(null);
  const [timingEditorSlotId, setTimingEditorSlotId] = useState<string | null>(null);
  const [rulesEditorSlotId, setRulesEditorSlotId] = useState<string | null>(null);
  const [subModalSlotId, setSubModalSlotId] = useState<string | null>(null);
  const [confirmDetachSlotId, setConfirmDetachSlotId] = useState<string | null>(null);
  const [addingSlotKey, setAddingSlotKey] = useState<string | null>(null);
  const [newTrackInputBySec, setNewTrackInputBySec] = useState<Record<string, string>>({});

  const canNestFurther = currentDepth < 2;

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
      title: layout === 'parallel' ? 'Indy-Perioden (Positionsgruppen)' : 'Gemeinsame Phase',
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
      durationMinutes:
        def.defaultDurationMode === 'fixed_duration' ? (def.defaultDurationMinutes ?? 15) : null,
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
    const depSlotIds = firstTwo
      .map((tr) =>
        runbook.slots
          .filter(
            (s) =>
              s.sectionId === sec.id &&
              (s.trackId === tr.id || s.mergeTrackIds.includes(tr.id))
          )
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

  const renderInlineTimingPopover = (slot: TimelineSlot) => {
    if (timingEditorSlotId !== slot.id) return null;
    return (
      <div className="p-3 rounded-lg border border-sl-border bg-sl-surface-2/80 space-y-2.5 text-xs sl-rb-no-print">
        <div className="flex items-center justify-between gap-2">
          <span className="font-semibold text-sl-heading">Zeit &amp; Dauer bearbeiten</span>
          <button
            type="button"
            onClick={() => setTimingEditorSlotId(null)}
            className="text-sl-muted hover:text-sl-heading"
            aria-label="Zeiteditor schließen"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
        <div className="flex flex-wrap items-center gap-2">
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
            <option value="fixed_duration">Feste Dauer (Min.)</option>
            <option value="until_next_anchor">Bis nächster Anker</option>
          </select>

          {slot.durationMode === 'fixed_duration' && (
            <label className="inline-flex items-center gap-1.5 text-sl-muted">
              <input
                type="number"
                min={1}
                max={480}
                value={slot.durationMinutes ?? 15}
                onChange={(e) => {
                  const val = Math.max(1, Math.min(480, Number.parseInt(e.target.value, 10) || 1));
                  void onPatchSlot(slot.id, { durationMode: 'fixed_duration', durationMinutes: val });
                }}
                className="w-16 px-2 py-1 text-xs sl-rb-mono rounded border border-sl-border bg-sl-canvas text-sl-heading"
                aria-label="Dauer in Minuten"
              />
              <span>Min.</span>
            </label>
          )}

          <label className="inline-flex items-center gap-1.5 text-sl-muted">
            <span>Fixzeit:</span>
            <input
              type="time"
              value={slot.fixedStartTime ?? ''}
              onChange={(e) =>
                void onPatchSlot(slot.id, {
                  fixedStartTime: e.target.value ? e.target.value : null,
                })
              }
              className="px-2 py-1 text-xs sl-rb-mono rounded border border-sl-border bg-sl-canvas text-sl-heading"
              aria-label="Feste Startzeit"
            />
          </label>

          {slot.fixedStartTime && (
            <button
              type="button"
              onClick={() => void onPatchSlot(slot.id, { fixedStartTime: null })}
              className="text-xs text-sl-muted hover:text-sl-heading underline"
            >
              Anker lösen
            </button>
          )}
        </div>
      </div>
    );
  };

  const renderCouplingPopover = (slot: TimelineSlot) => {
    if (couplingSlotId !== slot.id) return null;
    const incomingCouplings = runbook.couplings.filter((c) => c.targetSlotId === slot.id);
    const candidateDeps = runbook.slots.filter(
      (other) => other.id !== slot.id && canCoupleSlots(other, slot, runbook, actor)
    );
    return (
      <div className="p-3.5 rounded-lg border border-sl-border bg-sl-surface-2 space-y-3 text-xs sl-rb-no-print">
        <div className="flex items-center justify-between gap-2">
          <span className="font-semibold text-sl-heading">
            Zeitslot koppeln (Startzeit verhandeln)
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
                    {c.mode === 'sync_start' ? 'Synchron mit' : 'Nach Ende von'}{' '}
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
    );
  };

  /**
   * Kompakte Übersichtskarte auf der Eltern-Ebene, wenn ein Slot ein Unter-Runbook enthält.
   * Details und Unter-Slots liegen sauber eine Ebene tiefer („Öffnen“).
   */
  const renderSubRunbookOverview = (
    slot: TimelineSlot,
    showGovernanceLabels: boolean
  ) => {
    const ref = slot.subRunbook!;
    const summary = runbook.subRunbookSummaries?.[slot.id];
    const editableContent = canEditBlock(slot.rules, runbook, actor);
    const overBudget = (summary?.overBudgetMinutes ?? 0) > 0;
    const delegatedName =
      summary?.delegatedToUserUuid
        ? memberNamesByUuid[summary.delegatedToUserUuid] ?? summary.delegatedToUserUuid
        : null;
    const displayTitle = summary?.title || ref.titleSnapshot || slot.title;
    const budgetText =
      summary && summary.budgetMinutes !== null
        ? `${summary.plannedMinutes}/${summary.budgetMinutes} Min`
        : summary
          ? `${summary.plannedMinutes} Min`
          : null;

    return (
      <div className="flex flex-col gap-3 flex-1 justify-between">
        <div className="space-y-2">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-medium text-sl-accent">
                <Layers className="w-3.5 h-3.5 shrink-0" />
                <span>
                  {ref.mode === 'linked_draft' ? 'Verknüpfter Entwurf' : 'Unter-Runbook'}
                </span>
                {delegatedName && (
                  <>
                    <span className="text-sl-muted" aria-hidden="true">
                      ·
                    </span>
                    <span className="inline-flex items-center gap-1 text-sl-heading">
                      <UserCheck className="w-3 h-3 text-sl-accent" />
                      Verwaltet von {delegatedName}
                    </span>
                  </>
                )}
              </div>

              {editableContent ? (
                <input
                  type="text"
                  value={slot.title}
                  onChange={(e) => void onPatchSlot(slot.id, { title: e.target.value })}
                  className="w-full bg-transparent text-sm font-semibold text-sl-heading focus:outline-none focus:underline"
                  aria-label="Slot-Bezeichnung"
                />
              ) : (
                <h4 className="text-sm font-semibold text-sl-heading">{displayTitle}</h4>
              )}
            </div>

            <div className="flex items-center gap-1.5 shrink-0 sl-rb-no-print">
              <button
                type="button"
                onClick={() => onOpenSubRunbook(slot, summary)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md bg-sl-accent text-white hover:opacity-90 whitespace-nowrap shrink-0"
              >
                <span>Öffnen</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>

              {manager &&
                (confirmDetachSlotId === slot.id ? (
                  <div className="inline-flex items-center gap-1 text-xs">
                    <button
                      type="button"
                      onClick={() => {
                        setConfirmDetachSlotId(null);
                        void onDetachSubRunbook(slot.id);
                      }}
                      className="px-2 py-1 rounded bg-red-600 text-white font-medium whitespace-nowrap"
                    >
                      Lösen
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDetachSlotId(null)}
                      className="px-1 py-1 text-sl-muted hover:text-sl-heading"
                    >
                      Abbrechen
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmDetachSlotId(slot.id)}
                    className="p-1.5 text-sl-muted hover:text-red-600 rounded"
                    title="Verknüpfung zum Unter-Runbook lösen"
                    aria-label="Unter-Runbook lösen"
                  >
                    <Unlink className="w-3.5 h-3.5" />
                  </button>
                ))}
            </div>
          </div>

          {/* Ruhige Live-Metadaten auf der Übersichtsebene */}
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-sl-muted">
            {summary ? (
              <>
                <span className="sl-rb-mono text-sl-text">
                  {summary.slotCount} {summary.slotCount === 1 ? 'Unter-Slot' : 'Unter-Slots'}
                </span>
                {budgetText && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="sl-rb-mono">Verplant: {budgetText}</span>
                  </>
                )}
                {summary.checklistTotal > 0 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="sl-rb-mono">
                      Checkliste {summary.checklistDone}/{summary.checklistTotal}
                    </span>
                  </>
                )}
              </>
            ) : (
              <span>Detailplanung in der Ebene darunter verfügbar.</span>
            )}
          </div>

          {overBudget && summary && (
            <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-amber-500/40 bg-amber-500/10 text-xs text-amber-700 dark:text-amber-300">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              <span>
                Zeitbudget um <strong className="sl-rb-mono">+{summary.overBudgetMinutes} Min</strong>{' '}
                überschritten ({summary.plannedMinutes} statt {summary.budgetMinutes} Min).
              </span>
            </div>
          )}
        </div>

        <div>
          <GovernanceFooter
            rules={slot.rules}
            memberNamesByUuid={memberNamesByUuid}
            showLabels={showGovernanceLabels}
            canEditRules={manager}
            editingRules={rulesEditorSlotId === slot.id}
            onToggleEditRules={() =>
              setRulesEditorSlotId((curr) => (curr === slot.id ? null : slot.id))
            }
          />
          {rulesEditorSlotId === slot.id && manager && (
            <RuleEditorPopover
              rules={slot.rules}
              availableTags={availableTags}
              availableMembers={availableMembers}
              availableTrackLabels={allTrackLabels}
              onSave={(nextRules) => void onPatchSlot(slot.id, { rules: nextRules })}
              onClose={() => setRulesEditorSlotId(null)}
            />
          )}
        </div>
      </div>
    );
  };

  /**
   * Inhalt eines einzelnen Slots (entweder kompaktes Unter-Runbook oder eingebetteter Block).
   */
  const renderSlotInnerContent = (
    slot: TimelineSlot,
    section: TimelineSection,
    showGovernanceLabels: boolean
  ) => {
    const def = resolveBlockDefinition(slot.blockTypeSlug, allBlockDefs);
    const editableContent = canEditBlock(slot.rules, runbook, actor);

    if (slot.subRunbook) {
      return renderSubRunbookOverview(slot, showGovernanceLabels);
    }

    const subRunbookBtn =
      editableContent && canNestFurther ? (
        <button
          type="button"
          onClick={() => setSubModalSlotId(slot.id)}
          className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-sl-accent hover:bg-sl-surface-2 rounded whitespace-nowrap shrink-0"
          title="Unter-Runbook anlegen, delegieren oder Entwurf verknüpfen"
        >
          <Layers className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">Unter-Runbook</span>
        </button>
      ) : null;

    return (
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
        embedded
        showGovernanceLabels={showGovernanceLabels}
        headerExtra={subRunbookBtn}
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
    );
  };

  /**
   * Mockup-getreue Zeit-Zeilen-Karte für Vollbreiten-Slots und Treffpunkte:
   * Links klare Zeitspalte mit Haarlinie getrennt, rechts der ruhige Inhaltsblock.
   */
  const renderFullWidthTimeRow = (slot: TimelineSlot, section: TimelineSection) => {
    const timing = schedule.bySlotId[slot.id];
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

    const durLabel = timing?.isUntilNextAnchor
      ? timing.effectiveDurationMinutes !== null
        ? `~${timing.effectiveDurationMinutes} Min.`
        : 'Bis Anker'
      : `${timing?.effectiveDurationMinutes ?? slot.durationMinutes ?? 15} Min.`;

    return (
      <div
        key={slot.id}
        className="rounded-xl border border-sl-border bg-sl-surface overflow-hidden sl-rb-transition"
      >
        <div className="flex flex-col md:flex-row">
          {/* Linke Zeitspalte (wie im Mockup) */}
          <div className="w-full md:w-[176px] shrink-0 md:border-r border-b md:border-b-0 border-sl-border bg-sl-surface-2/35 p-4 flex flex-col justify-between gap-2.5">
            <div className="space-y-1.5">
              <div className="sl-rb-mono text-sm font-semibold text-sl-heading tracking-tight">
                {timing ? `${timing.startLabel} – ${timing.endLabel}` : runbook.startTime}
              </div>
              <div>
                <span className="inline-block px-2 py-0.5 text-xs sl-rb-mono rounded bg-sl-surface-2 text-sl-text border border-sl-border/70">
                  {durLabel}
                </span>
              </div>

              {timing?.isFixedAnchor && (
                <div className="inline-flex items-center gap-1 text-[11px] font-medium text-sl-accent">
                  <Anchor className="w-3 h-3" />
                  Fixzeit-Anker
                </div>
              )}

              {mergedTrackNames && (
                <div className="inline-flex items-center gap-1 text-[11px] font-medium text-sl-heading">
                  <Users className="w-3 h-3 text-sl-accent" />
                  {mergedTrackNames}
                </div>
              )}

              {timing?.negotiatedReason && (
                <div className="text-[11px] text-sl-accent leading-snug flex items-start gap-1">
                  <Link2 className="w-3 h-3 shrink-0 mt-0.5" />
                  <span>{timing.negotiatedReason}</span>
                </div>
              )}

              {timing?.isUntilNextAnchor && timing.anchorTargetLabel && (
                <div className="text-[11px] text-sl-muted">{timing.anchorTargetLabel}</div>
              )}
            </div>

            {editableContent && (
              <div className="flex flex-wrap items-center gap-2 pt-1 sl-rb-no-print">
                <button
                  type="button"
                  onClick={() =>
                    setTimingEditorSlotId((curr) => (curr === slot.id ? null : slot.id))
                  }
                  className={`inline-flex items-center gap-1 text-[11px] font-medium ${
                    timingEditorSlotId === slot.id
                      ? 'text-sl-accent'
                      : 'text-sl-muted hover:text-sl-heading'
                  }`}
                >
                  <Clock className="w-3 h-3" />
                  Zeit
                </button>
                {canCoupleThis && (
                  <button
                    type="button"
                    onClick={() => {
                      setCouplingError(null);
                      setCouplingSlotId((curr) => (curr === slot.id ? null : slot.id));
                    }}
                    className={`inline-flex items-center gap-1 text-[11px] font-medium ${
                      couplingSlotId === slot.id || incomingCouplings.length > 0
                        ? 'text-sl-accent'
                        : 'text-sl-muted hover:text-sl-heading'
                    }`}
                  >
                    <Link2 className="w-3 h-3" />
                    Koppeln{incomingCouplings.length > 0 ? ` (${incomingCouplings.length})` : ''}
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Rechter Inhaltsbereich */}
          <div className="flex-1 min-w-0 p-4 flex flex-col gap-3">
            {timing?.overlapWarning && (
              <div className="flex items-center gap-2 px-3 py-1.5 rounded-md border border-amber-500/40 bg-amber-500/10 text-xs text-amber-700 dark:text-amber-300">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                <span>{timing.overlapWarning}</span>
              </div>
            )}

            {renderInlineTimingPopover(slot)}
            {renderCouplingPopover(slot)}
            {renderSlotInnerContent(slot, section, true)}
          </div>
        </div>
      </div>
    );
  };

  /**
   * Schlanke Slot-Karte innerhalb einer parallelen Track-Spalte (ohne verschachtelte Doppelrahmen).
   */
  const renderParallelTrackSlot = (
    slot: TimelineSlot,
    section: TimelineSection,
    showTimeHeader: boolean
  ) => {
    const timing = schedule.bySlotId[slot.id];
    const editableContent = canEditBlock(slot.rules, runbook, actor);
    const incomingCouplings = runbook.couplings.filter((c) => c.targetSlotId === slot.id);
    const candidateDeps = runbook.slots.filter(
      (other) => other.id !== slot.id && canCoupleSlots(other, slot, runbook, actor)
    );
    const canCoupleThis = !actor.isReadOnly && candidateDeps.length > 0;

    return (
      <div
        key={slot.id}
        className={`rounded-lg border p-3.5 flex flex-col gap-2.5 justify-between ${
          slot.subRunbook
            ? 'border-sl-accent/35 bg-sl-surface'
            : 'border-sl-border bg-sl-canvas/45'
        }`}
      >
        {(showTimeHeader || editableContent || timing?.overlapWarning) && (
          <div className="flex flex-wrap items-center justify-between gap-1.5 text-[11px] text-sl-muted">
            <div className="flex items-center gap-1.5 sl-rb-mono">
              {timing && (
                <span>
                  {timing.startLabel} – {timing.endLabel}
                </span>
              )}
              {timing?.effectiveDurationMinutes !== null &&
                timing?.effectiveDurationMinutes !== undefined && (
                  <span>({timing.effectiveDurationMinutes} Min.)</span>
                )}
            </div>
            {editableContent && (
              <div className="flex items-center gap-2 sl-rb-no-print">
                <button
                  type="button"
                  onClick={() =>
                    setTimingEditorSlotId((curr) => (curr === slot.id ? null : slot.id))
                  }
                  className={`inline-flex items-center gap-1 font-medium ${
                    timingEditorSlotId === slot.id
                      ? 'text-sl-accent'
                      : 'text-sl-muted hover:text-sl-heading'
                  }`}
                >
                  <Clock className="w-3 h-3" />
                  Zeit
                </button>
                {canCoupleThis && (
                  <button
                    type="button"
                    onClick={() => {
                      setCouplingError(null);
                      setCouplingSlotId((curr) => (curr === slot.id ? null : slot.id));
                    }}
                    className={`inline-flex items-center gap-1 font-medium ${
                      couplingSlotId === slot.id || incomingCouplings.length > 0
                        ? 'text-sl-accent'
                        : 'text-sl-muted hover:text-sl-heading'
                    }`}
                  >
                    <Link2 className="w-3 h-3" />
                    {incomingCouplings.length > 0 ? incomingCouplings.length : 'Koppeln'}
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        {timing?.overlapWarning && (
          <div className="flex items-center gap-1.5 px-2 py-1 rounded border border-amber-500/40 bg-amber-500/10 text-[11px] text-amber-700 dark:text-amber-300">
            <AlertTriangle className="w-3 h-3 shrink-0" />
            <span>{timing.overlapWarning}</span>
          </div>
        )}

        {renderInlineTimingPopover(slot)}
        {renderCouplingPopover(slot)}
        {renderSlotInnerContent(slot, section, false)}
      </div>
    );
  };

  const activeSubModalSlot = subModalSlotId
    ? runbook.slots.find((s) => s.id === subModalSlotId) ?? null
    : null;
  const activeSubModalTiming = activeSubModalSlot
    ? schedule.bySlotId[activeSubModalSlot.id]
    : undefined;

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="sl-rb-display text-base font-semibold text-sl-heading">
            Timeline (Ablauf)
          </h2>
          <p className="text-xs text-sl-muted mt-0.5">
            Start <span className="sl-rb-mono">{runbook.startTime}</span>
            {' · '}
            Gesamtdauer <span className="sl-rb-mono">{schedule.totalDurationMinutes} Min.</span>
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
              Split-Period (Gruppen)
            </button>
          </div>
        )}
      </div>

      {orderedSections.length === 0 ? (
        <div className="p-8 rounded-xl border border-dashed border-sl-border text-center space-y-2 bg-sl-surface/60">
          <p className="text-sm font-medium text-sl-heading">Noch keine Timeline-Abschnitte</p>
          <p className="text-xs text-sl-muted">
            Starte mit einer gemeinsamen Phase oder einer Split-Period für parallele Gruppen.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {orderedSections.map((sec, secIdx) => {
            const secSlots = runbook.slots
              .filter((s) => s.sectionId === sec.id && visibleSlotIds.has(s.id))
              .sort((a, b) => a.sortOrder - b.sortOrder);

            const mergeSlots = secSlots.filter((s) => s.mergeTrackIds.length > 1);

            // Berechne Gesamtzeitraum einer parallelen Phase für die linke Zeitspalte
            const allSecTimings = secSlots
              .map((s) => schedule.bySlotId[s.id])
              .filter((t): t is NonNullable<typeof t> => Boolean(t));
            const phaseStartMin =
              allSecTimings.length > 0
                ? Math.min(...allSecTimings.map((t) => t.startMinutes))
                : null;
            const phaseEndCandidates = allSecTimings
              .map((t) => t.endMinutes)
              .filter((m): m is number => m !== null);
            const phaseEndMin =
              phaseEndCandidates.length > 0 ? Math.max(...phaseEndCandidates) : null;
            const phaseDurationMin =
              phaseStartMin !== null && phaseEndMin !== null
                ? Math.max(0, phaseEndMin - phaseStartMin)
                : null;

            if (sec.layout === 'full') {
              return (
                <div key={sec.id} className="space-y-2.5">
                  {/* Ruhige Abschnitts-Steuerung nur wenn mehrere Abschnitte oder Manager */}
                  <div className="flex items-center justify-between gap-2 px-1">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="sl-rb-mono text-[11px] text-sl-muted">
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
                          className="bg-transparent text-xs font-semibold text-sl-muted hover:text-sl-heading focus:text-sl-heading focus:outline-none focus:underline"
                          aria-label="Phasentitel"
                        />
                      ) : (
                        <span className="text-xs font-semibold text-sl-muted">{sec.title}</span>
                      )}
                    </div>
                    {manager && (
                      <div className="flex items-center gap-1 sl-rb-no-print">
                        <button
                          type="button"
                          disabled={secIdx === 0}
                          onClick={() => void handleMoveSection(sec.id, -1)}
                          className="p-1 text-sl-muted hover:text-sl-heading disabled:opacity-30"
                          aria-label="Phase nach oben"
                        >
                          <ArrowUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={secIdx === orderedSections.length - 1}
                          onClick={() => void handleMoveSection(sec.id, 1)}
                          className="p-1 text-sl-muted hover:text-sl-heading disabled:opacity-30"
                          aria-label="Phase nach unten"
                        >
                          <ArrowDown className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDeleteSection(sec.id)}
                          className="p-1 text-sl-muted hover:text-red-600"
                          aria-label="Phase entfernen"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </div>

                  <div className="space-y-3">
                    {secSlots.map((slot) => renderFullWidthTimeRow(slot, sec))}
                  </div>

                  {manager && (
                    <div className="px-1 sl-rb-no-print">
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
                          className="inline-flex items-center gap-1 text-xs font-medium text-sl-muted hover:text-sl-heading"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          Zeit-Slot in „{sec.title}“ hinzufügen
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            }

            /* Parallele Phase als eine geschlossene Mockup-Zeitzeilen-Karte */
            return (
              <div
                key={sec.id}
                className="rounded-xl border border-sl-border bg-sl-surface overflow-hidden"
              >
                <div className="flex flex-col lg:flex-row">
                  {/* Linke Zeit- & Phasen-Spalte (wie im Mockup: 18:45 – 19:15, (30 Min.) — Indy-Perioden) */}
                  <div className="w-full lg:w-[192px] shrink-0 lg:border-r border-b lg:border-b-0 border-sl-border bg-sl-surface-2/35 p-4 flex flex-col justify-between gap-3">
                    <div className="space-y-1.5">
                      <div className="sl-rb-mono text-sm font-semibold text-sl-heading tracking-tight">
                        {phaseStartMin !== null && phaseEndMin !== null
                          ? `${formatMinutesToTime(phaseStartMin)} – ${formatMinutesToTime(phaseEndMin)}`
                          : runbook.startTime}
                      </div>
                      {phaseDurationMin !== null && (
                        <div className="text-xs sl-rb-mono text-sl-muted">
                          ({phaseDurationMin} Min.)
                        </div>
                      )}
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
                          className="w-full bg-transparent text-xs font-semibold text-sl-heading leading-snug focus:outline-none focus:underline pt-1"
                          aria-label="Parallele Phase"
                        />
                      ) : (
                        <div className="text-xs font-semibold text-sl-heading leading-snug pt-1">
                          {sec.title}
                        </div>
                      )}
                      <div className="text-[11px] text-sl-muted">
                        {sec.tracks.length} parallele Gruppen
                      </div>
                    </div>

                    {manager && (
                      <div className="space-y-2 pt-2 border-t border-sl-border/60 sl-rb-no-print">
                        {sec.tracks.length >= 2 && (
                          <button
                            type="button"
                            onClick={() => void handleCreateMeetupSlot(sec)}
                            className="w-full inline-flex items-center justify-center gap-1 px-2 py-1 text-[11px] font-medium rounded border border-sl-border bg-sl-surface text-sl-heading hover:border-sl-accent"
                            title="Koppelt zwei Untergruppen an einem verhandelten Treffpunkt"
                          >
                            <Link2 className="w-3 h-3" />
                            Gruppen-Treffpunkt
                          </button>
                        )}
                        <div className="flex items-center justify-between gap-1">
                          <div className="flex items-center gap-0.5">
                            <button
                              type="button"
                              disabled={secIdx === 0}
                              onClick={() => void handleMoveSection(sec.id, -1)}
                              className="p-1 text-sl-muted hover:text-sl-heading disabled:opacity-30"
                              aria-label="Phase nach oben"
                            >
                              <ArrowUp className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={secIdx === orderedSections.length - 1}
                              onClick={() => void handleMoveSection(sec.id, 1)}
                              className="p-1 text-sl-muted hover:text-sl-heading disabled:opacity-30"
                              aria-label="Phase nach unten"
                            >
                              <ArrowDown className="w-3.5 h-3.5" />
                            </button>
                          </div>
                          <button
                            type="button"
                            onClick={() => void handleDeleteSection(sec.id)}
                            className="p-1 text-sl-muted hover:text-red-600"
                            aria-label="Phase entfernen"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Rechte Track-Spalten nebeneinander */}
                  <div className="flex-1 min-w-0 p-4 space-y-3.5">
                    <div
                      className={`grid grid-cols-1 gap-3 ${
                        sec.tracks.length === 2
                          ? 'md:grid-cols-2'
                          : sec.tracks.length === 3
                            ? 'md:grid-cols-2 xl:grid-cols-3'
                            : 'md:grid-cols-2 xl:grid-cols-4'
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
                          <div key={track.id} className="flex flex-col gap-2.5 min-w-0">
                            <div className="flex items-center justify-between gap-2 px-0.5">
                              <div className="min-w-0 flex items-baseline gap-2">
                                <span className="text-xs font-semibold text-sl-heading truncate">
                                  {track.label}
                                </span>
                                {tagStats && (
                                  <span className="text-[11px] text-sl-muted sl-rb-mono">
                                    {tagStats.accepted}/{tagStats.total}
                                  </span>
                                )}
                              </div>
                              {manager && sec.tracks.length > 2 && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    void onUpdateStructure({
                                      sections: runbook.sections.map((s) =>
                                        s.id === sec.id
                                          ? {
                                              ...s,
                                              tracks: s.tracks.filter((t) => t.id !== track.id),
                                            }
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

                            <div className="space-y-2.5 flex-1">
                              {trackSlots.map((slot) =>
                                renderParallelTrackSlot(slot, sec, trackSlots.length > 1)
                              )}
                              {trackSlots.length === 0 && (
                                <div className="p-4 rounded-lg border border-dashed border-sl-border text-xs text-sl-muted text-center">
                                  Kein Slot sichtbar
                                </div>
                              )}
                            </div>

                            {manager && (
                              <div className="sl-rb-no-print">
                                {addingSlotKey === `${sec.id}:${track.id}` ? (
                                  <div className="p-2.5 rounded-lg border border-sl-border bg-sl-surface-2 space-y-1.5">
                                    <div className="flex flex-wrap gap-1.5">
                                      {timelineBlockDefs.map((def) => (
                                        <button
                                          key={def.slug}
                                          type="button"
                                          onClick={() =>
                                            void handleAddSlotFromDef(sec.id, track.id, def)
                                          }
                                          className="px-2 py-1 text-xs rounded border border-sl-border bg-sl-surface text-sl-heading hover:border-sl-accent whitespace-nowrap shrink-0"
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
                                    className="inline-flex items-center gap-1 text-[11px] font-medium text-sl-muted hover:text-sl-heading"
                                  >
                                    <Plus className="w-3 h-3" />
                                    Slot in {track.label}
                                  </button>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>

                    {/* Gekoppelte Gruppen-Treffpunkte innerhalb der Parallel-Phase */}
                    {mergeSlots.length > 0 && (
                      <div className="space-y-2.5 pt-2 border-t border-sl-border/70">
                        {mergeSlots.map((ms) => renderFullWidthTimeRow(ms, sec))}
                      </div>
                    )}

                    {/* Weiteren Track hinzufügen */}
                    {manager && sec.tracks.length < 4 && (
                      <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-sl-border/60 sl-rb-no-print">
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
                          placeholder="Weitere Gruppe / Track (z. B. Special Teams) …"
                          className="w-60 px-2.5 py-1.5 text-xs rounded border border-sl-border bg-sl-canvas text-sl-text"
                        />
                        <button
                          type="button"
                          onClick={() => void handleAddTrackToSection(sec)}
                          className="px-3 py-1.5 text-xs font-medium rounded border border-sl-border bg-sl-surface-2 text-sl-heading hover:bg-sl-canvas whitespace-nowrap shrink-0"
                        >
                          Gruppe hinzufügen
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Schnelle Abschluss-Leiste wie im Mockup */}
      {manager && (
        <div className="flex flex-wrap items-center gap-2.5 pt-1 sl-rb-no-print">
          <button
            type="button"
            onClick={() => void handleAddSection('full')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-dashed border-sl-border bg-sl-surface/70 text-sl-heading hover:border-sl-accent whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            Weiteren Zeit-Slot hinzufügen
          </button>
          <button
            type="button"
            onClick={() => void handleAddSection('parallel')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-dashed border-sl-border bg-sl-surface/70 text-sl-heading hover:border-sl-accent whitespace-nowrap shrink-0"
          >
            <Columns3 className="w-3.5 h-3.5" />
            Parallele Gruppen-Phase hinzufügen
          </button>
        </div>
      )}

      {/* Modal: Unter-Runbook anlegen / delegieren / Entwurf live verknüpfen */}
      {activeSubModalSlot && (
        <SubRunbookModal
          slot={activeSubModalSlot}
          budgetMinutes={
            activeSubModalTiming?.effectiveDurationMinutes ??
            activeSubModalSlot.durationMinutes ??
            null
          }
          startTimeLabel={activeSubModalTiming?.startLabel ?? runbook.startTime}
          templates={templates}
          personalTemplates={personalTemplates}
          drafts={drafts}
          personalDrafts={personalDrafts}
          availableMembers={availableMembers}
          excludeRunbookId={runbook.id}
          onAttach={(payload) => onAttachSubRunbook(activeSubModalSlot.id, payload)}
          onClose={() => setSubModalSlotId(null)}
        />
      )}
    </section>
  );
}

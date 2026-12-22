import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BookmarkPlus,
  Calendar,
  CheckCircle2,
  ChevronRight,
  Filter,
  Layers,
  LayoutTemplate,
  Lock,
  Plus,
  Printer,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import type { PluginLaufzeitKontext } from '@sidelineos/plugin-sdk';
import {
  clonePayloadWithFreshIds,
  createId,
  resolveBlockDefinition,
} from '../../domain/blocks';
import {
  canEditBlock,
  isResponsibleForBlock,
  isRunbookManager,
} from '../../domain/rules';
import { computeRunbookSchedule } from '../../domain/timing';
import {
  parseEventIdFromUri,
  type ActorContext,
  type AttendanceSummaryData,
  type BlockAttachment,
  type BlockDefinition,
  type BlockPayload,
  type BlockRuleSet,
  type CouplingMode,
  type RunbookMetaBlock,
  type RunbookRecord,
  type SubRunbookSlotSummary,
  type TimelineSlot,
} from '../../domain/types';
import { fetchAttendanceSummary } from '../api';
import { BlockContentCard, type AvailableMemberOption } from './BlockRenderer';
import type { SubRunbookAttachPayload } from './SubRunbookModal';
import { TimelineView } from './TimelineView';

type PerspectiveFilter =
  | { kind: 'all' }
  | { kind: 'mine_responsible' }
  | { kind: 'mine_editable' }
  | { kind: 'tag'; tag: string };

export interface BreadcrumbEntry {
  id: string;
  title: string;
  slotId?: string;
  slotTitle?: string;
  startTime?: string;
  budgetMinutes?: number | null;
}

interface RunbookEditorProps {
  ctx: PluginLaufzeitKontext;
  runbook: RunbookRecord;
  breadcrumbStack: BreadcrumbEntry[];
  currentDepth: number;
  templates: RunbookRecord[];
  personalTemplates?: RunbookRecord[];
  drafts?: RunbookRecord[];
  personalDrafts?: RunbookRecord[];
  allBlockDefs: BlockDefinition[];
  availableTags: string[];
  availableMembers: AvailableMemberOption[];
  memberNamesByUuid: Record<string, string>;
  onUpdateRunbook: (patch: Partial<RunbookRecord>) => Promise<void>;
  onPatchSlot: (slotId: string, patch: Record<string, unknown>) => Promise<void>;
  onPatchMetaBlock: (blockId: string, patch: Record<string, unknown>) => Promise<void>;
  onAddCoupling: (payload: {
    targetSlotId: string;
    dependsOnSlotId: string;
    mode: CouplingMode;
    label?: string;
  }) => Promise<void>;
  onRemoveCoupling: (couplingId: string) => Promise<void>;
  onSaveAsTemplate: (title: string) => Promise<void>;
  onApplyTemplate: (templateId: string) => Promise<void>;
  onOpenBlockDesignerFromExisting: (draft: Partial<BlockDefinition>) => void;
  onAttachSubRunbook: (slotId: string, payload: SubRunbookAttachPayload) => Promise<void>;
  onDetachSubRunbook: (slotId: string) => Promise<void>;
  onOpenSubRunbook: (slot: TimelineSlot, summary?: SubRunbookSlotSummary) => void;
  onNavigateBreadcrumb: (index: number) => void;
  onOpenExportConfigurator?: () => void;
}

export function RunbookEditor({
  ctx,
  runbook,
  breadcrumbStack,
  currentDepth,
  templates,
  personalTemplates = [],
  drafts = [],
  personalDrafts = [],
  allBlockDefs,
  availableTags,
  availableMembers,
  memberNamesByUuid,
  onUpdateRunbook,
  onPatchSlot,
  onPatchMetaBlock,
  onAddCoupling,
  onRemoveCoupling,
  onSaveAsTemplate,
  onApplyTemplate,
  onOpenBlockDesignerFromExisting,
  onAttachSubRunbook,
  onDetachSubRunbook,
  onOpenSubRunbook,
  onNavigateBreadcrumb,
  onOpenExportConfigurator,
}: RunbookEditorProps) {
  const [filter, setFilter] = useState<PerspectiveFilter>({ kind: 'all' });
  const [addingMeta, setAddingMeta] = useState(false);
  const [attendance, setAttendance] = useState<AttendanceSummaryData>({
    available: false,
    acceptedCount: 0,
    maybeCount: 0,
    declinedCount: 0,
    openCount: 0,
    byTag: {},
  });
  const [savingTpl, setSavingTpl] = useState(false);

  const actor: ActorContext = useMemo(
    () => ({
      userUuid: ctx.user.uuid,
      displayName: ctx.user.vollerName,
      effectiveRole: ctx.effectiveRole,
      userTags: ctx.userTags ?? [],
      isReadOnly: ctx.isReadOnly,
      scopeType: ctx.activeScope.type,
      scopeId: ctx.space?.id ?? ctx.user.uuid,
    }),
    [ctx]
  );

  const manager = isRunbookManager(runbook, actor);
  const schedule = useMemo(() => computeRunbookSchedule(runbook), [runbook]);
  const eventId = parseEventIdFromUri(runbook.eventUri);

  useEffect(() => {
    let cancelled = false;
    void fetchAttendanceSummary(ctx, eventId).then((res) => {
      if (!cancelled) setAttendance(res);
    });
    return () => {
      cancelled = true;
    };
  }, [ctx, eventId]);

  const metaBlockDefs = allBlockDefs.filter(
    (d) => d.placement === 'meta' || d.placement === 'both'
  );

  const allTrackLabels = Array.from(
    new Set(runbook.sections.flatMap((s) => s.tracks.map((t) => t.label)))
  );

  const filterMatchesBlock = (
    rules: BlockRuleSet,
    trackLabel?: string,
    trackTag?: string | null
  ): boolean => {
    if (filter.kind === 'all') return true;
    if (filter.kind === 'mine_responsible') return isResponsibleForBlock(rules, actor);
    if (filter.kind === 'mine_editable') return canEditBlock(rules, runbook, actor);
    if (filter.kind === 'tag') {
      const target = filter.tag.toLowerCase();
      if (rules.visibleFor.allMembers) return true;
      if (rules.visibleFor.tags.some((t) => t.toLowerCase() === target)) return true;
      if (trackTag && trackTag.toLowerCase() === target) return true;
      if (trackLabel && trackLabel.toLowerCase() === target) return true;
      return false;
    }
    return true;
  };

  const visibleMetaBlocks = useMemo(
    () =>
      [...runbook.metaBlocks]
        .sort((a, b) => a.sortOrder - b.sortOrder)
        .filter((b) => filterMatchesBlock(b.rules)),
    [runbook.metaBlocks, filter, actor]
  );

  const visibleSlotIds = useMemo(() => {
    const ids = new Set<string>();
    for (const slot of runbook.slots) {
      const sec = runbook.sections.find((s) => s.id === slot.sectionId);
      const track = sec?.tracks.find((t) => t.id === slot.trackId);
      const mergedTracks = sec?.tracks.filter((t) => slot.mergeTrackIds.includes(t.id)) ?? [];
      const matchesSingle = filterMatchesBlock(slot.rules, track?.label, track?.tag);
      const matchesMerged = mergedTracks.some((mt) =>
        filterMatchesBlock(slot.rules, mt.label, mt.tag)
      );
      if (matchesSingle || matchesMerged) ids.add(slot.id);
    }
    return ids;
  }, [runbook.slots, runbook.sections, filter, actor]);

  const handleAddMetaBlock = async (def: BlockDefinition) => {
    const newBlock: RunbookMetaBlock = {
      id: createId('meta'),
      runbookId: runbook.id,
      blockTypeSlug: def.slug,
      title: def.name,
      sortOrder: runbook.metaBlocks.length,
      payload: clonePayloadWithFreshIds(def.defaultPayload),
      rules: structuredClone(def.defaultRules),
      attachments: [],
    };
    await onUpdateRunbook({ metaBlocks: [...runbook.metaBlocks, newBlock] });
    setAddingMeta(false);
  };

  const handleDeleteMetaBlock = async (blockId: string) => {
    await onUpdateRunbook({
      metaBlocks: runbook.metaBlocks.filter((m) => m.id !== blockId),
    });
  };

  const suggestedTemplates = templates.filter(
    (t) =>
      t.id !== runbook.id &&
      t.templateCategory.toLowerCase() === runbook.templateCategory.toLowerCase()
  );
  const otherTemplates = templates.filter(
    (t) => t.id !== runbook.id && !suggestedTemplates.some((st) => st.id === t.id)
  );

  const filterTags = Array.from(
    new Set([
      ...availableTags,
      ...runbook.sections.flatMap((s) => s.tracks.map((t) => t.tag ?? t.label)),
    ])
  ).filter(Boolean);

  const personalTplList = personalTemplates.filter((t) => t.id !== runbook.id);

  // Ermittle geerbtes Budget (aus aktivem Drilldown oder aus usedIn-Verknüpfungen)
  const activeParentCrumb =
    breadcrumbStack.length > 0 ? breadcrumbStack[breadcrumbStack.length - 1] : null;
  const primaryUsage = runbook.usedIn && runbook.usedIn.length > 0 ? runbook.usedIn[0] : null;
  const effectiveBudgetMinutes =
    activeParentCrumb?.budgetMinutes ?? primaryUsage?.budgetMinutes ?? null;
  const effectiveParentTitle = activeParentCrumb?.title ?? primaryUsage?.parentTitle ?? null;
  const overBudgetMinutes =
    effectiveBudgetMinutes !== null
      ? Math.max(0, schedule.totalDurationMinutes - effectiveBudgetMinutes)
      : 0;
  const delegatedOwnerName = runbook.delegatedToUserUuid
    ? memberNamesByUuid[runbook.delegatedToUserUuid] ?? runbook.delegatedToUserUuid
    : null;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[248px_1fr] gap-6 items-start">
      {/* Linke Sidebar (wie im Mockup: Perspektiven, Gruppen-Filter, Vorlagen & PDF) */}
      <aside className="space-y-4 sl-rb-no-print lg:sticky lg:top-4">
        <div className="sl-rb-surface p-4 space-y-3">
          <div className="flex items-center gap-2 text-xs font-semibold text-sl-heading">
            <Filter className="w-3.5 h-3.5 text-sl-muted" />
            <span>Ansichten &amp; Filter</span>
          </div>

          <div className="space-y-1">
            {(
              [
                {
                  id: 'all',
                  label: 'Ablauf & Timeline',
                  count: runbook.slots.length,
                  active: filter.kind === 'all',
                  onClick: () => setFilter({ kind: 'all' }),
                },
                {
                  id: 'mine_responsible',
                  label: 'Nur meine Slots',
                  count: runbook.slots.filter((s) => isResponsibleForBlock(s.rules, actor)).length,
                  active: filter.kind === 'mine_responsible',
                  onClick: () => setFilter({ kind: 'mine_responsible' }),
                },
                {
                  id: 'mine_editable',
                  label: 'Mein Schreibrecht',
                  count: runbook.slots.filter((s) => canEditBlock(s.rules, runbook, actor)).length,
                  active: filter.kind === 'mine_editable',
                  onClick: () => setFilter({ kind: 'mine_editable' }),
                },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={item.onClick}
                className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-md text-xs font-medium sl-rb-transition ${
                  item.active
                    ? 'bg-sl-accent text-white'
                    : 'text-sl-text hover:bg-sl-surface-2'
                }`}
              >
                <span className="truncate">{item.label}</span>
                <span
                  className={`sl-rb-mono text-[11px] ${
                    item.active ? 'text-white/90' : 'text-sl-muted'
                  }`}
                >
                  {item.count}
                </span>
              </button>
            ))}
          </div>

          {filterTags.length > 0 && (
            <div className="pt-2.5 border-t border-sl-border space-y-1">
              <div className="text-[11px] font-medium text-sl-muted mb-1">
                Gruppen &amp; Tracks
              </div>
              {filterTags.map((tag) => {
                const active = filter.kind === 'tag' && filter.tag === tag;
                const tagStat = attendance.available ? attendance.byTag[tag] : undefined;
                return (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => setFilter({ kind: 'tag', tag })}
                    className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-md text-xs sl-rb-transition ${
                      active
                        ? 'bg-sl-accent text-white font-medium'
                        : 'text-sl-text hover:bg-sl-surface-2'
                    }`}
                  >
                    <span className="truncate">{tag}</span>
                    {tagStat && (
                      <span
                        className={`sl-rb-mono text-[11px] ${
                          active ? 'text-white/90' : 'text-sl-muted'
                        }`}
                      >
                        {tagStat.accepted}/{tagStat.total}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Vorlagen & Export-Aktionen */}
        <div className="sl-rb-surface p-4 space-y-3">
          <div className="flex items-center gap-2 text-xs font-semibold text-sl-heading">
            <LayoutTemplate className="w-3.5 h-3.5 text-sl-muted" />
            <span>Vorlagen &amp; PDF</span>
          </div>

          {onOpenExportConfigurator && (
            <button
              type="button"
              onClick={onOpenExportConfigurator}
              className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-sl-border bg-sl-surface text-sl-heading hover:border-sl-accent whitespace-nowrap shrink-0"
            >
              <Printer className="w-3.5 h-3.5 text-sl-muted" />
              Drucken &amp; Export (Ebenen)
            </button>
          )}

          {manager && runbook.kind !== 'template' && (
            <button
              type="button"
              disabled={savingTpl}
              onClick={async () => {
                setSavingTpl(true);
                try {
                  await onSaveAsTemplate(`${runbook.title} (Vorlage)`);
                } finally {
                  setSavingTpl(false);
                }
              }}
              className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-sl-border bg-sl-surface-2 text-sl-heading hover:bg-sl-canvas whitespace-nowrap shrink-0"
            >
              <BookmarkPlus className="w-3.5 h-3.5" />
              {savingTpl ? 'Speichert …' : 'Als Vorlage speichern'}
            </button>
          )}

          {manager &&
            (suggestedTemplates.length > 0 ||
              otherTemplates.length > 0 ||
              personalTplList.length > 0) && (
              <div className="space-y-2.5 pt-1">
                {suggestedTemplates.length > 0 && (
                  <div className="space-y-1">
                    <div className="text-[11px] text-sl-muted">
                      Passend zu „{runbook.templateCategory}“
                    </div>
                    {suggestedTemplates.map((tpl) => (
                      <button
                        key={tpl.id}
                        type="button"
                        onClick={() => void onApplyTemplate(tpl.id)}
                        className="w-full text-left px-2.5 py-1.5 rounded border border-sl-border bg-sl-canvas hover:border-sl-accent text-xs text-sl-heading truncate"
                        title={`Vorlage „${tpl.title}“ laden`}
                      >
                        {tpl.title}
                      </button>
                    ))}
                  </div>
                )}

                {otherTemplates.length > 0 && (
                  <div className="space-y-1">
                    <div className="text-[11px] text-sl-muted">Weitere Vorlagen</div>
                    {otherTemplates.slice(0, 4).map((tpl) => (
                      <button
                        key={tpl.id}
                        type="button"
                        onClick={() => void onApplyTemplate(tpl.id)}
                        className="w-full text-left px-2.5 py-1.5 rounded border border-sl-border bg-sl-canvas hover:border-sl-accent text-xs text-sl-text truncate"
                      >
                        {tpl.title}
                      </button>
                    ))}
                  </div>
                )}

                {personalTplList.length > 0 && (
                  <div className="space-y-1 pt-2 border-t border-sl-border/70">
                    <div className="text-[11px] text-sl-muted flex items-center gap-1">
                      <Lock className="w-3 h-3 shrink-0" />
                      <span>Aus meinem Bereich</span>
                    </div>
                    {personalTplList.slice(0, 4).map((tpl) => (
                      <button
                        key={tpl.id}
                        type="button"
                        onClick={() => void onApplyTemplate(tpl.id)}
                        className="w-full text-left px-2.5 py-1.5 rounded border border-sl-border bg-sl-canvas hover:border-sl-accent text-xs text-sl-text truncate"
                        title={`Private Vorlage „${tpl.title}“ anwenden`}
                      >
                        {tpl.title}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
        </div>
      </aside>

      {/* Rechte Hauptfläche */}
      <div className="space-y-6 min-w-0 max-w-[1140px]">
        {/* Breadcrumb-Navigation bei Unter-Runbooks */}
        {breadcrumbStack.length > 0 && (
          <nav
            aria-label="Runbook-Ebenen"
            className="flex flex-wrap items-center gap-1.5 px-3.5 py-2 rounded-lg border border-sl-border bg-sl-surface text-xs sl-rb-no-print"
          >
            <Layers className="w-3.5 h-3.5 text-sl-accent shrink-0 mr-1" />
            {breadcrumbStack.map((crumb, idx) => (
              <span key={`${crumb.id}-${idx}`} className="inline-flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => onNavigateBreadcrumb(idx)}
                  className="text-sl-muted hover:text-sl-accent hover:underline font-medium"
                >
                  {crumb.title}
                </button>
                <ChevronRight className="w-3.5 h-3.5 text-sl-muted shrink-0" />
              </span>
            ))}
            <span className="font-semibold text-sl-heading truncate">{runbook.title}</span>
            <span className="ml-auto text-[11px] sl-rb-mono text-sl-muted">
              Ebene {currentDepth} / 2
            </span>
          </nav>
        )}

        {/* Zeitbudget- & Verwendungs-Banner bei Unter-Runbooks / verknüpften Entwürfen */}
        {(effectiveParentTitle || delegatedOwnerName) && (
          <div
            className={`px-4 py-2.5 rounded-lg border text-xs flex flex-wrap items-center justify-between gap-2 ${
              overBudgetMinutes > 0
                ? 'border-amber-500/45 bg-amber-500/10 text-amber-800 dark:text-amber-300'
                : 'border-sl-border bg-sl-surface-2/70 text-sl-text'
            }`}
          >
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
              {overBudgetMinutes > 0 ? (
                <AlertTriangle className="w-4 h-4 shrink-0" />
              ) : (
                <UserCheck className="w-4 h-4 text-sl-accent shrink-0" />
              )}
              {effectiveParentTitle && (
                <span>
                  Eingebunden in <strong className="text-sl-heading">{effectiveParentTitle}</strong>
                </span>
              )}
              {delegatedOwnerName && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>
                    Verwaltet von <strong className="text-sl-heading">{delegatedOwnerName}</strong>
                  </span>
                </>
              )}
              {runbook.usedIn && runbook.usedIn.length > 1 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>Insgesamt in {runbook.usedIn.length} Plänen live verknüpft</span>
                </>
              )}
            </div>

            {effectiveBudgetMinutes !== null && (
              <div className="sl-rb-mono font-medium">
                {overBudgetMinutes > 0 ? (
                  <span>
                    +{overBudgetMinutes} Min über Budget ({schedule.totalDurationMinutes} /{' '}
                    {effectiveBudgetMinutes} Min)
                  </span>
                ) : (
                  <span>
                    Budget: {schedule.totalDurationMinutes} / {effectiveBudgetMinutes} Min
                  </span>
                )}
              </div>
            )}
          </div>
        )}

        {/* Dokument-Kopf */}
        <header className="sl-rb-surface p-5 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-1 flex-1 min-w-[240px]">
              <div className="flex flex-wrap items-center gap-2 text-xs text-sl-muted">
                <span>
                  {runbook.kind === 'template'
                    ? 'Vorlage'
                    : runbook.parentRunbookId
                      ? 'Unter-Runbook'
                      : runbook.eventUri
                        ? 'Termin-Runbook'
                        : 'Entwurf'}
                </span>
                <span aria-hidden="true">·</span>
                <span>{runbook.templateCategory}</span>
                {runbook.eventSnapshot ? (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="inline-flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() =>
                          runbook.eventUri && ctx.navigateToUri?.(runbook.eventUri)
                        }
                        className="inline-flex items-center gap-1 text-sl-accent hover:underline"
                      >
                        <Calendar className="w-3 h-3" />
                        {runbook.eventSnapshot.title}
                      </button>
                      {manager && runbook.kind !== 'template' && (
                        <button
                          type="button"
                          onClick={() =>
                            void onUpdateRunbook({ eventUri: null, eventSnapshot: null })
                          }
                          className="p-0.5 text-sl-muted hover:text-sl-heading"
                          title="Termin-Verknüpfung lösen"
                          aria-label="Termin-Verknüpfung lösen"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      )}
                    </span>
                  </>
                ) : (
                  manager &&
                  runbook.kind !== 'template' &&
                  !runbook.parentRunbookId &&
                  ctx.openEntityPicker && (
                    <>
                      <span aria-hidden="true">·</span>
                      <button
                        type="button"
                        onClick={() =>
                          ctx.openEntityPicker?.({
                            allowedKinds: ['item'],
                            allowedTypes: ['event'],
                            defaultDisplayMode: 'chip',
                            spaceId: ctx.space?.id ?? null,
                            title: 'Kalender-Termin verknüpfen (für Teilnahme-Kopfzahlen)',
                            onSelect: (sel) => {
                              void onUpdateRunbook({
                                eventUri: sel.uri,
                                eventSnapshot: {
                                  eventUri: sel.uri,
                                  eventId: sel.id,
                                  title: sel.title,
                                },
                              });
                            },
                          })
                        }
                        className="inline-flex items-center gap-1 text-sl-muted hover:text-sl-accent"
                      >
                        <Calendar className="w-3 h-3" />
                        Termin verknüpfen
                      </button>
                    </>
                  )
                )}
              </div>

              {manager ? (
                <input
                  type="text"
                  value={runbook.title}
                  onChange={(e) => void onUpdateRunbook({ title: e.target.value })}
                  className="w-full bg-transparent sl-rb-display text-2xl font-semibold tracking-tight text-sl-heading focus:outline-none focus:underline"
                  aria-label="Runbook-Titel"
                />
              ) : (
                <h1 className="sl-rb-display text-2xl font-semibold tracking-tight text-sl-heading">
                  {runbook.title}
                </h1>
              )}

              {manager ? (
                <input
                  type="text"
                  value={runbook.subtitle}
                  onChange={(e) => void onUpdateRunbook({ subtitle: e.target.value })}
                  placeholder="Untertitel oder kurzer Ablauf-Kontext …"
                  className="w-full bg-transparent text-sm text-sl-muted focus:outline-none focus:text-sl-text"
                />
              ) : (
                runbook.subtitle && <p className="text-sm text-sl-muted">{runbook.subtitle}</p>
              )}
            </div>

            {/* Start- & Ziel-Endzeit + Status */}
            <div className="flex flex-wrap items-center gap-3 text-xs">
              <label className="flex items-center gap-1.5 text-sl-muted">
                <span>Start</span>
                {manager ? (
                  <input
                    type="time"
                    value={runbook.startTime}
                    onChange={(e) =>
                      e.target.value && void onUpdateRunbook({ startTime: e.target.value })
                    }
                    className="px-2 py-1 sl-rb-mono rounded border border-sl-border bg-sl-canvas text-sl-heading"
                  />
                ) : (
                  <span className="sl-rb-mono font-semibold text-sl-heading">
                    {runbook.startTime}
                  </span>
                )}
              </label>

              <label className="flex items-center gap-1.5 text-sl-muted">
                <span>Ende-Anker</span>
                {manager ? (
                  <input
                    type="time"
                    value={runbook.endTime ?? ''}
                    onChange={(e) =>
                      void onUpdateRunbook({ endTime: e.target.value || null })
                    }
                    className="px-2 py-1 sl-rb-mono rounded border border-sl-border bg-sl-canvas text-sl-heading"
                  />
                ) : (
                  <span className="sl-rb-mono font-semibold text-sl-heading">
                    {runbook.endTime ?? 'Offen'}
                  </span>
                )}
              </label>

              {manager && runbook.kind !== 'template' && (
                <button
                  type="button"
                  onClick={() =>
                    void onUpdateRunbook({
                      status: runbook.status === 'published' ? 'draft' : 'published',
                    })
                  }
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border font-medium whitespace-nowrap shrink-0 sl-rb-transition ${
                    runbook.status === 'published'
                      ? 'border-sl-border bg-sl-surface-2 text-sl-heading'
                      : 'border-sl-accent bg-sl-accent text-white'
                  }`}
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  {runbook.status === 'published' ? 'Freigegeben' : 'Freigeben'}
                </button>
              )}
            </div>
          </div>

          {/* Optionale, lose gekoppelte Attendance-Kopfzeile */}
          {attendance.available && (
            <div className="pt-3 border-t border-sl-border flex flex-wrap items-center justify-between gap-2 text-xs text-sl-muted">
              <div className="flex items-center gap-2">
                <Users className="w-3.5 h-3.5 text-sl-muted" />
                <span className="font-medium text-sl-heading">Erwartete Teilnahme:</span>
                <span className="sl-rb-mono text-sl-heading font-semibold">
                  {attendance.acceptedCount} zugesagt
                </span>
                <span aria-hidden="true">·</span>
                <span className="sl-rb-mono">{attendance.maybeCount} unsicher</span>
                <span aria-hidden="true">·</span>
                <span className="sl-rb-mono">{attendance.declinedCount} abgesagt</span>
                <span aria-hidden="true">·</span>
                <span className="sl-rb-mono">{attendance.openCount} offen</span>
              </div>
              {Object.keys(attendance.byTag).length > 0 && (
                <div className="flex flex-wrap items-center gap-2 sl-rb-mono">
                  {Object.entries(attendance.byTag).map(([tag, stat], i) => (
                    <span key={tag}>
                      {i > 0 && <span className="mr-2 text-sl-border">·</span>}
                      {tag} {stat.accepted}/{stat.total}
                    </span>
                  ))}
                </div>
              )}
            </div>
          )}
        </header>

        {/* Bereich A: Kontext & Meta-Blöcke (3-Spalten-Raster wie im Mockup) */}
        <section className="space-y-3.5">
          <div className="flex items-center justify-between gap-3">
            <h2 className="sl-rb-display text-base font-semibold text-sl-heading">
              Kontext &amp; Meta-Blöcke
            </h2>
            {manager && (
              <button
                type="button"
                onClick={() => setAddingMeta((v) => !v)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-sl-border bg-sl-surface text-sl-heading hover:bg-sl-surface-2 whitespace-nowrap shrink-0 sl-rb-no-print"
              >
                <Plus className="w-3.5 h-3.5" />
                Info-Block
              </button>
            )}
          </div>

          {addingMeta && manager && (
            <div className="p-3.5 rounded-lg border border-sl-border bg-sl-surface-2 flex flex-wrap items-center gap-2 sl-rb-no-print">
              <span className="text-xs text-sl-muted mr-1">Baustein wählen:</span>
              {metaBlockDefs.map((def) => (
                <button
                  key={def.slug}
                  type="button"
                  onClick={() => void handleAddMetaBlock(def)}
                  className="px-2.5 py-1 text-xs font-medium rounded border border-sl-border bg-sl-surface text-sl-heading hover:border-sl-accent whitespace-nowrap shrink-0"
                >
                  {def.name}
                </button>
              ))}
              <button
                type="button"
                onClick={() => setAddingMeta(false)}
                className="text-xs text-sl-muted hover:text-sl-heading ml-auto"
              >
                Abbrechen
              </button>
            </div>
          )}

          {visibleMetaBlocks.length === 0 ? (
            <div className="p-5 rounded-lg border border-dashed border-sl-border text-xs text-sl-muted text-center">
              Keine Meta-Blöcke für die aktive Perspektive sichtbar.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 items-stretch">
              {visibleMetaBlocks.map((block) => {
                const def = resolveBlockDefinition(block.blockTypeSlug, allBlockDefs);
                const editableContent = canEditBlock(block.rules, runbook, actor);
                return (
                  <BlockContentCard
                    key={block.id}
                    ctx={ctx}
                    definition={def}
                    title={block.title}
                    payload={block.payload}
                    rules={block.rules}
                    attachments={block.attachments}
                    canEditContent={editableContent}
                    canEditRules={manager}
                    availableTags={availableTags}
                    availableMembers={availableMembers}
                    availableTrackLabels={allTrackLabels}
                    memberNamesByUuid={memberNamesByUuid}
                    compact
                    onChangeTitle={(nextTitle) =>
                      void onPatchMetaBlock(block.id, { title: nextTitle })
                    }
                    onChangePayload={(nextPayload: BlockPayload) =>
                      void onPatchMetaBlock(block.id, { payload: nextPayload })
                    }
                    onChangeRules={(nextRules: BlockRuleSet) =>
                      void onPatchMetaBlock(block.id, { rules: nextRules })
                    }
                    onAddAttachment={(att: BlockAttachment) =>
                      void onPatchMetaBlock(block.id, {
                        attachments: [...block.attachments, att],
                      })
                    }
                    onRemoveAttachment={(attId: string) =>
                      void onPatchMetaBlock(block.id, {
                        attachments: block.attachments.filter((a) => a.id !== attId),
                      })
                    }
                    onSaveAsBlockTemplate={
                      manager
                        ? () =>
                            onOpenBlockDesignerFromExisting({
                              name: block.title,
                              placement: 'meta',
                              visual: def.visual,
                              fields: def.fields,
                              defaultPayload: block.payload,
                              defaultRules: block.rules,
                            })
                        : undefined
                    }
                    onDelete={manager ? () => void handleDeleteMetaBlock(block.id) : undefined}
                  />
                );
              })}
            </div>
          )}
        </section>

        {/* Bereich B: Timeline mit Mockup-Zeitzeilen, parallelen Tracks & Unter-Runbooks */}
        <TimelineView
          ctx={ctx}
          runbook={runbook}
          schedule={schedule}
          actor={actor}
          currentDepth={currentDepth}
          allBlockDefs={allBlockDefs}
          templates={templates}
          personalTemplates={personalTemplates}
          drafts={drafts}
          personalDrafts={personalDrafts}
          visibleSlotIds={visibleSlotIds}
          attendance={attendance}
          availableTags={availableTags}
          availableMembers={availableMembers}
          memberNamesByUuid={memberNamesByUuid}
          onUpdateStructure={onUpdateRunbook}
          onPatchSlot={onPatchSlot}
          onAddCoupling={onAddCoupling}
          onRemoveCoupling={onRemoveCoupling}
          onAttachSubRunbook={onAttachSubRunbook}
          onDetachSubRunbook={onDetachSubRunbook}
          onOpenSubRunbook={onOpenSubRunbook}
          onSaveSlotAsBlockTemplate={(slot: TimelineSlot) => {
            const def = resolveBlockDefinition(slot.blockTypeSlug, allBlockDefs);
            onOpenBlockDesignerFromExisting({
              name: slot.title,
              placement: 'timeline',
              visual: def.visual,
              fields: def.fields,
              defaultDurationMode: slot.durationMode,
              defaultDurationMinutes: slot.durationMinutes,
              defaultPayload: slot.payload,
              defaultRules: slot.rules,
            });
          }}
        />
      </div>
    </div>
  );
}

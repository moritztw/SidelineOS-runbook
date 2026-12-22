import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRightLeft,
  Calendar,
  FilePlus2,
  FolderInput,
  Layers,
  LayoutTemplate,
  Link2,
  Lock,
  Plus,
  Search,
  Trash2,
  UserCheck,
  X,
} from 'lucide-react';
import {
  definierePlugin,
  type PluginAnsichtProps,
  type PluginManifest,
} from '@sidelineos/plugin-sdk';
import manifestJson from '../../plugin.json';
import { listAllBlockDefinitions } from '../domain/blocks';
import { computeRunbookSchedule } from '../domain/timing';
import type {
  BlockDefinition,
  CouplingMode,
  ExportLevelSelection,
  PersonalLibraryData,
  RunbookHierarchyNode,
  RunbookKind,
  RunbookRecord,
  SubRunbookSlotSummary,
  TimelineSlot,
  TransferItemType,
} from '../domain/types';
import { runbookApi } from './api';
import { BlockDesignerModal } from './components/BlockDesignerModal';
import { renderBlockIcon, type AvailableMemberOption } from './components/BlockRenderer';
import { ImportExportMenu } from './components/ImportExportMenu';
import { PrintHierarchyView } from './components/PrintHierarchyView';
import { RunbookEditor, type BreadcrumbEntry } from './components/RunbookEditor';
import { RunbookEntityEmbed } from './components/RunbookEntityEmbed';
import type { SubRunbookAttachPayload } from './components/SubRunbookModal';

const DEFAULT_TAGS = ['Offense', 'Defense', 'Linemen', 'Special Teams', 'Athletik', 'Betreuer'];

const DEFAULT_MEMBERS: AvailableMemberOption[] = [
  { uuid: 'user-hc', name: 'Coach Weber (HC)', role: 'SPACE_ADMIN', tags: ['Offense', 'Defense'] },
  { uuid: 'user-oc', name: 'Coach Klein (OC)', role: 'STAFF', tags: ['Offense'] },
  { uuid: 'user-dc', name: 'Coach Brandt (DC)', role: 'STAFF', tags: ['Defense'] },
  { uuid: 'user-ol', name: 'Coach Berger (OL/DL)', role: 'STAFF', tags: ['Linemen'] },
  { uuid: 'user-player', name: 'Lukas Meyer (#12)', role: 'MEMBER', tags: ['Offense'] },
];

const EMPTY_PERSONAL_LIBRARY: PersonalLibraryData = {
  templates: [],
  drafts: [],
  blockDefinitions: [],
};

interface TransferDialogState {
  itemType: TransferItemType;
  sourceId: string;
  label: string;
}

function extractAvailableTags(ctx: PluginAnsichtProps['ctx'], runbooks: RunbookRecord[]): string[] {
  const set = new Set<string>([...DEFAULT_TAGS, ...(ctx.userTags ?? [])]);
  for (const rb of runbooks) {
    for (const sec of rb.sections) {
      for (const tr of sec.tracks) {
        if (tr.tag) set.add(tr.tag);
      }
    }
  }
  return Array.from(set);
}

function buildMemberLookup(ctx: PluginAnsichtProps['ctx']): {
  members: AvailableMemberOption[];
  namesByUuid: Record<string, string>;
} {
  const members = [...DEFAULT_MEMBERS];
  if (!members.some((m) => m.uuid === ctx.user.uuid)) {
    members.unshift({
      uuid: ctx.user.uuid,
      name: ctx.user.vollerName,
      role: ctx.effectiveRole ?? 'MEMBER',
      tags: ctx.userTags ?? [],
    });
  }
  const namesByUuid: Record<string, string> = {};
  for (const m of members) namesByUuid[m.uuid] = m.name;
  return { members, namesByUuid };
}

function RunbookMainView({ ctx }: PluginAnsichtProps) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [runbooks, setRunbooks] = useState<RunbookRecord[]>([]);
  const [customBlockDefs, setCustomBlockDefs] = useState<BlockDefinition[]>([]);
  const [personalLibrary, setPersonalLibrary] =
    useState<PersonalLibraryData>(EMPTY_PERSONAL_LIBRARY);
  const [selectedRunbookId, setSelectedRunbookId] = useState<string | null>(null);
  const [activeRunbookOverride, setActiveRunbookOverride] = useState<RunbookRecord | null>(null);
  const [breadcrumbStack, setBreadcrumbStack] = useState<BreadcrumbEntry[]>([]);
  const [selectedBlockDef, setSelectedBlockDef] = useState<BlockDefinition | null>(null);
  const [designerDraft, setDesignerDraft] = useState<Partial<BlockDefinition> | null | undefined>(
    undefined
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [listFilter, setListFilter] = useState<
    'all' | 'delegated' | 'with_event' | 'in_use' | 'unlinked'
  >('all');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [transferDialog, setTransferDialog] = useState<TransferDialogState | null>(null);
  const [transferTargetSpaceId, setTransferTargetSpaceId] = useState<string>('');
  const [transferBusy, setTransferBusy] = useState(false);
  const [quickCreateTitle, setQuickCreateTitle] = useState('');
  const [exportConfiguratorOpen, setExportConfiguratorOpen] = useState(false);
  const [printPayload, setPrintPayload] = useState<{
    tree: RunbookHierarchyNode;
    selection: ExportLevelSelection;
  } | null>(null);

  useEffect(() => {
    const clearPrint = () => setPrintPayload(null);
    window.addEventListener('afterprint', clearPrint);
    return () => window.removeEventListener('afterprint', clearPrint);
  }, []);

  const isSpaceScope = ctx.activeScope.type === 'space';
  const canPublishToCurrentSpace =
    isSpaceScope &&
    !ctx.isReadOnly &&
    (ctx.effectiveRole === 'SPACE_ADMIN' || ctx.effectiveRole === 'STAFF');

  const eligibleTargetSpaces = useMemo(
    () =>
      (ctx.memberSpaces ?? []).filter(
        (s) =>
          s.status === 'ACTIVE' &&
          (s.effectiveRole === 'SPACE_ADMIN' || s.effectiveRole === 'STAFF')
      ),
    [ctx.memberSpaces]
  );

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await runbookApi.bootstrap(ctx);
      setRunbooks(Array.isArray(data.runbooks) ? data.runbooks : []);
      setCustomBlockDefs(Array.isArray(data.blockDefinitions) ? data.blockDefinitions : []);
      setPersonalLibrary(
        data.personalLibrary
          ? {
              templates: Array.isArray(data.personalLibrary.templates)
                ? data.personalLibrary.templates
                : [],
              drafts: Array.isArray(data.personalLibrary.drafts) ? data.personalLibrary.drafts : [],
              blockDefinitions: Array.isArray(data.personalLibrary.blockDefinitions)
                ? data.personalLibrary.blockDefinitions
                : [],
            }
          : EMPTY_PERSONAL_LIBRARY
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Runbooks konnten nicht geladen werden.');
    } finally {
      setLoading(false);
    }
  }, [ctx]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  // Synchronisiere Deep-Links (`/plan/:id`, `new`) mit `ctx.activeView`
  useEffect(() => {
    const view = ctx.activeView.replace(/^\/+/, '');
    const match = /^plan\/([a-zA-Z0-9._-]+)$/.exec(view);
    if (match) {
      setSelectedRunbookId(match[1]);
    } else if (
      view === '' ||
      view === 'drafts' ||
      view === 'templates' ||
      view === 'blocks' ||
      view === 'new'
    ) {
      setSelectedRunbookId(null);
      setActiveRunbookOverride(null);
      setBreadcrumbStack([]);
    }
  }, [ctx.activeView]);

  const showNotice = useCallback((msg: string) => {
    setNotice(msg);
    setTimeout(() => {
      setNotice((curr) => (curr === msg ? null : curr));
    }, 3800);
  }, []);

  // Space-Bausteine + eigene private Bausteine (Space gewinnt bei identischem Slug)
  const mergedCustomBlockDefs = useMemo(() => {
    const bySlug = new Map<string, BlockDefinition>();
    for (const def of customBlockDefs) bySlug.set(def.slug, def);
    if (isSpaceScope) {
      for (const pdef of personalLibrary.blockDefinitions) {
        if (!bySlug.has(pdef.slug)) bySlug.set(pdef.slug, pdef);
      }
    }
    return Array.from(bySlug.values());
  }, [customBlockDefs, personalLibrary.blockDefinitions, isSpaceScope]);

  const allBlockDefs = useMemo(
    () => listAllBlockDefinitions(mergedCustomBlockDefs),
    [mergedCustomBlockDefs]
  );

  const availableTags = useMemo(() => extractAvailableTags(ctx, runbooks), [ctx, runbooks]);
  const { members: availableMembers, namesByUuid: memberNamesByUuid } = useMemo(
    () => buildMemberLookup(ctx),
    [ctx]
  );

  const activeRunbook = useMemo(() => {
    if (!selectedRunbookId) return null;
    if (activeRunbookOverride && activeRunbookOverride.id === selectedRunbookId) {
      return activeRunbookOverride;
    }
    return runbooks.find((r) => r.id === selectedRunbookId) ?? null;
  }, [runbooks, selectedRunbookId, activeRunbookOverride]);

  const templates = useMemo(() => runbooks.filter((r) => r.kind === 'template'), [runbooks]);
  const spaceDrafts = useMemo(() => runbooks.filter((r) => r.kind === 'draft'), [runbooks]);

  const activeTab = useMemo<'overview' | 'drafts' | 'templates' | 'blocks' | 'new'>(() => {
    const v = ctx.activeView.replace(/^\/+/, '');
    if (v === 'drafts') return 'drafts';
    if (v === 'templates') return 'templates';
    if (v === 'blocks') return 'blocks';
    if (v === 'new') return 'new';
    return 'overview';
  }, [ctx.activeView]);

  const isDelegatedToCurrentUser = useCallback(
    (rb: RunbookRecord) =>
      rb.delegatedToUserUuid === ctx.user.uuid ||
      Boolean(rb.parentRunbookId && rb.scopeType === 'user' && rb.scopeId === ctx.user.uuid),
    [ctx.user.uuid]
  );

  const filteredList = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return runbooks.filter((rb) => {
      if (activeTab === 'drafts' && rb.kind !== 'draft') return false;
      if (activeTab === 'templates' && rb.kind !== 'template') return false;
      if (activeTab === 'overview' && rb.kind === 'template') return false;

      if (activeTab === 'overview' || activeTab === 'drafts') {
        const usedCount = rb.usedIn?.length ?? 0;
        if (listFilter === 'delegated' && !isDelegatedToCurrentUser(rb)) return false;
        if (listFilter === 'with_event' && !rb.eventUri) return false;
        if (listFilter === 'in_use' && usedCount === 0 && !rb.parentRunbookId) return false;
        if (listFilter === 'unlinked' && (Boolean(rb.eventUri) || usedCount > 0 || Boolean(rb.parentRunbookId))) {
          return false;
        }
      }

      if (!q) return true;
      return (
        rb.title.toLowerCase().includes(q) ||
        rb.subtitle.toLowerCase().includes(q) ||
        rb.templateCategory.toLowerCase().includes(q)
      );
    });
  }, [runbooks, activeTab, searchQuery, listFilter, isDelegatedToCurrentUser]);

  const filteredPersonalTemplates = useMemo(() => {
    if (!isSpaceScope) return [];
    const q = searchQuery.trim().toLowerCase();
    return personalLibrary.templates.filter(
      (rb) =>
        !q ||
        rb.title.toLowerCase().includes(q) ||
        rb.subtitle.toLowerCase().includes(q) ||
        rb.templateCategory.toLowerCase().includes(q)
    );
  }, [isSpaceScope, personalLibrary.templates, searchQuery]);

  const filteredPersonalDrafts = useMemo(() => {
    if (!isSpaceScope) return [];
    const q = searchQuery.trim().toLowerCase();
    return personalLibrary.drafts.filter(
      (rb) =>
        !q ||
        rb.title.toLowerCase().includes(q) ||
        rb.subtitle.toLowerCase().includes(q) ||
        rb.templateCategory.toLowerCase().includes(q)
    );
  }, [isSpaceScope, personalLibrary.drafts, searchQuery]);

  const replaceRunbookInState = (updated: RunbookRecord) => {
    setRunbooks((prev) =>
      prev.some((r) => r.id === updated.id)
        ? prev.map((r) => (r.id === updated.id ? updated : r))
        : prev
    );
    setActiveRunbookOverride((curr) => (curr && curr.id === updated.id ? updated : curr));
  };

  const handleOpenSubRunbook = async (slot: TimelineSlot, summary?: SubRunbookSlotSummary) => {
    if (!activeRunbook || !slot.subRunbook) return;
    const childId = slot.subRunbook.runbookId;
    const parentSchedule = computeRunbookSchedule(activeRunbook);
    const slotTiming = parentSchedule.bySlotId[slot.id];

    try {
      const res = await runbookApi.getRunbook(ctx, childId);
      setBreadcrumbStack((prev) => [
        ...prev,
        {
          id: activeRunbook.id,
          title: activeRunbook.title,
          slotId: slot.id,
          slotTitle: slot.title,
          startTime: slotTiming?.startLabel ?? activeRunbook.startTime,
          budgetMinutes:
            summary?.budgetMinutes ??
            slotTiming?.effectiveDurationMinutes ??
            slot.durationMinutes ??
            null,
        },
      ]);
      setActiveRunbookOverride(res.runbook);
      setSelectedRunbookId(res.runbook.id);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unter-Runbook konnte nicht geöffnet werden.'
      );
    }
  };

  const handleNavigateBreadcrumb = async (index: number) => {
    const target = breadcrumbStack[index];
    if (!target) return;
    setBreadcrumbStack((prev) => prev.slice(0, index));
    try {
      const res = await runbookApi.getRunbook(ctx, target.id);
      replaceRunbookInState(res.runbook);
      setActiveRunbookOverride(res.runbook);
      setSelectedRunbookId(res.runbook.id);
      void loadData();
    } catch {
      setActiveRunbookOverride(null);
      setSelectedRunbookId(target.id);
      void loadData();
    }
  };

  const handleAttachSubRunbook = async (slotId: string, payload: SubRunbookAttachPayload) => {
    if (!activeRunbook) return;
    const res = await runbookApi.attachSubRunbook(ctx, activeRunbook.id, slotId, payload);
    replaceRunbookInState(res.runbook);
    void loadData();
    showNotice(
      res.linkMode === 'linked_draft'
        ? `Entwurf „${res.subRunbook.title}“ live verknüpft.`
        : payload.delegatedToUserUuid
          ? `Unter-Runbook „${res.subRunbook.title}“ angelegt und delegiert.`
          : `Unter-Runbook „${res.subRunbook.title}“ angelegt.`
    );
  };

  const handleDetachSubRunbook = async (slotId: string) => {
    if (!activeRunbook) return;
    try {
      const res = await runbookApi.detachSubRunbook(ctx, activeRunbook.id, slotId);
      replaceRunbookInState(res.runbook);
      void loadData();
      showNotice('Verknüpfung zum Unter-Runbook gelöst.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unter-Runbook konnte nicht gelöst werden.');
    }
  };

  const handleCreateRunbook = async (
    kind: RunbookKind,
    opts?: { templateId?: string; draftId?: string; title?: string }
  ) => {
    try {
      const res = await runbookApi.createRunbook(ctx, {
        kind,
        templateId: opts?.templateId,
        draftId: opts?.draftId,
        title:
          opts?.title?.trim() ||
          (kind === 'template'
            ? 'Neue Ablauf-Vorlage'
            : kind === 'draft'
              ? 'Neuer Runbook-Entwurf'
              : 'Neues Event-Runbook'),
      });
      await loadData();
      setSelectedRunbookId(res.runbook.id);
      ctx.navigateToView(`plan/${res.runbook.id}`);
      showNotice(`„${res.runbook.title}“ angelegt.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Anlegen fehlgeschlagen.');
    }
  };

  const handleUpdateRunbook = async (patch: Partial<RunbookRecord>) => {
    if (!activeRunbook) return;
    const optimistic = { ...activeRunbook, ...patch };
    replaceRunbookInState(optimistic);
    try {
      const res = await runbookApi.updateRunbook(ctx, activeRunbook.id, patch);
      replaceRunbookInState(res.runbook);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Speichern fehlgeschlagen.');
      void loadData();
    }
  };

  const handlePatchSlot = async (slotId: string, patch: Record<string, unknown>) => {
    if (!activeRunbook) return;
    try {
      const res = await runbookApi.patchSlot(ctx, activeRunbook.id, slotId, patch);
      replaceRunbookInState(res.runbook);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Slot konnte nicht gespeichert werden.');
    }
  };

  const handlePatchMetaBlock = async (blockId: string, patch: Record<string, unknown>) => {
    if (!activeRunbook) return;
    try {
      const res = await runbookApi.patchMetaBlock(ctx, activeRunbook.id, blockId, patch);
      replaceRunbookInState(res.runbook);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Meta-Block konnte nicht gespeichert werden.');
    }
  };

  const handleAddCoupling = async (payload: {
    targetSlotId: string;
    dependsOnSlotId: string;
    mode: CouplingMode;
    label?: string;
  }) => {
    if (!activeRunbook) return;
    const res = await runbookApi.addCoupling(ctx, activeRunbook.id, payload);
    replaceRunbookInState(res.runbook);
    showNotice('Zeitslots gekoppelt — Startzeit automatisch verhandelt.');
  };

  const handleRemoveCoupling = async (couplingId: string) => {
    if (!activeRunbook) return;
    const res = await runbookApi.removeCoupling(ctx, activeRunbook.id, couplingId);
    replaceRunbookInState(res.runbook);
    showNotice('Koppelung gelöst.');
  };

  const handleSaveAsTemplate = async (title: string) => {
    if (!activeRunbook) return;
    const res = await runbookApi.saveAsTemplate(ctx, activeRunbook.id, {
      title,
      templateCategory: activeRunbook.templateCategory,
    });
    setRunbooks((prev) => [res.runbook, ...prev]);
    showNotice(`Vorlage „${res.runbook.title}“ gespeichert.`);
  };

  const handleApplyTemplate = async (templateId: string) => {
    const tpl =
      templates.find((t) => t.id === templateId) ??
      personalLibrary.templates.find((t) => t.id === templateId);
    if (!tpl || !activeRunbook) return;
    await handleUpdateRunbook({
      metaBlocks: tpl.metaBlocks,
      sections: tpl.sections,
      slots: tpl.slots,
      couplings: tpl.couplings,
    });
    showNotice(`Struktur aus Vorlage „${tpl.title}“ übernommen.`);
  };

  const handleDeleteRunbook = async (id: string) => {
    await runbookApi.deleteRunbook(ctx, id);
    setRunbooks((prev) => prev.filter((r) => r.id !== id));
    if (selectedRunbookId === id) setSelectedRunbookId(null);
    setConfirmDeleteId(null);
    showNotice('Runbook gelöscht.');
  };

  const handleSaveBlockDef = async (def: Partial<BlockDefinition>) => {
    const res = await runbookApi.saveBlockDefinition(ctx, def);
    setCustomBlockDefs((prev) => {
      const idx = prev.findIndex((d) => d.slug === res.blockDefinition.slug);
      if (idx >= 0) {
        const copy = [...prev];
        copy[idx] = res.blockDefinition;
        return copy;
      }
      return [res.blockDefinition, ...prev];
    });
    showNotice(`Baustein „${res.blockDefinition.name}“ gespeichert.`);
  };

  const handleDeleteBlockDef = async (id: string) => {
    await runbookApi.deleteBlockDefinition(ctx, id);
    setCustomBlockDefs((prev) => prev.filter((d) => d.id !== id));
    if (selectedBlockDef?.id === id) setSelectedBlockDef(null);
    showNotice('Baustein entfernt.');
  };

  const handleCopyToPersonal = async (
    itemType: TransferItemType,
    sourceId: string,
    label: string
  ) => {
    try {
      const res = await runbookApi.transferItem(ctx, {
        itemType,
        sourceId,
        targetScopeType: 'user',
      });
      await loadData();
      const copiedCount = res.copiedBlockDefinitions?.length ?? 0;
      const extra =
        copiedCount > 0
          ? ` (inkl. ${copiedCount} Baustein${copiedCount === 1 ? '' : 'e'})`
          : '';
      showNotice(`„${label}“ als Kopie in deinen privaten Bereich übernommen${extra}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Übertragung in den privaten Bereich fehlgeschlagen.');
    }
  };

  const handleCopyToSpace = async (
    itemType: TransferItemType,
    sourceId: string,
    label: string,
    targetSpaceId: string,
    targetSpaceName?: string
  ) => {
    setTransferBusy(true);
    try {
      const res = await runbookApi.transferItem(ctx, {
        itemType,
        sourceId,
        targetScopeType: 'space',
        targetScopeId: targetSpaceId,
      });
      setTransferDialog(null);
      await loadData();
      const copiedCount = res.copiedBlockDefinitions?.length ?? 0;
      const extra =
        copiedCount > 0
          ? ` (inkl. ${copiedCount} Baustein${copiedCount === 1 ? '' : 'e'})`
          : '';
      showNotice(
        `„${label}“ als eigenständige Kopie in „${targetSpaceName ?? 'Space'}“ übertragen${extra}.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Übertragung in den Space fehlgeschlagen.');
    } finally {
      setTransferBusy(false);
    }
  };

  const openTransferToSpaceModal = (itemType: TransferItemType, sourceId: string, label: string) => {
    if (eligibleTargetSpaces.length === 0) return;
    setTransferTargetSpaceId(eligibleTargetSpaces[0].spaceId);
    setTransferDialog({ itemType, sourceId, label });
  };

  const readOnlyNotice = ctx.isReadOnly
    ? ctx.space?.status === 'LOCKED'
      ? 'Bereich gesperrt · Schreibgeschützt'
      : ctx.space?.status === 'ARCHIVED'
        ? 'Archivierter Bereich · Schreibgeschützt'
        : 'Lesemodus · Schreibgeschützt'
    : null;

  return (
    <div
      className={`sl-runbook-scope w-full space-y-6 ${
        printPayload ? 'sl-rb-has-custom-print' : ''
      }`}
    >
      {/* Dedizierte mehrstufige Druckansicht (nur beim Browser-Druck sichtbar) */}
      {printPayload && (
        <PrintHierarchyView
          tree={printPayload.tree}
          selection={printPayload.selection}
          memberNamesByUuid={memberNamesByUuid}
        />
      )}

      {/* Einheitlicher Kopf über alle Ansichten (inkl. Import/Export-Menü) */}
      <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-sl-border sl-rb-no-print">
        <div className="flex items-center gap-3 min-w-0">
          {(activeRunbook || activeTab === 'new') && (
            <button
              type="button"
              onClick={() => {
                setSelectedRunbookId(null);
                setActiveRunbookOverride(null);
                setBreadcrumbStack([]);
                ctx.navigateToView('');
                void loadData();
              }}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border border-sl-border bg-sl-surface text-sl-heading hover:bg-sl-surface-2 whitespace-nowrap shrink-0"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Übersicht
            </button>
          )}
          <div className="min-w-0">
            <h1 className="sl-rb-display text-2xl font-semibold tracking-tight text-sl-heading truncate">
              {activeRunbook
                ? activeRunbook.title
                : activeTab === 'new'
                  ? 'Neues Runbook anlegen'
                  : activeTab === 'blocks'
                    ? 'Block-Baukasten'
                    : activeTab === 'templates'
                      ? 'Runbook-Vorlagen'
                      : activeTab === 'drafts'
                        ? 'Entwürfe'
                        : 'Event-Runbooks'}
            </h1>
            <p className="text-xs text-sl-muted mt-0.5">
              {isSpaceScope && ctx.space ? ctx.space.name : 'Mein Bereich'}
              {readOnlyNotice && ` · ${readOnlyNotice}`}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!activeRunbook && activeTab !== 'new' && (
            <div className="flex items-center gap-1 p-0.5 rounded-lg bg-sl-surface-2 border border-sl-border">
              {(
                [
                  { id: 'overview', route: '', label: 'Runbooks' },
                  { id: 'drafts', route: 'drafts', label: 'Entwürfe' },
                  { id: 'templates', route: 'templates', label: 'Vorlagen' },
                  { id: 'blocks', route: 'blocks', label: 'Block-Baukasten' },
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => ctx.navigateToView(t.route)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 sl-rb-transition ${
                    activeTab === t.id
                      ? 'bg-sl-surface text-sl-heading shadow-xs'
                      : 'text-sl-muted hover:text-sl-heading'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
          )}

          <ImportExportMenu
            ctx={ctx}
            activeRunbook={activeRunbook}
            activeBlockDef={activeTab === 'blocks' ? selectedBlockDef : null}
            allRunbooks={runbooks}
            customBlockDefs={customBlockDefs}
            availableTags={availableTags}
            externalConfiguratorOpen={exportConfiguratorOpen}
            onCloseExternalConfigurator={() => setExportConfiguratorOpen(false)}
            onPreparePrintTree={setPrintPayload}
            onImported={loadData}
            onNotice={showNotice}
          />

          {!ctx.isReadOnly && activeTab === 'blocks' && !activeRunbook && (
            <button
              type="button"
              onClick={() => setDesignerDraft(null)}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md bg-sl-accent text-white hover:opacity-90 whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              Neuer Baustein
            </button>
          )}

          {!ctx.isReadOnly && activeTab !== 'blocks' && activeTab !== 'new' && !activeRunbook && (
            <button
              type="button"
              onClick={() =>
                void handleCreateRunbook(activeTab === 'templates' ? 'template' : 'draft')
              }
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md bg-sl-accent text-white hover:opacity-90 whitespace-nowrap shrink-0"
            >
              <FilePlus2 className="w-3.5 h-3.5" />
              {activeTab === 'templates' ? 'Neue Vorlage' : 'Neuer Entwurf'}
            </button>
          )}
        </div>
      </div>

      {/* Feedback-Leisten */}
      {notice && (
        <div className="px-4 py-2.5 rounded-lg border border-sl-border bg-sl-surface-2 text-xs text-sl-heading sl-rb-no-print">
          {notice}
        </div>
      )}
      {error && (
        <div className="px-4 py-2.5 rounded-lg border border-red-500/40 bg-red-500/10 text-xs text-red-600 flex items-center justify-between sl-rb-no-print">
          <span>{error}</span>
          <button type="button" onClick={() => setError(null)} className="underline ml-3">
            Ausblenden
          </button>
        </div>
      )}

      {/* Ladezustand */}
      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {[1, 2, 3].map((i) => (
            <div
              key={i}
              className="h-36 rounded-lg border border-sl-border bg-sl-surface-2/60 animate-pulse"
            />
          ))}
        </div>
      ) : activeRunbook ? (
        /* Editor-Ansicht */
        <div className="sl-rb-screen-editor">
          <RunbookEditor
            ctx={ctx}
            runbook={activeRunbook}
            breadcrumbStack={breadcrumbStack}
            currentDepth={breadcrumbStack.length}
            templates={templates}
            personalTemplates={isSpaceScope ? personalLibrary.templates : []}
            drafts={spaceDrafts}
            personalDrafts={isSpaceScope ? personalLibrary.drafts : []}
            allBlockDefs={allBlockDefs}
            availableTags={availableTags}
            availableMembers={availableMembers}
            memberNamesByUuid={memberNamesByUuid}
            onUpdateRunbook={handleUpdateRunbook}
            onPatchSlot={handlePatchSlot}
            onPatchMetaBlock={handlePatchMetaBlock}
            onAddCoupling={handleAddCoupling}
            onRemoveCoupling={handleRemoveCoupling}
            onSaveAsTemplate={handleSaveAsTemplate}
            onApplyTemplate={handleApplyTemplate}
            onOpenBlockDesignerFromExisting={(draft) => setDesignerDraft(draft)}
            onAttachSubRunbook={handleAttachSubRunbook}
            onDetachSubRunbook={handleDetachSubRunbook}
            onOpenSubRunbook={(slot, summary) => void handleOpenSubRunbook(slot, summary)}
            onNavigateBreadcrumb={(idx) => void handleNavigateBreadcrumb(idx)}
            onOpenExportConfigurator={() => setExportConfiguratorOpen(true)}
          />
        </div>
      ) : activeTab === 'new' ? (
        /* QuickCreate-Ansicht (`quickCreate.routeSegment: "new"`) */
        <div className="sl-rb-surface p-6 space-y-6 max-w-4xl">
          <div className="space-y-2">
            <label className="block text-xs font-medium text-sl-muted">
              Titel des neuen Runbooks (optional)
            </label>
            <input
              type="text"
              value={quickCreateTitle}
              onChange={(e) => setQuickCreateTitle(e.target.value)}
              placeholder="z. B. Donnerstagstraining · Woche 13"
              className="w-full max-w-md px-3 py-2 text-sm rounded-md border border-sl-border bg-sl-canvas text-sl-heading"
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {/* Option 1: Leer starten */}
            <div className="p-4 rounded-lg border border-sl-border bg-sl-canvas flex flex-col justify-between gap-4">
              <div className="space-y-1.5">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-sl-heading">
                  <FilePlus2 className="w-4 h-4 text-sl-accent" />
                  Leer starten
                </div>
                <p className="text-xs text-sl-muted">
                  Erstellt ein frisches Runbook mit Standard-Auftakt im aktuellen Bereich.
                </p>
              </div>
              <button
                type="button"
                disabled={ctx.isReadOnly}
                onClick={() =>
                  void handleCreateRunbook('draft', { title: quickCreateTitle || undefined })
                }
                className="w-full px-3 py-2 text-xs font-medium rounded-md bg-sl-accent text-white hover:opacity-90 disabled:opacity-50"
              >
                Leeres Runbook anlegen
              </button>
            </div>

            {/* Option 2: Aus Space-Vorlage */}
            <div className="p-4 rounded-lg border border-sl-border bg-sl-canvas space-y-2.5">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-sl-heading">
                <LayoutTemplate className="w-4 h-4 text-sl-accent" />
                {isSpaceScope ? 'Aus Space-Vorlage' : 'Aus eigener Vorlage'}
              </div>
              {templates.length === 0 ? (
                <p className="text-xs text-sl-muted">Keine Vorlagen im Bereich vorhanden.</p>
              ) : (
                <div className="space-y-1.5 max-h-52 overflow-y-auto">
                  {templates.map((tpl) => (
                    <button
                      key={tpl.id}
                      type="button"
                      disabled={ctx.isReadOnly}
                      onClick={() =>
                        void handleCreateRunbook('draft', {
                          templateId: tpl.id,
                          title: quickCreateTitle || tpl.title,
                        })
                      }
                      className="w-full text-left px-2.5 py-2 rounded border border-sl-border bg-sl-surface hover:border-sl-accent text-xs text-sl-heading"
                    >
                      <div className="font-medium truncate">{tpl.title}</div>
                      <div className="text-[11px] text-sl-muted">
                        {tpl.templateCategory} · {tpl.slots.length} Slots
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Option 3: Aus privatem Bereich (nur im Space) */}
            {isSpaceScope && (
              <div className="p-4 rounded-lg border border-sl-border bg-sl-canvas space-y-2.5">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-sl-heading">
                  <Lock className="w-3.5 h-3.5 text-sl-accent" />
                  Aus meinem privaten Bereich
                </div>
                {personalLibrary.templates.length === 0 && personalLibrary.drafts.length === 0 ? (
                  <p className="text-xs text-sl-muted">
                    Keine privaten Vorlagen oder Entwürfe vorhanden.
                  </p>
                ) : (
                  <div className="space-y-1.5 max-h-52 overflow-y-auto">
                    {personalLibrary.templates.map((tpl) => (
                      <button
                        key={tpl.id}
                        type="button"
                        disabled={ctx.isReadOnly}
                        onClick={() =>
                          void handleCreateRunbook('draft', {
                            templateId: tpl.id,
                            title: quickCreateTitle || tpl.title,
                          })
                        }
                        className="w-full text-left px-2.5 py-2 rounded border border-sl-border bg-sl-surface hover:border-sl-accent text-xs text-sl-heading"
                      >
                        <div className="font-medium truncate">{tpl.title}</div>
                        <div className="text-[11px] text-sl-muted">
                          Private Vorlage · {tpl.slots.length} Slots
                        </div>
                      </button>
                    ))}
                    {personalLibrary.drafts.map((dr) => (
                      <button
                        key={dr.id}
                        type="button"
                        disabled={ctx.isReadOnly}
                        onClick={() =>
                          void handleCreateRunbook('draft', {
                            draftId: dr.id,
                            title: quickCreateTitle || dr.title,
                          })
                        }
                        className="w-full text-left px-2.5 py-2 rounded border border-sl-border bg-sl-surface hover:border-sl-accent text-xs text-sl-heading"
                      >
                        <div className="font-medium truncate">{dr.title}</div>
                        <div className="text-[11px] text-sl-muted">
                          Privater Entwurf · {dr.slots.length} Slots
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      ) : activeTab === 'blocks' ? (
        /* Block-Baukasten Übersicht */
        <div className="space-y-6">
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="sl-rb-display text-base font-semibold text-sl-heading">
                {isSpaceScope ? 'Space-Bausteine' : 'Meine Bausteine'} ({customBlockDefs.length})
              </h2>
              <span className="text-xs text-sl-muted">
                Gestalte wiederkehrende Aufgabenblöcke und teile sie als .runbook-block.json
              </span>
            </div>

            {customBlockDefs.length === 0 ? (
              <div className="p-8 rounded-lg border border-dashed border-sl-border text-center space-y-2">
                <p className="text-sm font-medium text-sl-heading">
                  Noch keine eigenen Bausteine angelegt
                </p>
                <p className="text-xs text-sl-muted">
                  Erstelle eigene Blöcke für wiederkehrende Aufgaben (z. B. Feldaufbau,
                  Spieltags-Check, Video-Station) oder importiere ein Paket.
                </p>
                {!ctx.isReadOnly && (
                  <button
                    type="button"
                    onClick={() => setDesignerDraft(null)}
                    className="mt-2 inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md bg-sl-accent text-white"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Ersten Baustein gestalten
                  </button>
                )}
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {customBlockDefs.map((def) => {
                  const selected = selectedBlockDef?.id === def.id;
                  return (
                    <div
                      key={def.id}
                      onClick={() => setSelectedBlockDef(def)}
                      className={`p-4 rounded-lg border sl-rb-accent-${def.visual.accent} cursor-pointer space-y-2.5 sl-rb-transition flex flex-col justify-between ${
                        selected ? 'ring-1 ring-sl-accent' : ''
                      }`}
                    >
                      <div className="space-y-2">
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="text-sl-muted">
                              {renderBlockIcon(def.visual.icon, 'w-4 h-4')}
                            </span>
                            <h3 className="text-sm font-semibold text-sl-heading truncate">
                              {def.name}
                            </h3>
                          </div>
                          {!ctx.isReadOnly && (
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setDesignerDraft(def);
                                }}
                                className="px-2 py-1 text-xs text-sl-muted hover:text-sl-heading"
                              >
                                Bearbeiten
                              </button>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  void handleDeleteBlockDef(def.id);
                                }}
                                className="p-1 text-sl-muted hover:text-red-600"
                                aria-label="Baustein löschen"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          )}
                        </div>
                        <p className="text-xs text-sl-muted line-clamp-2">
                          {def.description || 'Benutzerdefinierter Runbook-Baustein.'}
                        </p>
                      </div>

                      <div className="pt-2 border-t border-sl-border/70 flex flex-wrap items-center justify-between gap-2 text-[11px] text-sl-muted">
                        <div className="flex items-center gap-1.5">
                          <span>{def.placement === 'both' ? 'Meta & Timeline' : def.placement}</span>
                          <span>·</span>
                          <span>{def.fields.length} Module</span>
                          <span>·</span>
                          <span className="sl-rb-mono">
                            {def.defaultDurationMode === 'until_next_anchor'
                              ? 'Bis Anker'
                              : `${def.defaultDurationMinutes ?? 15} Min`}
                          </span>
                        </div>

                        <div onClick={(e) => e.stopPropagation()}>
                          {isSpaceScope ? (
                            <button
                              type="button"
                              onClick={() =>
                                void handleCopyToPersonal('block_definition', def.id, def.name)
                              }
                              className="inline-flex items-center gap-1 text-xs font-medium text-sl-muted hover:text-sl-heading whitespace-nowrap shrink-0"
                            >
                              <FolderInput className="w-3 h-3" />
                              In meinen Bereich
                            </button>
                          ) : eligibleTargetSpaces.length > 0 ? (
                            <button
                              type="button"
                              onClick={() =>
                                openTransferToSpaceModal('block_definition', def.id, def.name)
                              }
                              className="inline-flex items-center gap-1 text-xs font-medium text-sl-accent hover:underline whitespace-nowrap shrink-0"
                            >
                              <ArrowRightLeft className="w-3 h-3" />
                              In Space kopieren
                            </button>
                          ) : null}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Private Block-Bausteine im Space-Kontext (nur für Ersteller sichtbar) */}
          {isSpaceScope && personalLibrary.blockDefinitions.length > 0 && (
            <div className="space-y-3 pt-4 border-t border-sl-border">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="sl-rb-display text-base font-semibold text-sl-heading flex items-center gap-2">
                  <Lock className="w-4 h-4 text-sl-muted" />
                  Aus meinem privaten Bereich ({personalLibrary.blockDefinitions.length})
                </h2>
                <span className="text-xs text-sl-muted">
                  Nur für dich sichtbar · Direkt im Editor dieses Spaces nutzbar
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {personalLibrary.blockDefinitions.map((def) => (
                  <div
                    key={def.id}
                    className={`p-4 rounded-lg border sl-rb-accent-${def.visual.accent} space-y-2.5 flex flex-col justify-between`}
                  >
                    <div className="space-y-1.5">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="text-sl-muted">
                          {renderBlockIcon(def.visual.icon, 'w-4 h-4')}
                        </span>
                        <h3 className="text-sm font-semibold text-sl-heading truncate">
                          {def.name}
                        </h3>
                      </div>
                      <p className="text-xs text-sl-muted line-clamp-2">
                        {def.description || 'Privater Runbook-Baustein.'}
                      </p>
                    </div>

                    <div className="pt-2 border-t border-sl-border/70 flex items-center justify-between gap-2 text-[11px] text-sl-muted">
                      <span>
                        {def.placement === 'both' ? 'Meta & Timeline' : def.placement} ·{' '}
                        {def.fields.length} Module
                      </span>
                      {canPublishToCurrentSpace && ctx.space && (
                        <button
                          type="button"
                          onClick={() =>
                            void handleCopyToSpace(
                              'block_definition',
                              def.id,
                              def.name,
                              ctx.space!.id,
                              ctx.space!.name
                            )
                          }
                          className="inline-flex items-center gap-1 text-xs font-medium text-sl-accent hover:underline whitespace-nowrap shrink-0"
                        >
                          <ArrowRightLeft className="w-3 h-3" />
                          In Space kopieren
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="space-y-3 pt-4 border-t border-sl-border">
            <h2 className="sl-rb-display text-base font-semibold text-sl-heading">
              Mitgelieferte Standard-Bausteine
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {allBlockDefs
                .filter((d) => d.isBuiltin)
                .map((def) => (
                  <div
                    key={def.slug}
                    className={`p-4 rounded-lg border sl-rb-accent-${def.visual.accent} space-y-2`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="text-sl-muted">
                          {renderBlockIcon(def.visual.icon, 'w-4 h-4')}
                        </span>
                        <h3 className="text-sm font-semibold text-sl-heading">{def.name}</h3>
                      </div>
                      {!ctx.isReadOnly && (
                        <button
                          type="button"
                          onClick={() =>
                            setDesignerDraft({
                              ...def,
                              id: undefined,
                              slug: `${def.slug}_kopie`,
                              name: `${def.name} (Eigene Variante)`,
                              isBuiltin: false,
                            })
                          }
                          className="text-xs text-sl-accent hover:underline whitespace-nowrap shrink-0"
                        >
                          Ableiten
                        </button>
                      )}
                    </div>
                    <p className="text-xs text-sl-muted">{def.description}</p>
                    <div className="text-[11px] text-sl-muted">
                      {def.placement === 'both' ? 'Meta & Timeline' : def.placement} ·{' '}
                      {def.fields.map((f) => f.label).join(', ')}
                    </div>
                  </div>
                ))}
            </div>
          </div>
        </div>
      ) : (
        /* Runbooks / Entwürfe / Vorlagen Liste */
        <div className="space-y-6">
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2.5 flex-1">
                <div className="relative w-full sm:w-72">
                  <Search className="w-4 h-4 text-sl-muted absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Runbooks oder Kategorie durchsuchen …"
                    className="w-full pl-9 pr-3 py-2 text-xs rounded-md border border-sl-border bg-sl-surface text-sl-text"
                  />
                </div>

                {(activeTab === 'overview' || activeTab === 'drafts') && (
                  <div className="flex flex-wrap items-center gap-1 p-0.5 rounded-lg bg-sl-surface-2 border border-sl-border">
                    {(
                      [
                        { id: 'all', label: 'Alle' },
                        { id: 'delegated', label: 'Mir delegiert' },
                        { id: 'with_event', label: 'Mit Termin' },
                        { id: 'in_use', label: 'In Verwendung' },
                        { id: 'unlinked', label: 'Unverknüpft' },
                      ] as const
                    ).map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => setListFilter(f.id)}
                        className={`px-2.5 py-1 text-xs font-medium rounded-md whitespace-nowrap shrink-0 sl-rb-transition ${
                          listFilter === f.id
                            ? 'bg-sl-surface text-sl-heading shadow-xs'
                            : 'text-sl-muted hover:text-sl-heading'
                        }`}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <span className="text-xs text-sl-muted sl-rb-mono">
                {filteredList.length} Einträge
              </span>
            </div>

            {filteredList.length === 0 ? (
              <div className="p-10 rounded-lg border border-dashed border-sl-border text-center space-y-2">
                <p className="text-sm font-medium text-sl-heading">
                  Keine passenden Einträge gefunden
                </p>
                <p className="text-xs text-sl-muted">
                  Erstelle einen neuen Entwurf oder eine Vorlage und binde Runbooks bei Bedarf als
                  Entity direkt in Termine oder Beiträge ein.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                {filteredList.map((rb) => {
                  const sched = computeRunbookSchedule(rb);
                  const coupledCount = rb.couplings.length;
                  const subSummaries = rb.subRunbookSummaries
                    ? Object.values(rb.subRunbookSummaries)
                    : [];
                  const overBudgetCount = subSummaries.filter((s) => s.overBudgetMinutes > 0).length;
                  const usedIn = rb.usedIn ?? [];
                  const isDelegatedMine = isDelegatedToCurrentUser(rb);
                  const isTransferable =
                    rb.kind === 'template' || (rb.kind === 'draft' && !rb.eventUri && !rb.parentRunbookId);

                  return (
                    <div
                      key={rb.id}
                      onClick={() => {
                        setBreadcrumbStack([]);
                        setActiveRunbookOverride(null);
                        setSelectedRunbookId(rb.id);
                      }}
                      className="sl-rb-surface p-4 space-y-3 cursor-pointer hover:border-sl-accent sl-rb-transition flex flex-col justify-between"
                    >
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between gap-2 text-xs text-sl-muted">
                          <span>
                            {rb.kind === 'template'
                              ? 'Vorlage'
                              : rb.parentRunbookId
                                ? 'Unter-Runbook'
                                : rb.eventUri
                                  ? 'Termin-Runbook'
                                  : 'Entwurf'}
                            {' · '}
                            {rb.templateCategory}
                          </span>
                          <span className="sl-rb-mono">
                            {rb.startTime} · {sched.totalDurationMinutes} Min
                          </span>
                        </div>
                        <h3 className="sl-rb-display text-base font-semibold text-sl-heading">
                          {rb.title}
                        </h3>
                        {rb.subtitle && (
                          <p className="text-xs text-sl-muted line-clamp-2">{rb.subtitle}</p>
                        )}

                        {/* Ruhige, ungerahmte Status-Metadaten (Termin / Delegation / Verwendung) */}
                        {rb.kind !== 'template' && (
                          <div className="pt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] text-sl-muted">
                            {rb.eventSnapshot ? (
                              <span className="inline-flex items-center gap-1 text-sl-accent font-medium">
                                <Calendar className="w-3 h-3 shrink-0" />
                                Termin: {rb.eventSnapshot.title}
                              </span>
                            ) : !rb.parentRunbookId ? (
                              <span>Kein Termin</span>
                            ) : null}

                            {isDelegatedMine && usedIn[0] && (
                              <span className="inline-flex items-center gap-1 text-sl-heading font-medium">
                                <UserCheck className="w-3 h-3 text-sl-accent shrink-0" />
                                Delegiert aus: {usedIn[0].parentTitle}
                                {usedIn[0].budgetMinutes !== null
                                  ? ` (${usedIn[0].budgetMinutes} Min)`
                                  : ''}
                              </span>
                            )}

                            {!isDelegatedMine && usedIn.length > 0 && (
                              <span className="inline-flex items-center gap-1 text-sl-heading font-medium">
                                <Layers className="w-3 h-3 text-sl-accent shrink-0" />
                                {usedIn.length === 1
                                  ? `Genutzt in: ${usedIn[0].parentTitle}`
                                  : `Genutzt in ${usedIn.length} Plänen`}
                              </span>
                            )}

                            {!rb.eventSnapshot && !rb.parentRunbookId && usedIn.length === 0 && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span>Unverknüpft</span>
                              </>
                            )}
                          </div>
                        )}
                      </div>

                      <div className="pt-3 border-t border-sl-border/70 flex flex-wrap items-center justify-between gap-2 text-xs text-sl-muted">
                        <div className="flex flex-wrap items-center gap-2 sl-rb-mono">
                          <span>{rb.metaBlocks.length} Meta</span>
                          <span>·</span>
                          <span>{rb.slots.length} Slots</span>
                          {subSummaries.length > 0 && (
                            <>
                              <span>·</span>
                              <span className="inline-flex items-center gap-1 text-sl-heading">
                                <Layers className="w-3 h-3 text-sl-accent" />
                                {subSummaries.length} Unter-RB
                              </span>
                            </>
                          )}
                          {overBudgetCount > 0 && (
                            <span
                              className="inline-flex items-center gap-0.5 text-amber-600"
                              title="Mindestens ein Unter-Runbook überschreitet das Zeitbudget"
                            >
                              <AlertTriangle className="w-3 h-3" />
                              Budget
                            </span>
                          )}
                          {coupledCount > 0 && (
                            <>
                              <span>·</span>
                              <span className="inline-flex items-center gap-1 text-sl-accent">
                                <Link2 className="w-3 h-3" />
                                {coupledCount}
                              </span>
                            </>
                          )}
                        </div>

                        <div
                          className="flex flex-wrap items-center gap-2.5"
                          onClick={(e) => e.stopPropagation()}
                        >
                          {rb.kind === 'template' && !ctx.isReadOnly && (
                            <button
                              type="button"
                              onClick={() => void handleCreateRunbook('draft', { templateId: rb.id })}
                              className="text-xs font-medium text-sl-accent hover:underline whitespace-nowrap shrink-0"
                            >
                              Verwenden
                            </button>
                          )}

                          {isTransferable && isSpaceScope && (
                            <button
                              type="button"
                              onClick={() => void handleCopyToPersonal('runbook', rb.id, rb.title)}
                              className="inline-flex items-center gap-1 text-xs font-medium text-sl-muted hover:text-sl-heading whitespace-nowrap shrink-0"
                            >
                              <FolderInput className="w-3 h-3" />
                              In meinen Bereich
                            </button>
                          )}

                          {isTransferable && !isSpaceScope && eligibleTargetSpaces.length > 0 && (
                            <button
                              type="button"
                              onClick={() => openTransferToSpaceModal('runbook', rb.id, rb.title)}
                              className="inline-flex items-center gap-1 text-xs font-medium text-sl-accent hover:underline whitespace-nowrap shrink-0"
                            >
                              <ArrowRightLeft className="w-3 h-3" />
                              In Space kopieren
                            </button>
                          )}

                          {!ctx.isReadOnly &&
                            rb.accessMode !== 'shared' &&
                            (confirmDeleteId === rb.id ? (
                              <button
                                type="button"
                                onClick={() => void handleDeleteRunbook(rb.id)}
                                className="text-xs font-medium text-red-600 hover:underline"
                              >
                                Bestätigen
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(rb.id)}
                                className="p-1 text-sl-muted hover:text-red-600"
                                aria-label="Runbook löschen"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            ))}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Sektion „Aus meinem privaten Bereich“ im Space-Kontext (Vorlagen) */}
          {isSpaceScope && activeTab === 'templates' && filteredPersonalTemplates.length > 0 && (
            <div className="space-y-3 pt-4 border-t border-sl-border">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="sl-rb-display text-base font-semibold text-sl-heading flex items-center gap-2">
                  <Lock className="w-4 h-4 text-sl-muted" />
                  Aus meinem privaten Bereich ({filteredPersonalTemplates.length})
                </h2>
                <span className="text-xs text-sl-muted">
                  Nur für dich sichtbar · Direkt verwendbar oder dauerhaft in den Space kopierbar
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                {filteredPersonalTemplates.map((tpl) => {
                  const sched = computeRunbookSchedule(tpl);
                  return (
                    <div
                      key={tpl.id}
                      className="sl-rb-surface p-4 space-y-3 flex flex-col justify-between"
                    >
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between gap-2 text-xs text-sl-muted">
                          <span>Privat · Vorlage · {tpl.templateCategory}</span>
                          <span className="sl-rb-mono">
                            {tpl.startTime} · {sched.totalDurationMinutes} Min
                          </span>
                        </div>
                        <h3 className="sl-rb-display text-base font-semibold text-sl-heading">
                          {tpl.title}
                        </h3>
                        {tpl.subtitle && (
                          <p className="text-xs text-sl-muted line-clamp-2">{tpl.subtitle}</p>
                        )}
                      </div>

                      <div className="pt-3 border-t border-sl-border/70 flex flex-wrap items-center justify-between gap-2 text-xs text-sl-muted">
                        <span className="sl-rb-mono">
                          {tpl.metaBlocks.length} Meta · {tpl.slots.length} Slots
                        </span>
                        <div className="flex items-center gap-3">
                          {!ctx.isReadOnly && (
                            <button
                              type="button"
                              onClick={() =>
                                void handleCreateRunbook('draft', {
                                  templateId: tpl.id,
                                  title: tpl.title,
                                })
                              }
                              className="text-xs font-medium text-sl-accent hover:underline whitespace-nowrap shrink-0"
                            >
                              Im Space verwenden
                            </button>
                          )}
                          {canPublishToCurrentSpace && ctx.space && (
                            <button
                              type="button"
                              onClick={() =>
                                void handleCopyToSpace(
                                  'runbook',
                                  tpl.id,
                                  tpl.title,
                                  ctx.space!.id,
                                  ctx.space!.name
                                )
                              }
                              className="inline-flex items-center gap-1 text-xs font-medium text-sl-heading hover:text-sl-accent whitespace-nowrap shrink-0"
                            >
                              <ArrowRightLeft className="w-3 h-3" />
                              In Space kopieren
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Sektion „Aus meinem privaten Bereich“ im Space-Kontext (unverknüpfte Entwürfe) */}
          {isSpaceScope &&
            (activeTab === 'drafts' || activeTab === 'overview') &&
            filteredPersonalDrafts.length > 0 && (
              <div className="space-y-3 pt-4 border-t border-sl-border">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="sl-rb-display text-base font-semibold text-sl-heading flex items-center gap-2">
                    <Layers className="w-4 h-4 text-sl-muted" />
                    Eigene private Entwürfe ({filteredPersonalDrafts.length})
                  </h2>
                  <span className="text-xs text-sl-muted">
                    Nur für dich sichtbar · Als Kopie in diesen Space übernehmen
                  </span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                  {filteredPersonalDrafts.map((dr) => {
                    const sched = computeRunbookSchedule(dr);
                    return (
                      <div
                        key={dr.id}
                        className="sl-rb-surface p-4 space-y-3 flex flex-col justify-between"
                      >
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between gap-2 text-xs text-sl-muted">
                            <span>
                              {dr.parentRunbookId ? 'Privat · Delegiert' : 'Privat · Entwurf'} ·{' '}
                              {dr.templateCategory}
                            </span>
                            <span className="sl-rb-mono">
                              {dr.startTime} · {sched.totalDurationMinutes} Min
                            </span>
                          </div>
                          <h3 className="sl-rb-display text-base font-semibold text-sl-heading">
                            {dr.title}
                          </h3>
                          {dr.subtitle && (
                            <p className="text-xs text-sl-muted line-clamp-2">{dr.subtitle}</p>
                          )}
                          <div className="pt-0.5 text-[11px] text-sl-muted">
                            {dr.usedIn && dr.usedIn.length > 0 ? (
                              <span className="inline-flex items-center gap-1 text-sl-heading font-medium">
                                <Layers className="w-3 h-3 text-sl-accent" />
                                {dr.usedIn.length === 1
                                  ? `Genutzt in: ${dr.usedIn[0].parentTitle}`
                                  : `Genutzt in ${dr.usedIn.length} Plänen`}
                              </span>
                            ) : (
                              <span>Unverknüpft</span>
                            )}
                          </div>
                        </div>

                        <div className="pt-3 border-t border-sl-border/70 flex flex-wrap items-center justify-between gap-2 text-xs text-sl-muted">
                          <span className="sl-rb-mono">
                            {dr.metaBlocks.length} Meta · {dr.slots.length} Slots
                          </span>
                          <div className="flex items-center gap-3">
                            {!ctx.isReadOnly && (
                              <button
                                type="button"
                                onClick={() =>
                                  void handleCreateRunbook('draft', {
                                    draftId: dr.id,
                                    title: dr.title,
                                  })
                                }
                                className="text-xs font-medium text-sl-accent hover:underline whitespace-nowrap shrink-0"
                              >
                                Im Space verwenden
                              </button>
                            )}
                            {canPublishToCurrentSpace && ctx.space && (
                              <button
                                type="button"
                                onClick={() =>
                                  void handleCopyToSpace(
                                    'runbook',
                                    dr.id,
                                    dr.title,
                                    ctx.space!.id,
                                    ctx.space!.name
                                  )
                                }
                                className="inline-flex items-center gap-1 text-xs font-medium text-sl-heading hover:text-sl-accent whitespace-nowrap shrink-0"
                              >
                                <ArrowRightLeft className="w-3 h-3" />
                                In Space kopieren
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
        </div>
      )}

      {/* Modal: Privat → Space Ziel-Auswahl */}
      {transferDialog && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-xl border border-sl-border bg-sl-surface shadow-xl overflow-hidden">
            <div className="flex items-center justify-between px-4 py-3 border-b border-sl-border">
              <h3 className="text-sm font-semibold text-sl-heading">
                Kopie in Space übertragen
              </h3>
              <button
                type="button"
                onClick={() => setTransferDialog(null)}
                className="p-1 text-sl-muted hover:text-sl-heading"
                aria-label="Schließen"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 space-y-4">
              <p className="text-xs text-sl-muted">
                <span className="font-medium text-sl-heading">„{transferDialog.label}“</span> wird
                als eigenständige Kopie im gewählten Space angelegt. Dein Original im privaten
                Bereich bleibt unverändert.
              </p>

              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-sl-heading">
                  Ziel-Space (Admin / Staff)
                </label>
                <select
                  value={transferTargetSpaceId}
                  onChange={(e) => setTransferTargetSpaceId(e.target.value)}
                  className="w-full px-3 py-2 text-xs rounded-md border border-sl-border bg-sl-canvas text-sl-heading"
                >
                  {eligibleTargetSpaces.map((sp) => (
                    <option key={sp.spaceId} value={sp.spaceId}>
                      {sp.name} ({sp.effectiveRole === 'SPACE_ADMIN' ? 'Admin' : 'Staff'})
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-sl-border">
                <button
                  type="button"
                  onClick={() => setTransferDialog(null)}
                  className="px-3 py-1.5 text-xs rounded-md border border-sl-border bg-sl-surface-2 text-sl-heading"
                >
                  Abbrechen
                </button>
                <button
                  type="button"
                  disabled={transferBusy || !transferTargetSpaceId}
                  onClick={() => {
                    const target = eligibleTargetSpaces.find(
                      (s) => s.spaceId === transferTargetSpaceId
                    );
                    void handleCopyToSpace(
                      transferDialog.itemType,
                      transferDialog.sourceId,
                      transferDialog.label,
                      transferTargetSpaceId,
                      target?.name
                    );
                  }}
                  className="px-3.5 py-1.5 text-xs font-medium rounded-md bg-sl-accent text-white hover:opacity-90 disabled:opacity-50"
                >
                  {transferBusy ? 'Kopiere …' : 'In Space kopieren'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Block-Baukasten Modal */}
      {designerDraft !== undefined && (
        <BlockDesignerModal
          ctx={ctx}
          initial={designerDraft}
          availableTags={availableTags}
          availableMembers={availableMembers}
          memberNamesByUuid={memberNamesByUuid}
          onSave={handleSaveBlockDef}
          onClose={() => setDesignerDraft(undefined)}
        />
      )}
    </div>
  );
}

export const plugin = definierePlugin({
  manifest: manifestJson as unknown as PluginManifest,
  HauptAnsicht: RunbookMainView,
  EntityEmbed: RunbookEntityEmbed,
});

export default plugin;

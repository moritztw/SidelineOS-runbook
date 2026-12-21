import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Calendar,
  ClipboardCheck,
  Clock,
  FilePlus2,
  Layers,
  LayoutTemplate,
  Link2,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import {
  definierePlugin,
  type PluginAnsichtProps,
  type PluginEntityEmbedProps,
  type PluginEntitySlotProps,
  type PluginManifest,
} from '@sidelineos/plugin-sdk';
import manifestJson from '../../plugin.json';
import { listAllBlockDefinitions } from '../domain/blocks';
import { computeRunbookSchedule } from '../domain/timing';
import {
  buildEventUri,
  parseEventIdFromUri,
  type BlockDefinition,
  type CouplingMode,
  type EventSnapshot,
  type RunbookBadgeSummary,
  type RunbookKind,
  type RunbookRecord,
} from '../domain/types';
import { fetchEventBadgeSummaryCoalesced, runbookApi } from './api';
import { BlockDesignerModal } from './components/BlockDesignerModal';
import { renderBlockIcon, type AvailableMemberOption } from './components/BlockRenderer';
import { ImportExportMenu } from './components/ImportExportMenu';
import { RunbookEditor } from './components/RunbookEditor';

const DEFAULT_TAGS = ['Offense', 'Defense', 'Linemen', 'Special Teams', 'Athletik', 'Betreuer'];

const DEFAULT_MEMBERS: AvailableMemberOption[] = [
  { uuid: 'user-hc', name: 'Coach Weber (HC)', role: 'SPACE_ADMIN', tags: ['Offense', 'Defense'] },
  { uuid: 'user-oc', name: 'Coach Klein (OC)', role: 'STAFF', tags: ['Offense'] },
  { uuid: 'user-dc', name: 'Coach Brandt (DC)', role: 'STAFF', tags: ['Defense'] },
  { uuid: 'user-ol', name: 'Coach Berger (OL/DL)', role: 'STAFF', tags: ['Linemen'] },
  { uuid: 'user-player', name: 'Lukas Meyer (#12)', role: 'MEMBER', tags: ['Offense'] },
];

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
  const [selectedRunbookId, setSelectedRunbookId] = useState<string | null>(null);
  const [selectedBlockDef, setSelectedBlockDef] = useState<BlockDefinition | null>(null);
  const [designerDraft, setDesignerDraft] = useState<Partial<BlockDefinition> | null | undefined>(
    undefined
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await runbookApi.bootstrap(ctx);
      setRunbooks(Array.isArray(data.runbooks) ? data.runbooks : []);
      setCustomBlockDefs(Array.isArray(data.blockDefinitions) ? data.blockDefinitions : []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Runbooks konnten nicht geladen werden.');
    } finally {
      setLoading(false);
    }
  }, [ctx]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  // Synchronisiere Deep-Links (`/plan/:id`) mit `ctx.activeView`
  useEffect(() => {
    const view = ctx.activeView.replace(/^\/+/, '');
    const match = /^plan\/([a-zA-Z0-9._-]+)$/.exec(view);
    if (match) {
      setSelectedRunbookId(match[1]);
    } else if (view === '' || view === 'drafts' || view === 'templates' || view === 'blocks') {
      setSelectedRunbookId(null);
    }
  }, [ctx.activeView]);

  const showNotice = useCallback((msg: string) => {
    setNotice(msg);
    setTimeout(() => {
      setNotice((curr) => (curr === msg ? null : curr));
    }, 3500);
  }, []);

  const allBlockDefs = useMemo(
    () => listAllBlockDefinitions(customBlockDefs),
    [customBlockDefs]
  );
  const availableTags = useMemo(() => extractAvailableTags(ctx, runbooks), [ctx, runbooks]);
  const { members: availableMembers, namesByUuid: memberNamesByUuid } = useMemo(
    () => buildMemberLookup(ctx),
    [ctx]
  );

  const activeRunbook = useMemo(
    () => runbooks.find((r) => r.id === selectedRunbookId) ?? null,
    [runbooks, selectedRunbookId]
  );

  const templates = useMemo(() => runbooks.filter((r) => r.kind === 'template'), [runbooks]);

  const activeTab = useMemo<'overview' | 'drafts' | 'templates' | 'blocks'>(() => {
    const v = ctx.activeView.replace(/^\/+/, '');
    if (v === 'drafts') return 'drafts';
    if (v === 'templates') return 'templates';
    if (v === 'blocks') return 'blocks';
    return 'overview';
  }, [ctx.activeView]);

  const filteredList = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return runbooks.filter((rb) => {
      if (activeTab === 'drafts' && rb.kind !== 'draft') return false;
      if (activeTab === 'templates' && rb.kind !== 'template') return false;
      if (activeTab === 'overview' && rb.kind === 'template') return false;
      if (!q) return true;
      return (
        rb.title.toLowerCase().includes(q) ||
        rb.subtitle.toLowerCase().includes(q) ||
        rb.templateCategory.toLowerCase().includes(q)
      );
    });
  }, [runbooks, activeTab, searchQuery]);

  const replaceRunbookInState = (updated: RunbookRecord) => {
    setRunbooks((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
  };

  const handleCreateRunbook = async (kind: RunbookKind, templateId?: string) => {
    try {
      const res = await runbookApi.createRunbook(ctx, {
        kind,
        templateId,
        title:
          kind === 'template'
            ? 'Neue Ablauf-Vorlage'
            : kind === 'draft'
              ? 'Neuer Runbook-Entwurf'
              : 'Neues Event-Runbook',
      });
      setRunbooks((prev) => [res.runbook, ...prev]);
      setSelectedRunbookId(res.runbook.id);
      showNotice(`„${res.runbook.title}“ angelegt.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Anlegen fehlgeschlagen.');
    }
  };

  const handleUpdateRunbook = async (patch: Partial<RunbookRecord>) => {
    if (!activeRunbook) return;
    // Optimistisches Update für flüssiges Tippen (<150ms)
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
    const tpl = templates.find((t) => t.id === templateId);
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

  const readOnlyNotice = ctx.isReadOnly
    ? ctx.space?.status === 'LOCKED'
      ? 'Bereich gesperrt · Schreibgeschützt'
      : ctx.space?.status === 'ARCHIVED'
        ? 'Archivierter Bereich · Schreibgeschützt'
        : 'Lesemodus · Schreibgeschützt'
    : null;

  return (
    <div className="sl-runbook-scope w-full space-y-6">
      {/* Einheitlicher Kopf über alle Ansichten (inkl. Import/Export-Menü) */}
      <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-sl-border sl-rb-no-print">
        <div className="flex items-center gap-3 min-w-0">
          {activeRunbook && (
            <button
              type="button"
              onClick={() => {
                setSelectedRunbookId(null);
                ctx.navigateToView('');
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
                : activeTab === 'blocks'
                  ? 'Block-Baukasten'
                  : activeTab === 'templates'
                    ? 'Runbook-Vorlagen'
                    : activeTab === 'drafts'
                      ? 'Entwürfe'
                      : 'Event-Runbooks'}
            </h1>
            <p className="text-xs text-sl-muted mt-0.5">
              {ctx.activeScope.type === 'space' && ctx.space ? ctx.space.name : 'Mein Bereich'}
              {readOnlyNotice && ` · ${readOnlyNotice}`}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!activeRunbook && (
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

          {!ctx.isReadOnly && activeTab !== 'blocks' && !activeRunbook && (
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
        <RunbookEditor
          ctx={ctx}
          runbook={activeRunbook}
          templates={templates}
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
        />
      ) : activeTab === 'blocks' ? (
        /* Block-Baukasten Übersicht */
        <div className="space-y-6">
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="sl-rb-display text-base font-semibold text-sl-heading">
                Eigene Bausteine ({customBlockDefs.length})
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
                      className={`p-4 rounded-lg border sl-rb-accent-${def.visual.accent} cursor-pointer space-y-2.5 sl-rb-transition ${
                        selected ? 'ring-1 ring-sl-accent' : ''
                      }`}
                    >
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
                      <div className="text-[11px] text-sl-muted flex flex-wrap items-center gap-2">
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
                    </div>
                  );
                })}
              </div>
            )}
          </div>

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
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="relative w-full sm:w-80">
              <Search className="w-4 h-4 text-sl-muted absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Runbooks oder Kategorie durchsuchen …"
                className="w-full pl-9 pr-3 py-2 text-xs rounded-md border border-sl-border bg-sl-surface text-sl-text"
              />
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
                Lege einen neuen Entwurf oder eine Vorlage an, oder docke im Kalender direkt an
                einen Termin an.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {filteredList.map((rb) => {
                const sched = computeRunbookSchedule(rb);
                const coupledCount = rb.couplings.length;
                return (
                  <div
                    key={rb.id}
                    onClick={() => setSelectedRunbookId(rb.id)}
                    className="sl-rb-surface p-4 space-y-3 cursor-pointer hover:border-sl-accent sl-rb-transition flex flex-col justify-between"
                  >
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2 text-xs text-sl-muted">
                        <span>
                          {rb.kind === 'template'
                            ? 'Vorlage'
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
                    </div>

                    <div className="pt-3 border-t border-sl-border/70 flex items-center justify-between gap-2 text-xs text-sl-muted">
                      <div className="flex items-center gap-2 sl-rb-mono">
                        <span>{rb.metaBlocks.length} Meta</span>
                        <span>·</span>
                        <span>{rb.slots.length} Slots</span>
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
                        className="flex items-center gap-2"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {rb.kind === 'template' && !ctx.isReadOnly && (
                          <button
                            type="button"
                            onClick={() => void handleCreateRunbook('draft', rb.id)}
                            className="text-xs font-medium text-sl-accent hover:underline whitespace-nowrap shrink-0"
                          >
                            Verwenden
                          </button>
                        )}
                        {!ctx.isReadOnly && rb.accessMode !== 'shared' && (
                          confirmDeleteId === rb.id ? (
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
                          )
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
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

/**
 * Säule 2: Calendar Entity-Slots (`tab`, `badge` mit 25ms-Coalescing, `header-action`)
 */
function RunbookEntitySlot({
  ctx,
  slotId,
  entityUri,
  entityId,
  entityTitle,
  entityMeta,
}: PluginEntitySlotProps) {
  const resolvedEventId = entityId || parseEventIdFromUri(entityUri) || 'evt-demo';
  const resolvedEventUri = entityUri || buildEventUri(resolvedEventId);

  const [badge, setBadge] = useState<RunbookBadgeSummary | null>(null);
  const [runbook, setRunbook] = useState<RunbookRecord | null>(null);
  const [allRunbooks, setAllRunbooks] = useState<RunbookRecord[]>([]);
  const [customBlockDefs, setCustomBlockDefs] = useState<BlockDefinition[]>([]);
  const [loading, setLoading] = useState(true);
  const [designerDraft, setDesignerDraft] = useState<Partial<BlockDefinition> | null | undefined>(
    undefined
  );

  useEffect(() => {
    if (slotId === 'calendar.event.card.badges' || slotId === 'calendar.event.detail.header-action') {
      let cancelled = false;
      void fetchEventBadgeSummaryCoalesced(ctx, resolvedEventUri)
        .then((s) => {
          if (!cancelled) setBadge(s);
        })
        .catch(() => {});
      return () => {
        cancelled = true;
      };
    }

    let cancelled = false;
    setLoading(true);
    void Promise.all([runbookApi.getByEvent(ctx, resolvedEventId), runbookApi.bootstrap(ctx)])
      .then(([evRes, boot]) => {
        if (cancelled) return;
        setRunbook(evRes.runbook);
        setAllRunbooks(boot.runbooks);
        setCustomBlockDefs(boot.blockDefinitions);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [ctx, slotId, resolvedEventId, resolvedEventUri]);

  // Slot 1: Event-Kachel Badge (kompakt, horizontal, 25ms-Coalescing)
  if (slotId === 'calendar.event.card.badges') {
    if (!badge || !badge.hasRunbook) return null;
    return (
      <span className="sl-runbook-scope inline-flex items-center gap-1.5 text-xs text-sl-muted">
        <ClipboardCheck className="w-3.5 h-3.5 text-sl-accent" />
        <span className="font-medium text-sl-heading">Runbook</span>
        <span aria-hidden="true">·</span>
        <span className="sl-rb-mono">{badge.slotCount} Slots</span>
        {badge.checklistTotal > 0 && (
          <>
            <span aria-hidden="true">·</span>
            <span className="sl-rb-mono">
              {badge.checklistDone}/{badge.checklistTotal} gepackt
            </span>
          </>
        )}
      </span>
    );
  }

  // Slot 2: Termin-Header-Aktion
  if (slotId === 'calendar.event.detail.header-action') {
    const label = badge?.hasRunbook ? 'Runbook öffnen' : 'Runbook anlegen';
    return (
      <button
        type="button"
        onClick={() => {
          if (badge?.runbookId) {
            ctx.navigateToUri?.(`sideline://runbook/plan/${badge.runbookId}`);
          } else {
            ctx.navigateToView('');
          }
        }}
        className="sl-runbook-scope inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-sl-border bg-sl-surface text-sl-heading hover:bg-sl-surface-2 whitespace-nowrap shrink-0"
      >
        <ClipboardCheck className="w-3.5 h-3.5 text-sl-accent" />
        {label}
      </button>
    );
  }

  // Slot 3: Termin-Detail-Tab (`calendar.event.detail.tab`)
  const templates = allRunbooks.filter((r) => r.kind === 'template');
  const drafts = allRunbooks.filter((r) => r.kind === 'draft' && !r.eventUri);
  const allBlockDefs = listAllBlockDefinitions(customBlockDefs);
  const availableTags = extractAvailableTags(ctx, allRunbooks);
  const { members: availableMembers, namesByUuid: memberNamesByUuid } = buildMemberLookup(ctx);

  const eventCategory =
    typeof entityMeta?.category === 'string' ? entityMeta.category : 'Training';
  const eventLocation =
    typeof entityMeta?.location === 'string' ? entityMeta.location : undefined;
  const eventStart =
    typeof entityMeta?.startTime === 'string' ? entityMeta.startTime : '18:30';
  const eventEnd =
    typeof entityMeta?.endTime === 'string' ? entityMeta.endTime : null;

  const eventSnapshot: EventSnapshot = {
    eventUri: resolvedEventUri,
    eventId: resolvedEventId,
    title: entityTitle || 'Kalender-Termin',
    category: eventCategory,
    location: eventLocation,
    startsAt: typeof entityMeta?.startsAt === 'string' ? entityMeta.startsAt : undefined,
    endsAt: typeof entityMeta?.endsAt === 'string' ? entityMeta.endsAt : undefined,
  };

  const attachNew = async (opts: { templateId?: string; draftId?: string }) => {
    const res = await runbookApi.createRunbook(ctx, {
      kind: 'event',
      title: entityTitle || 'Event-Runbook',
      templateCategory: eventCategory,
      startTime: eventStart,
      endTime: eventEnd,
      eventUri: resolvedEventUri,
      eventSnapshot,
      ...opts,
    });
    setRunbook(res.runbook);
  };

  if (loading) {
    return (
      <div className="sl-runbook-scope p-6 rounded-lg border border-sl-border bg-sl-surface-2/50 animate-pulse text-xs text-sl-muted">
        Lade Event-Runbook …
      </div>
    );
  }

  if (!runbook) {
    const recommendedTemplates = templates.filter(
      (t) => t.templateCategory.toLowerCase() === eventCategory.toLowerCase()
    );
    const orderedTemplates = [
      ...recommendedTemplates,
      ...templates.filter((t) => !recommendedTemplates.includes(t)),
    ];

    return (
      <div className="sl-runbook-scope sl-rb-surface p-6 space-y-5">
        <div className="space-y-1">
          <div className="text-xs text-sl-muted flex items-center gap-2">
            <Calendar className="w-3.5 h-3.5" />
            <span>{eventSnapshot.title}</span>
            <span>·</span>
            <span>{eventCategory}</span>
          </div>
          <h3 className="sl-rb-display text-lg font-semibold text-sl-heading">
            Noch kein Runbook mit diesem Termin verknüpft
          </h3>
          <p className="text-xs text-sl-muted">
            Wähle eine passende Vorlage, kopple einen bestehenden Entwurf an oder starte auf einer
            leeren Fläche.
          </p>
        </div>

        {!ctx.isReadOnly && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="p-4 rounded-lg border border-sl-border bg-sl-canvas space-y-2.5">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-sl-heading">
                <LayoutTemplate className="w-3.5 h-3.5 text-sl-accent" />
                Aus Vorlage starten
              </div>
              {orderedTemplates.length === 0 ? (
                <p className="text-xs text-sl-muted">Keine Vorlagen im Bereich vorhanden.</p>
              ) : (
                <div className="space-y-1.5">
                  {orderedTemplates.slice(0, 3).map((tpl) => (
                    <button
                      key={tpl.id}
                      type="button"
                      onClick={() => void attachNew({ templateId: tpl.id })}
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

            <div className="p-4 rounded-lg border border-sl-border bg-sl-canvas space-y-2.5">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-sl-heading">
                <Layers className="w-3.5 h-3.5 text-sl-accent" />
                Entwurf ankoppeln
              </div>
              {drafts.length === 0 ? (
                <p className="text-xs text-sl-muted">Keine unverknüpften Entwürfe vorhanden.</p>
              ) : (
                <div className="space-y-1.5">
                  {drafts.slice(0, 3).map((dr) => (
                    <button
                      key={dr.id}
                      type="button"
                      onClick={() => void attachNew({ draftId: dr.id })}
                      className="w-full text-left px-2.5 py-2 rounded border border-sl-border bg-sl-surface hover:border-sl-accent text-xs text-sl-heading"
                    >
                      <div className="font-medium truncate">{dr.title}</div>
                      <div className="text-[11px] text-sl-muted">
                        Start {dr.startTime} · {dr.slots.length} Slots
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="p-4 rounded-lg border border-sl-border bg-sl-canvas flex flex-col justify-between gap-3">
              <div className="space-y-1">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-sl-heading">
                  <FilePlus2 className="w-3.5 h-3.5 text-sl-accent" />
                  Leer starten
                </div>
                <p className="text-xs text-sl-muted">
                  Erstellt ein frisches Runbook mit Startzeit{' '}
                  <span className="sl-rb-mono">{eventStart}</span> und Basis-Warmup.
                </p>
              </div>
              <button
                type="button"
                onClick={() => void attachNew({})}
                className="w-full px-3 py-2 text-xs font-medium rounded-md bg-sl-accent text-white hover:opacity-90"
              >
                Leeres Runbook anlegen
              </button>
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="sl-runbook-scope space-y-4">
      <div className="flex items-center justify-end gap-2 sl-rb-no-print">
        <ImportExportMenu
          ctx={ctx}
          activeRunbook={runbook}
          activeBlockDef={null}
          allRunbooks={allRunbooks}
          customBlockDefs={customBlockDefs}
          availableTags={availableTags}
          onImported={async () => {
            const ev = await runbookApi.getByEvent(ctx, resolvedEventId);
            setRunbook(ev.runbook);
          }}
          onNotice={() => {}}
        />
      </div>
      <RunbookEditor
        ctx={ctx}
        runbook={runbook}
        templates={templates}
        allBlockDefs={allBlockDefs}
        availableTags={availableTags}
        availableMembers={availableMembers}
        memberNamesByUuid={memberNamesByUuid}
        embeddedInCalendar={true}
        onUpdateRunbook={async (patch) => {
          const res = await runbookApi.updateRunbook(ctx, runbook.id, patch);
          setRunbook(res.runbook);
        }}
        onPatchSlot={async (slotId, patch) => {
          const res = await runbookApi.patchSlot(ctx, runbook.id, slotId, patch);
          setRunbook(res.runbook);
        }}
        onPatchMetaBlock={async (blockId, patch) => {
          const res = await runbookApi.patchMetaBlock(ctx, runbook.id, blockId, patch);
          setRunbook(res.runbook);
        }}
        onAddCoupling={async (payload) => {
          const res = await runbookApi.addCoupling(ctx, runbook.id, payload);
          setRunbook(res.runbook);
        }}
        onRemoveCoupling={async (couplingId) => {
          const res = await runbookApi.removeCoupling(ctx, runbook.id, couplingId);
          setRunbook(res.runbook);
        }}
        onSaveAsTemplate={async (title) => {
          const res = await runbookApi.saveAsTemplate(ctx, runbook.id, { title });
          setAllRunbooks((prev) => [res.runbook, ...prev]);
        }}
        onApplyTemplate={async (templateId) => {
          const tpl = templates.find((t) => t.id === templateId);
          if (!tpl) return;
          const res = await runbookApi.updateRunbook(ctx, runbook.id, {
            metaBlocks: tpl.metaBlocks,
            sections: tpl.sections,
            slots: tpl.slots,
            couplings: tpl.couplings,
          });
          setRunbook(res.runbook);
        }}
        onOpenBlockDesignerFromExisting={(draft) => setDesignerDraft(draft)}
      />
      {designerDraft !== undefined && (
        <BlockDesignerModal
          ctx={ctx}
          initial={designerDraft}
          availableTags={availableTags}
          availableMembers={availableMembers}
          memberNamesByUuid={memberNamesByUuid}
          onSave={async (def) => {
            const res = await runbookApi.saveBlockDefinition(ctx, def);
            setCustomBlockDefs((prev) => [res.blockDefinition, ...prev]);
          }}
          onClose={() => setDesignerDraft(undefined)}
        />
      )}
    </div>
  );
}

/**
 * Säule 1: Universal-Entity-Embed (`sideline://runbook/plan/:id` & Preset `next-runbook`)
 */
function RunbookEntityEmbed({
  ctx,
  mode,
  resolved,
  onOpenFull,
}: PluginEntityEmbedProps) {
  if (!resolved || !resolved.accessible) {
    return (
      <div className="sl-runbook-scope text-xs text-sl-muted px-3 py-2 rounded border border-sl-border bg-sl-surface-2">
        Geschütztes Runbook
      </div>
    );
  }

  const handleOpen = () => {
    if (onOpenFull) {
      onOpenFull();
      return;
    }
    if (resolved.routeSegment) {
      ctx.navigateToView(resolved.routeSegment);
      return;
    }
    ctx.navigateToUri?.(resolved.uri);
  };

  if (mode === 'chip') {
    return (
      <button
        type="button"
        onClick={handleOpen}
        className="sl-runbook-scope inline-flex items-center gap-1.5 px-2.5 py-1 text-xs rounded border border-sl-border bg-sl-surface hover:border-sl-accent text-sl-heading whitespace-nowrap shrink-0"
      >
        <ClipboardCheck className="w-3.5 h-3.5 text-sl-accent" />
        <span>{resolved.title}</span>
      </button>
    );
  }

  return (
    <div className="sl-runbook-scope sl-rb-surface p-4 space-y-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="text-[11px] text-sl-muted flex items-center gap-1.5">
            <Clock className="w-3 h-3" />
            <span>{resolved.kind === 'preset' ? 'Nächstes Event-Runbook' : 'Event-Runbook'}</span>
          </div>
          <h4 className="sl-rb-display text-base font-semibold text-sl-heading truncate mt-0.5">
            {resolved.title}
          </h4>
          {resolved.subtitle && (
            <p className="text-xs text-sl-muted mt-0.5">{resolved.subtitle}</p>
          )}
        </div>
        <button
          type="button"
          onClick={handleOpen}
          className="px-2.5 py-1 text-xs font-medium rounded border border-sl-border bg-sl-surface-2 text-sl-heading hover:border-sl-accent whitespace-nowrap shrink-0"
        >
          Öffnen
        </button>
      </div>

      {resolved.summaryFields && resolved.summaryFields.length > 0 && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-sl-border/70">
          {resolved.summaryFields.map((field) => (
            <div key={field.label}>
              <div className="text-[11px] text-sl-muted">{field.label}</div>
              <div className="text-xs font-semibold text-sl-heading sl-rb-mono">{field.value}</div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export const plugin = definierePlugin({
  manifest: manifestJson as unknown as PluginManifest,
  HauptAnsicht: RunbookMainView,
  EntitySlot: RunbookEntitySlot,
  EntityEmbed: RunbookEntityEmbed,
});

export default plugin;

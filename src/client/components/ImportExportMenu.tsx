import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ChevronDown,
  Download,
  ExternalLink,
  FileDown,
  FileJson,
  FileText,
  Layers,
  Package,
  Printer,
  Share2,
  Upload,
  X,
} from 'lucide-react';
import type { PluginLaufzeitKontext, ResourceGrantRecord } from '@sidelineos/plugin-sdk';
import {
  buildBlockExportEnvelope,
  buildHierarchyExportEnvelope,
  buildHierarchyPdfmeInputs,
  buildPackExportEnvelope,
  buildRunbookExportEnvelope,
  collectSelectedDescendants,
  describeExportSelection,
  exportHierarchyToMarkdown,
  exportRunbookToMarkdown,
  listRegisteredRunbookExportProviders,
  parseImportJson,
  slugifyFilename,
  type ParsedImportPayload,
} from '../../domain/importExport';
import type {
  BlockDefinition,
  ExportLevelPreset,
  ExportLevelSelection,
  RunbookHierarchyNode,
  RunbookPdfmeProfile,
  RunbookRecord,
} from '../../domain/types';
import { pdfmeApi, runbookApi, type PdfmeTemplateInfo } from '../api';
import { triggerTextDownload } from './BlockDesignerModal';

interface ImportExportMenuProps {
  ctx: PluginLaufzeitKontext;
  activeRunbook: RunbookRecord | null;
  activeBlockDef: BlockDefinition | null;
  allRunbooks: RunbookRecord[];
  customBlockDefs: BlockDefinition[];
  availableTags: string[];
  externalConfiguratorOpen?: boolean;
  onCloseExternalConfigurator?: () => void;
  onPreparePrintTree?: (
    payload: { tree: RunbookHierarchyNode; selection: ExportLevelSelection } | null
  ) => void;
  onImported: () => Promise<void>;
  onNotice: (msg: string) => void;
}

function collectAllDescendantIds(node: RunbookHierarchyNode): string[] {
  const ids: string[] = [];
  for (const child of node.children) {
    ids.push(child.runbook.id);
    ids.push(...collectAllDescendantIds(child));
  }
  return ids;
}

function flattenHierarchyDescendants(node: RunbookHierarchyNode): RunbookHierarchyNode[] {
  const list: RunbookHierarchyNode[] = [];
  for (const child of node.children) {
    list.push(child);
    list.push(...flattenHierarchyDescendants(child));
  }
  return list;
}

/**
 * Einheitliches Import / Export-Menü inkl. mehrstufigem Ebenen-Konfigurator für
 * Browser-Druck, pdfme, Markdown und JSON.
 */
export function ImportExportMenu({
  ctx,
  activeRunbook,
  activeBlockDef,
  allRunbooks,
  customBlockDefs,
  availableTags,
  externalConfiguratorOpen = false,
  onCloseExternalConfigurator,
  onPreparePrintTree,
  onImported,
  onNotice,
}: ImportExportMenuProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [shareModalOpen, setShareModalOpen] = useState(false);

  // Import state
  const [rawImport, setRawImport] = useState('');
  const [parsedPreview, setParsedPreview] = useState<ParsedImportPayload | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const [conflictMode, setConflictMode] = useState<'create' | 'update'>('create');
  const [importing, setImporting] = useState(false);

  // Ebenen-Export & PDFme state
  const [hierarchyTree, setHierarchyTree] = useState<RunbookHierarchyNode | null>(null);
  const [treeLoading, setTreeLoading] = useState(false);
  const [levelPreset, setLevelPreset] = useState<ExportLevelPreset>('all');
  const [customSelectedIds, setCustomSelectedIds] = useState<string[]>([]);
  const [pdfProfile, setPdfProfile] = useState<RunbookPdfmeProfile>('master');
  const [pdfGroupTag, setPdfGroupTag] = useState(availableTags[0] ?? 'Offense');
  const [pdfTemplates, setPdfTemplates] = useState<PdfmeTemplateInfo[]>([]);
  const [pdfAvailable, setPdfAvailable] = useState<boolean>(false);
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>('');
  const [pdfBusy, setPdfBusy] = useState(false);
  const [exportStatus, setExportStatus] = useState<string | null>(null);

  // Grants state
  const [grants, setGrants] = useState<ResourceGrantRecord[]>([]);
  const [grantSpaceId, setGrantSpaceId] = useState('');

  const menuRef = useRef<HTMLDivElement>(null);

  const isConfiguratorOpen = exportModalOpen || externalConfiguratorOpen;

  const closeConfigurator = () => {
    setExportModalOpen(false);
    onCloseExternalConfigurator?.();
  };

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  useEffect(() => {
    if (!isConfiguratorOpen || !activeRunbook) return;
    let cancelled = false;
    setExportStatus(null);
    setTreeLoading(true);

    void Promise.all([
      runbookApi.getRunbookTree(ctx, activeRunbook.id).catch(() => null),
      pdfmeApi.listTemplates(ctx).catch(() => ({ available: false, templates: [] })),
    ]).then(([treeRes, pdfRes]) => {
      if (cancelled) return;
      if (treeRes?.tree) {
        setHierarchyTree(treeRes.tree);
        const allIds = collectAllDescendantIds(treeRes.tree);
        setCustomSelectedIds(allIds);
      } else {
        setHierarchyTree({
          runbook: activeRunbook,
          depth: 0,
          parentSlotId: null,
          parentSlotTitle: null,
          linkMode: null,
          inheritedStartTime: activeRunbook.startTime,
          budgetMinutes: null,
          plannedMinutes: 0,
          overBudgetMinutes: 0,
          children: [],
        });
        setCustomSelectedIds([]);
      }
      setPdfAvailable(pdfRes.available);
      setPdfTemplates(pdfRes.templates);
      if (pdfRes.templates[0]) setSelectedTemplateId(pdfRes.templates[0].id);
      setTreeLoading(false);
    });

    return () => {
      cancelled = true;
    };
  }, [isConfiguratorOpen, activeRunbook, ctx]);

  useEffect(() => {
    if (!shareModalOpen || !activeRunbook) return;
    void runbookApi
      .listGrants(ctx, activeRunbook.id)
      .then((res) => setGrants(res.grants))
      .catch(() => setGrants([]));
  }, [shareModalOpen, activeRunbook, ctx]);

  const externalProviders = listRegisteredRunbookExportProviders(
    activeRunbook ? 'runbook' : activeBlockDef ? 'block' : 'pack'
  );

  const currentSelection: ExportLevelSelection = {
    preset: levelPreset,
    includedRunbookIds: customSelectedIds,
  };

  const toggleCustomNode = (id: string) => {
    setLevelPreset('custom');
    setCustomSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleExportRunbookJson = (useTree = false) => {
    if (!activeRunbook) return;
    const env =
      useTree && hierarchyTree
        ? buildHierarchyExportEnvelope(hierarchyTree, customBlockDefs, currentSelection)
        : buildRunbookExportEnvelope(activeRunbook, customBlockDefs);
    triggerTextDownload(
      `${slugifyFilename(activeRunbook.title)}.runbook.json`,
      JSON.stringify(env, null, 2)
    );
    setMenuOpen(false);
    onNotice(`„${activeRunbook.title}“ als .runbook.json exportiert.`);
  };

  const handleExportRunbookMarkdown = (useTree = false) => {
    if (!activeRunbook) return;
    const md =
      useTree && hierarchyTree
        ? exportHierarchyToMarkdown(hierarchyTree, currentSelection)
        : exportRunbookToMarkdown(activeRunbook);
    triggerTextDownload(
      `${slugifyFilename(activeRunbook.title)}.runbook.md`,
      md,
      'text/markdown;charset=utf-8'
    );
    setMenuOpen(false);
    onNotice(`„${activeRunbook.title}“ als Markdown exportiert.`);
  };

  const handleHierarchyPrint = () => {
    if (!hierarchyTree) {
      window.print();
      return;
    }
    onPreparePrintTree?.({ tree: hierarchyTree, selection: currentSelection });
    closeConfigurator();
    setTimeout(() => {
      window.print();
    }, 80);
  };

  const handleExportBlockJson = () => {
    if (!activeBlockDef) return;
    const env = buildBlockExportEnvelope(activeBlockDef);
    triggerTextDownload(
      `${slugifyFilename(activeBlockDef.name, 'block')}.runbook-block.json`,
      JSON.stringify(env, null, 2)
    );
    setMenuOpen(false);
    onNotice(`Blocktyp „${activeBlockDef.name}“ exportiert.`);
  };

  const handleExportPackJson = () => {
    const templates = allRunbooks.filter((r) => r.kind === 'template');
    const env = buildPackExportEnvelope(
      `${ctx.space?.name ?? 'SidelineOS'} Runbook-Paket`,
      'Exportierte Blocktypen und Vorlagen',
      customBlockDefs,
      templates
    );
    triggerTextDownload(
      `${slugifyFilename(ctx.space?.name ?? 'sidelineos', 'runbook')}.runbook-pack.json`,
      JSON.stringify(env, null, 2)
    );
    setMenuOpen(false);
    onNotice(
      `Paket mit ${customBlockDefs.length} Blocktypen und ${templates.length} Vorlagen exportiert.`
    );
  };

  const handleParseText = (text: string) => {
    setRawImport(text);
    setImportError(null);
    if (!text.trim()) {
      setParsedPreview(null);
      return;
    }
    try {
      setParsedPreview(parseImportJson(text));
    } catch (err) {
      setParsedPreview(null);
      setImportError(err instanceof Error ? err.message : 'Ungültiges JSON-Format.');
    }
  };

  const handleFilePick = async (file: File | null) => {
    if (!file) return;
    const content = await file.text();
    handleParseText(content);
  };

  const handleConfirmImport = async () => {
    if (!parsedPreview) return;
    setImporting(true);
    setImportError(null);
    try {
      const res = await runbookApi.importJson(ctx, rawImport, conflictMode);
      await onImported();
      setImportModalOpen(false);
      setRawImport('');
      setParsedPreview(null);
      onNotice(
        `Import abgeschlossen: ${res.importedRunbooks.length} Runbook(s), ${res.importedBlocks.length} Blocktyp(en).`
      );
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Import fehlgeschlagen.');
    } finally {
      setImporting(false);
    }
  };

  const handlePdfAction = async (mode: 'direct' | 'handoff') => {
    if (!activeRunbook || !selectedTemplateId || !hierarchyTree) return;
    setPdfBusy(true);
    setExportStatus(null);
    try {
      const inputs = [
        buildHierarchyPdfmeInputs(hierarchyTree, pdfProfile, currentSelection, {
          spaceName: ctx.space?.name ?? 'Mein Bereich',
          groupTag: pdfProfile === 'group' ? pdfGroupTag : undefined,
        }),
      ];
      const fileName = `${slugifyFilename(activeRunbook.title)}-${pdfProfile}`;
      if (mode === 'direct') {
        const res = await pdfmeApi.renderDirectPdf(ctx, selectedTemplateId, fileName, inputs);
        if (!res.ok) {
          setExportStatus(res.message ?? 'PDF-Erstellung fehlgeschlagen.');
        } else if (res.blobUrl) {
          const a = document.createElement('a');
          a.href = res.blobUrl;
          a.download = `${fileName}.pdf`;
          document.body.appendChild(a);
          a.click();
          a.remove();
          setExportStatus(`Direkt-PDF „${fileName}.pdf“ heruntergeladen.`);
        } else {
          setExportStatus(res.message ?? `Direkt-PDF „${fileName}.pdf“ erstellt.`);
        }
      } else {
        const res = await pdfmeApi.createHandoff(ctx, selectedTemplateId, fileName, inputs);
        if (!res.ok) {
          setExportStatus(res.message ?? 'Handoff fehlgeschlagen.');
        } else {
          setExportStatus(
            res.message ??
              `Handoff erstellt (${res.handoffId ?? 'aktiv'}) · Ziel: ${res.redirectPath ?? 'pdfme'}`
          );
        }
      }
    } finally {
      setPdfBusy(false);
    }
  };

  const handleAddGrant = async () => {
    if (!activeRunbook || !grantSpaceId) return;
    const res = await runbookApi.addGrant(ctx, activeRunbook.id, `space:${grantSpaceId}`, 'read');
    setGrants((prev) => [...prev, res.grant]);
    setGrantSpaceId('');
    onNotice('Lesende Freigabe erteilt.');
  };

  const handleRevokeGrant = async (grantee: string) => {
    if (!activeRunbook) return;
    await runbookApi.revokeGrant(ctx, activeRunbook.id, grantee);
    setGrants((prev) => prev.filter((g) => g.granteePrincipal !== grantee));
  };

  const allDescendants = hierarchyTree ? flattenHierarchyDescendants(hierarchyTree) : [];
  const selectedDescendants = hierarchyTree
    ? collectSelectedDescendants(hierarchyTree, currentSelection)
    : [];

  return (
    <>
      <div className="relative sl-rb-no-print" ref={menuRef}>
        <button
          type="button"
          onClick={() => setMenuOpen((o) => !o)}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-sl-border bg-sl-surface text-sl-heading hover:bg-sl-surface-2 whitespace-nowrap shrink-0 sl-rb-transition"
        >
          <Download className="w-3.5 h-3.5" />
          Import / Export
          <ChevronDown className="w-3.5 h-3.5 text-sl-muted" />
        </button>

        {menuOpen && (
          <div className="absolute right-0 mt-1.5 w-76 rounded-lg border border-sl-border bg-sl-surface shadow-lg py-1.5 z-40 text-xs">
            <div className="px-3 py-1 text-[11px] font-semibold text-sl-muted">
              Drucken &amp; Export
            </div>
            <button
              type="button"
              disabled={!activeRunbook}
              onClick={() => {
                setMenuOpen(false);
                setExportModalOpen(true);
              }}
              className="w-full px-3 py-2 text-left flex items-center justify-between gap-2 hover:bg-sl-surface-2 disabled:opacity-45 disabled:hover:bg-transparent"
            >
              <span className="inline-flex items-center gap-2 text-sl-heading font-medium">
                <Layers className="w-3.5 h-3.5 text-sl-accent" />
                Drucken &amp; Ebenen-Export (PDF / Druck / MD)
              </span>
              {!activeRunbook && <span className="text-[10px] text-sl-muted">Plan wählen</span>}
            </button>
            <button
              type="button"
              disabled={!activeRunbook}
              onClick={() => handleExportRunbookJson(false)}
              className="w-full px-3 py-2 text-left flex items-center justify-between gap-2 hover:bg-sl-surface-2 disabled:opacity-45 disabled:hover:bg-transparent"
            >
              <span className="inline-flex items-center gap-2 text-sl-heading">
                <FileJson className="w-3.5 h-3.5 text-sl-muted" />
                Aktuelle Ebene (.runbook.json)
              </span>
              {!activeRunbook && <span className="text-[10px] text-sl-muted">Plan wählen</span>}
            </button>
            <button
              type="button"
              disabled={!activeRunbook}
              onClick={() => handleExportRunbookMarkdown(false)}
              className="w-full px-3 py-2 text-left flex items-center justify-between gap-2 hover:bg-sl-surface-2 disabled:opacity-45 disabled:hover:bg-transparent"
            >
              <span className="inline-flex items-center gap-2 text-sl-heading">
                <FileText className="w-3.5 h-3.5 text-sl-muted" />
                Aktuelle Ebene (.runbook.md)
              </span>
              {!activeRunbook && <span className="text-[10px] text-sl-muted">Plan wählen</span>}
            </button>
            <button
              type="button"
              disabled={!activeBlockDef}
              onClick={handleExportBlockJson}
              className="w-full px-3 py-2 text-left flex items-center justify-between gap-2 hover:bg-sl-surface-2 disabled:opacity-45 disabled:hover:bg-transparent"
            >
              <span className="inline-flex items-center gap-2 text-sl-heading">
                <FileJson className="w-3.5 h-3.5 text-sl-muted" />
                Blocktyp (.runbook-block.json)
              </span>
              {!activeBlockDef && <span className="text-[10px] text-sl-muted">Im Baukasten</span>}
            </button>
            <button
              type="button"
              onClick={handleExportPackJson}
              className="w-full px-3 py-2 text-left flex items-center justify-between gap-2 hover:bg-sl-surface-2"
            >
              <span className="inline-flex items-center gap-2 text-sl-heading">
                <Package className="w-3.5 h-3.5 text-sl-muted" />
                Block- &amp; Vorlagen-Paket (.runbook-pack.json)
              </span>
            </button>

            {externalProviders.length > 0 && (
              <>
                <div className="my-1 border-t border-sl-border" />
                <div className="px-3 py-1 text-[11px] font-semibold text-sl-muted">
                  Registrierte Export-Provider
                </div>
                {externalProviders.map((prov) => (
                  <button
                    key={prov.id}
                    type="button"
                    onClick={async () => {
                      setMenuOpen(false);
                      const res = await prov.execute({
                        mode: activeRunbook ? 'runbook' : activeBlockDef ? 'block' : 'pack',
                        runbook: activeRunbook,
                        blockDefinitions: customBlockDefs,
                        spaceName: ctx.space?.name ?? 'SidelineOS',
                        runtime: {
                          scopeType: ctx.activeScope.type,
                          scopeId: ctx.space?.id ?? ctx.user.uuid,
                          spaceId: ctx.space?.id ?? null,
                          isArchived: ctx.space?.status === 'ARCHIVED',
                          isLocked: ctx.space?.status === 'LOCKED',
                        },
                      });
                      if (res?.message) onNotice(res.message);
                    }}
                    className="w-full px-3 py-2 text-left flex items-center gap-2 text-sl-heading hover:bg-sl-surface-2"
                  >
                    <ExternalLink className="w-3.5 h-3.5 text-sl-muted" />
                    {prov.label}
                  </button>
                ))}
              </>
            )}

            <div className="my-1 border-t border-sl-border" />
            <div className="px-3 py-1 text-[11px] font-semibold text-sl-muted">Import</div>
            <button
              type="button"
              disabled={ctx.isReadOnly}
              onClick={() => {
                setMenuOpen(false);
                setImportModalOpen(true);
              }}
              className="w-full px-3 py-2 text-left flex items-center justify-between gap-2 hover:bg-sl-surface-2 disabled:opacity-45 disabled:hover:bg-transparent"
            >
              <span className="inline-flex items-center gap-2 text-sl-heading">
                <Upload className="w-3.5 h-3.5 text-sl-muted" />
                Runbook, Block oder Paket (.json)
              </span>
              {ctx.isReadOnly && <span className="text-[10px] text-sl-muted">Lesemodus</span>}
            </button>

            <div className="my-1 border-t border-sl-border" />
            <div className="px-3 py-1 text-[11px] font-semibold text-sl-muted">
              Freigabe &amp; Übertragen
            </div>
            <button
              type="button"
              disabled={!activeRunbook || ctx.isReadOnly}
              onClick={() => {
                setMenuOpen(false);
                setShareModalOpen(true);
              }}
              className="w-full px-3 py-2 text-left flex items-center justify-between gap-2 hover:bg-sl-surface-2 disabled:opacity-45 disabled:hover:bg-transparent"
            >
              <span className="inline-flex items-center gap-2 text-sl-heading">
                <Share2 className="w-3.5 h-3.5 text-sl-muted" />
                Freigaben verwalten (Grants)
              </span>
              {(!activeRunbook || ctx.isReadOnly) && (
                <span className="text-[10px] text-sl-muted">
                  {ctx.isReadOnly ? 'Lesemodus' : 'Plan wählen'}
                </span>
              )}
            </button>
          </div>
        )}
      </div>

      {/* Modal 1: JSON-Import */}
      {importModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 sl-rb-no-print">
          <div className="w-full max-w-xl rounded-xl border border-sl-border bg-sl-surface shadow-xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-sl-border">
              <h3 className="sl-rb-display text-base font-semibold text-sl-heading">
                Runbook, Baustein oder Paket importieren
              </h3>
              <button
                type="button"
                onClick={() => setImportModalOpen(false)}
                className="p-1 text-sl-muted hover:text-sl-heading"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-4 text-xs">
              <div>
                <label className="block font-medium text-sl-heading mb-1.5">
                  Datei wählen (.runbook.json, .runbook-block.json, .runbook-pack.json)
                </label>
                <input
                  type="file"
                  accept=".json"
                  onChange={(e) => void handleFilePick(e.target.files?.[0] ?? null)}
                  className="block w-full text-xs text-sl-muted file:mr-3 file:py-1.5 file:px-3 file:rounded-md file:border file:border-sl-border file:bg-sl-surface-2 file:text-sl-heading"
                />
              </div>

              <div>
                <label className="block font-medium text-sl-heading mb-1.5">
                  Oder JSON direkt einfügen
                </label>
                <textarea
                  rows={6}
                  value={rawImport}
                  onChange={(e) => handleParseText(e.target.value)}
                  placeholder='{"schema": "sidelineos-runbook-block/v1", ...}'
                  className="w-full p-2.5 sl-rb-mono text-xs rounded-md border border-sl-border bg-sl-canvas text-sl-text"
                />
              </div>

              {importError && (
                <div className="p-3 rounded-md border border-red-500/40 bg-red-500/10 text-red-600">
                  {importError}
                </div>
              )}

              {parsedPreview && (
                <div className="p-3 rounded-md border border-sl-border bg-sl-surface-2 space-y-2">
                  <div className="font-semibold text-sl-heading">Validierung erfolgreich</div>
                  {parsedPreview.kind === 'runbook' && (
                    <p className="text-sl-text">
                      Runbook <strong>{parsedPreview.data.runbook.title}</strong> (
                      {parsedPreview.data.runbook.slots.length} Slots,{' '}
                      {parsedPreview.data.blockDefinitions.length} eingebettete Blocktypen).
                    </p>
                  )}
                  {parsedPreview.kind === 'block' && (
                    <p className="text-sl-text">
                      Blocktyp <strong>{parsedPreview.data.blockDefinition.name}</strong> (
                      <span className="sl-rb-mono">{parsedPreview.data.blockDefinition.slug}</span>).
                    </p>
                  )}
                  {parsedPreview.kind === 'pack' && (
                    <p className="text-sl-text">
                      Paket <strong>{parsedPreview.data.packName}</strong>:{' '}
                      {parsedPreview.data.blockDefinitions.length} Blocktypen,{' '}
                      {parsedPreview.data.runbooks.length} Runbook-Vorlagen.
                    </p>
                  )}
                  <div className="flex items-center gap-3 pt-1">
                    <span className="text-sl-muted">Bei gleichem Block-Slug:</span>
                    <label className="inline-flex items-center gap-1 cursor-pointer">
                      <input
                        type="radio"
                        checked={conflictMode === 'create'}
                        onChange={() => setConflictMode('create')}
                      />
                      Neu anlegen
                    </label>
                    <label className="inline-flex items-center gap-1 cursor-pointer">
                      <input
                        type="radio"
                        checked={conflictMode === 'update'}
                        onChange={() => setConflictMode('update')}
                      />
                      Bestehenden aktualisieren
                    </label>
                  </div>
                </div>
              )}
            </div>
            <div className="flex justify-end gap-2 px-5 py-3.5 border-t border-sl-border bg-sl-surface-2/50">
              <button
                type="button"
                onClick={() => setImportModalOpen(false)}
                className="px-3 py-1.5 text-xs text-sl-muted hover:text-sl-heading"
              >
                Abbrechen
              </button>
              <button
                type="button"
                disabled={!parsedPreview || importing}
                onClick={() => void handleConfirmImport()}
                className="px-4 py-1.5 text-xs font-medium rounded-md bg-sl-accent text-white hover:opacity-90 disabled:opacity-45"
              >
                {importing ? 'Importiert …' : 'Import ausführen'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal 2: Ebenen-gesteuerter Druck- & Export-Konfigurator */}
      {isConfiguratorOpen && activeRunbook && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 sl-rb-no-print">
          <div className="w-full max-w-2xl max-h-[90vh] flex flex-col rounded-xl border border-sl-border bg-sl-surface shadow-xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-sl-border">
              <div>
                <h3 className="sl-rb-display text-base font-semibold text-sl-heading">
                  Drucken &amp; Ebenen-Export · {activeRunbook.title}
                </h3>
                <p className="text-xs text-sl-muted">
                  Steuere genau, welche Ebenen und Unter-Runbooks gedruckt oder exportiert werden.
                </p>
              </div>
              <button
                type="button"
                onClick={closeConfigurator}
                className="p-1 text-sl-muted hover:text-sl-heading"
                aria-label="Schließen"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-5 text-xs overflow-y-auto">
              {/* Schritt 1: Ebenen-Auswahl */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <label className="font-semibold text-sl-heading">
                    1. Ebenen &amp; Unter-Runbooks wählen
                  </label>
                  {hierarchyTree && (
                    <span className="text-[11px] text-sl-muted">
                      Aktiv: <strong className="text-sl-heading">{describeExportSelection(hierarchyTree, currentSelection)}</strong>
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {(
                    [
                      { id: 'overview', title: 'Nur Übersicht', desc: 'Ebene 0 kompakt' },
                      { id: 'depth1', title: 'Ebene 0 + 1', desc: 'Hauptplan + Gruppen' },
                      { id: 'all', title: 'Alle Ebenen', desc: 'Kompletter Baum' },
                      { id: 'custom', title: 'Individuell', desc: 'Einzeln anwählen' },
                    ] as const
                  ).map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => setLevelPreset(p.id)}
                      className={`p-2.5 rounded-lg border text-left sl-rb-transition ${
                        levelPreset === p.id
                          ? 'border-sl-accent bg-sl-surface-2'
                          : 'border-sl-border bg-sl-canvas hover:border-sl-heading'
                      }`}
                    >
                      <div className="font-semibold text-sl-heading">{p.title}</div>
                      <div className="text-[11px] text-sl-muted mt-0.5">{p.desc}</div>
                    </button>
                  ))}
                </div>

                {treeLoading ? (
                  <div className="p-3 rounded-md border border-sl-border bg-sl-surface-2 text-sl-muted">
                    Lade Unter-Runbook-Struktur …
                  </div>
                ) : allDescendants.length === 0 ? (
                  <div className="p-3 rounded-md border border-dashed border-sl-border text-sl-muted">
                    Dieses Runbook enthält aktuell keine verknüpften Unter-Runbooks (Ebene 0).
                  </div>
                ) : (
                  <div className="rounded-lg border border-sl-border bg-sl-canvas p-3 space-y-2">
                    <div className="flex items-center justify-between text-[11px] text-sl-muted">
                      <span>Enthaltene Unter-Runbooks ({allDescendants.length})</span>
                      <span>
                        {selectedDescendants.length} von {allDescendants.length} im Export enthalten
                      </span>
                    </div>
                    <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1">
                      {allDescendants.map((node) => {
                        const checked =
                          levelPreset === 'all'
                            ? true
                            : levelPreset === 'overview'
                              ? false
                              : levelPreset === 'depth1'
                                ? node.depth <= 1
                                : customSelectedIds.includes(node.runbook.id);

                        return (
                          <label
                            key={node.runbook.id}
                            className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded border border-sl-border/80 bg-sl-surface cursor-pointer hover:border-sl-accent"
                            style={{ marginLeft: `${(node.depth - 1) * 16}px` }}
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => toggleCustomNode(node.runbook.id)}
                                className="rounded border-sl-border"
                              />
                              <span className="sl-rb-mono text-[10px] text-sl-accent font-semibold shrink-0">
                                E{node.depth}
                              </span>
                              <span className="font-medium text-sl-heading truncate">
                                {node.runbook.title}
                              </span>
                              {node.parentSlotTitle && (
                                <span className="text-[11px] text-sl-muted truncate hidden sm:inline">
                                  ({node.parentSlotTitle})
                                </span>
                              )}
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0 sl-rb-mono text-[11px] text-sl-muted">
                              <span>{node.runbook.slots.length} Slots</span>
                              <span>·</span>
                              <span>{node.plannedMinutes} Min</span>
                              {node.overBudgetMinutes > 0 && (
                                <span
                                  className="text-amber-600 inline-flex items-center gap-0.5"
                                  title="Zeitbudget überschritten"
                                >
                                  <AlertTriangle className="w-3 h-3" />+{node.overBudgetMinutes}
                                </span>
                              )}
                            </div>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>

              {/* Schritt 2: Ansichtsprofil & pdfme */}
              <div className="space-y-2.5 pt-3 border-t border-sl-border">
                <label className="font-semibold text-sl-heading block">
                  2. Ansichtsprofil (für pdfme PDF-Export)
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {(
                    [
                      { id: 'master', title: 'Master-Plan', desc: 'Alle Tracks & Coach-Notizen' },
                      { id: 'group', title: 'Gruppen-Plan', desc: 'Gefiltert je Positionsgruppe' },
                      { id: 'notice', title: 'Aushang', desc: 'Öffentliche Zeiten für Kabine' },
                    ] as const
                  ).map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => setPdfProfile(p.id)}
                      className={`p-2.5 rounded-lg border text-left sl-rb-transition ${
                        pdfProfile === p.id
                          ? 'border-sl-accent bg-sl-surface-2'
                          : 'border-sl-border bg-sl-canvas hover:border-sl-heading'
                      }`}
                    >
                      <div className="font-semibold text-sl-heading">{p.title}</div>
                      <div className="text-[11px] text-sl-muted mt-0.5">{p.desc}</div>
                    </button>
                  ))}
                </div>

                {pdfProfile === 'group' && (
                  <div className="space-y-1">
                    <label className="font-medium text-sl-heading block">Zielgruppe</label>
                    <select
                      value={pdfGroupTag}
                      onChange={(e) => setPdfGroupTag(e.target.value)}
                      className="w-full px-3 py-2 rounded-md border border-sl-border bg-sl-canvas text-sl-text"
                    >
                      {availableTags.map((t) => (
                        <option key={t} value={t}>
                          {t}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {pdfAvailable && pdfTemplates.length > 0 ? (
                  <div className="space-y-1">
                    <label className="font-medium text-sl-heading block">
                      PDF-Vorlage (`module=runbook`)
                    </label>
                    <select
                      value={selectedTemplateId}
                      onChange={(e) => setSelectedTemplateId(e.target.value)}
                      className="w-full px-3 py-2 rounded-md border border-sl-border bg-sl-canvas text-sl-text"
                    >
                      {pdfTemplates.map((tpl) => (
                        <option key={tpl.id} value={tpl.id}>
                          {tpl.name} ({tpl.scopeType === 'space' ? 'Bereich' : 'Persönlich'})
                        </option>
                      ))}
                    </select>
                  </div>
                ) : (
                  <div className="p-2.5 rounded-md border border-sl-border bg-sl-surface-2 text-sl-muted">
                    Kein aktives <strong>pdfme</strong>-Template für <span className="sl-rb-mono">runbook</span> gefunden.
                    Browser-Druck, Markdown und JSON stehen direkt mit deiner Ebenen-Auswahl bereit.
                  </div>
                )}
              </div>

              {exportStatus && (
                <div className="p-3 rounded-md border border-sl-border bg-sl-surface-2 text-sl-heading">
                  {exportStatus}
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-3.5 border-t border-sl-border bg-sl-surface-2/50">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={treeLoading}
                  onClick={handleHierarchyPrint}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-sl-border bg-sl-surface text-sl-heading hover:border-sl-accent whitespace-nowrap shrink-0"
                >
                  <Printer className="w-3.5 h-3.5" />
                  Druckansicht
                </button>
                <button
                  type="button"
                  disabled={treeLoading}
                  onClick={() => handleExportRunbookMarkdown(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-sl-border bg-sl-surface text-sl-heading hover:border-sl-accent whitespace-nowrap shrink-0"
                >
                  <FileText className="w-3.5 h-3.5" />
                  Markdown
                </button>
                <button
                  type="button"
                  disabled={treeLoading}
                  onClick={() => handleExportRunbookJson(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-sl-border bg-sl-surface text-sl-heading hover:border-sl-accent whitespace-nowrap shrink-0"
                >
                  <FileJson className="w-3.5 h-3.5" />
                  JSON
                </button>
              </div>

              <div className="flex items-center gap-2">
                {pdfAvailable && pdfTemplates.length > 0 && (
                  <>
                    <button
                      type="button"
                      disabled={pdfBusy || treeLoading}
                      onClick={() => void handlePdfAction('handoff')}
                      className="px-3 py-1.5 text-xs font-medium rounded-md border border-sl-border bg-sl-surface text-sl-heading hover:bg-sl-canvas disabled:opacity-45 whitespace-nowrap shrink-0"
                    >
                      In pdfme öffnen
                    </button>
                    <button
                      type="button"
                      disabled={pdfBusy || treeLoading}
                      onClick={() => void handlePdfAction('direct')}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md bg-sl-accent text-white hover:opacity-90 disabled:opacity-45 whitespace-nowrap shrink-0"
                    >
                      <FileDown className="w-3.5 h-3.5" />
                      {pdfBusy ? 'Erzeugt PDF …' : 'Direkt-PDF'}
                    </button>
                  </>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal 3: Principal-Freigaben (`ctx.grants`) */}
      {shareModalOpen && activeRunbook && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 sl-rb-no-print">
          <div className="w-full max-w-md rounded-xl border border-sl-border bg-sl-surface shadow-xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-sl-border">
              <h3 className="sl-rb-display text-base font-semibold text-sl-heading">
                Freigaben · {activeRunbook.title}
              </h3>
              <button
                type="button"
                onClick={() => setShareModalOpen(false)}
                className="p-1 text-sl-muted hover:text-sl-heading"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-4 text-xs">
              <div className="flex items-center gap-2">
                <select
                  value={grantSpaceId}
                  onChange={(e) => setGrantSpaceId(e.target.value)}
                  className="flex-1 px-2.5 py-2 rounded-md border border-sl-border bg-sl-canvas text-sl-text"
                >
                  <option value="">Bereich zum Teilen wählen …</option>
                  {ctx.memberSpaces
                    .filter((s) => s.spaceId !== ctx.space?.id)
                    .map((s) => (
                      <option key={s.spaceId} value={s.spaceId}>
                        {s.name}
                      </option>
                    ))}
                </select>
                <button
                  type="button"
                  disabled={!grantSpaceId}
                  onClick={() => void handleAddGrant()}
                  className="px-3 py-2 rounded-md bg-sl-accent text-white font-medium disabled:opacity-45 whitespace-nowrap shrink-0"
                >
                  Freigeben
                </button>
              </div>

              {grants.length === 0 ? (
                <p className="text-sl-muted">Noch keine bereichsübergreifenden Freigaben aktiv.</p>
              ) : (
                <ul className="space-y-1.5">
                  {grants.map((g) => (
                    <li
                      key={g.id}
                      className="flex items-center justify-between px-3 py-2 rounded border border-sl-border bg-sl-surface-2"
                    >
                      <span className="sl-rb-mono text-sl-heading">{g.granteePrincipal}</span>
                      <button
                        type="button"
                        onClick={() => void handleRevokeGrant(g.granteePrincipal)}
                        className="text-red-600 hover:underline"
                      >
                        Widerrufen
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}

import { useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  Download,
  ExternalLink,
  FileDown,
  FileJson,
  FileText,
  Package,
  Printer,
  Share2,
  Upload,
  X,
} from 'lucide-react';
import type { PluginLaufzeitKontext, ResourceGrantRecord } from '@sidelineos/plugin-sdk';
import {
  buildBlockExportEnvelope,
  buildPackExportEnvelope,
  buildPdfmeInputs,
  buildRunbookExportEnvelope,
  exportRunbookToMarkdown,
  listRegisteredRunbookExportProviders,
  parseImportJson,
  slugifyFilename,
  type ParsedImportPayload,
} from '../../domain/importExport';
import type {
  BlockDefinition,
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
  onImported: () => Promise<void>;
  onNotice: (msg: string) => void;
}

/**
 * Einheitliches Import / Export-Menü über alle Ansichten hinweg (analog SidelineOS-playbook):
 * Nicht verfügbare Aktionen bleiben sichtbar, sind jedoch klar deaktiviert mit Hinweis.
 */
export function ImportExportMenu({
  ctx,
  activeRunbook,
  activeBlockDef,
  allRunbooks,
  customBlockDefs,
  availableTags,
  onImported,
  onNotice,
}: ImportExportMenuProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [pdfModalOpen, setPdfModalOpen] = useState(false);
  const [shareModalOpen, setShareModalOpen] = useState(false);

  // Import state
  const [rawImport, setRawImport] = useState('');
  const [parsedPreview, setParsedPreview] = useState<ParsedImportPayload | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const [conflictMode, setConflictMode] = useState<'create' | 'update'>('create');
  const [importing, setImporting] = useState(false);

  // PDFme state
  const [pdfProfile, setPdfProfile] = useState<RunbookPdfmeProfile>('master');
  const [pdfGroupTag, setPdfGroupTag] = useState(availableTags[0] ?? 'Offense');
  const [pdfTemplates, setPdfTemplates] = useState<PdfmeTemplateInfo[]>([]);
  const [pdfAvailable, setPdfAvailable] = useState<boolean>(false);
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>('');
  const [pdfBusy, setPdfBusy] = useState(false);
  const [pdfStatus, setPdfStatus] = useState<string | null>(null);

  // Grants state
  const [grants, setGrants] = useState<ResourceGrantRecord[]>([]);
  const [grantSpaceId, setGrantSpaceId] = useState('');

  const menuRef = useRef<HTMLDivElement>(null);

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
    if (!pdfModalOpen) return;
    setPdfStatus(null);
    void pdfmeApi.listTemplates(ctx).then((res) => {
      setPdfAvailable(res.available);
      setPdfTemplates(res.templates);
      if (res.templates[0]) setSelectedTemplateId(res.templates[0].id);
    });
  }, [pdfModalOpen, ctx]);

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

  const handleExportRunbookJson = () => {
    if (!activeRunbook) return;
    const env = buildRunbookExportEnvelope(activeRunbook, customBlockDefs);
    triggerTextDownload(
      `${slugifyFilename(activeRunbook.title)}.runbook.json`,
      JSON.stringify(env, null, 2)
    );
    setMenuOpen(false);
    onNotice(`„${activeRunbook.title}“ als .runbook.json exportiert.`);
  };

  const handleExportRunbookMarkdown = () => {
    if (!activeRunbook) return;
    const md = exportRunbookToMarkdown(activeRunbook);
    triggerTextDownload(
      `${slugifyFilename(activeRunbook.title)}.runbook.md`,
      md,
      'text/markdown;charset=utf-8'
    );
    setMenuOpen(false);
    onNotice(`„${activeRunbook.title}“ als Markdown exportiert.`);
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
    if (!activeRunbook || !selectedTemplateId) return;
    setPdfBusy(true);
    setPdfStatus(null);
    try {
      const inputs = [
        buildPdfmeInputs(activeRunbook, pdfProfile, {
          spaceName: ctx.space?.name ?? 'Mein Bereich',
          groupTag: pdfProfile === 'group' ? pdfGroupTag : undefined,
        }),
      ];
      const fileName = `${slugifyFilename(activeRunbook.title)}-${pdfProfile}`;
      if (mode === 'direct') {
        const res = await pdfmeApi.renderDirectPdf(ctx, selectedTemplateId, fileName, inputs);
        if (!res.ok) {
          setPdfStatus(res.message ?? 'PDF-Erstellung fehlgeschlagen.');
        } else if (res.blobUrl) {
          const a = document.createElement('a');
          a.href = res.blobUrl;
          a.download = `${fileName}.pdf`;
          document.body.appendChild(a);
          a.click();
          a.remove();
          setPdfStatus(`Direkt-PDF „${fileName}.pdf“ heruntergeladen.`);
        } else {
          setPdfStatus(res.message ?? `Direkt-PDF „${fileName}.pdf“ erstellt.`);
        }
      } else {
        const res = await pdfmeApi.createHandoff(ctx, selectedTemplateId, fileName, inputs);
        if (!res.ok) {
          setPdfStatus(res.message ?? 'Handoff fehlgeschlagen.');
        } else {
          setPdfStatus(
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
          <div className="absolute right-0 mt-1.5 w-72 rounded-lg border border-sl-border bg-sl-surface shadow-lg py-1.5 z-40 text-xs">
            <div className="px-3 py-1 text-[11px] font-semibold text-sl-muted">
              Export &amp; Drucken
            </div>
            <button
              type="button"
              disabled={!activeRunbook}
              onClick={() => {
                setMenuOpen(false);
                setPdfModalOpen(true);
              }}
              className="w-full px-3 py-2 text-left flex items-center justify-between gap-2 hover:bg-sl-surface-2 disabled:opacity-45 disabled:hover:bg-transparent"
            >
              <span className="inline-flex items-center gap-2 text-sl-heading">
                <FileDown className="w-3.5 h-3.5 text-sl-muted" />
                PDF-Export (pdfme)
              </span>
              {!activeRunbook && <span className="text-[10px] text-sl-muted">Plan wählen</span>}
            </button>
            <button
              type="button"
              disabled={!activeRunbook}
              onClick={() => {
                setMenuOpen(false);
                window.print();
              }}
              className="w-full px-3 py-2 text-left flex items-center justify-between gap-2 hover:bg-sl-surface-2 disabled:opacity-45 disabled:hover:bg-transparent"
            >
              <span className="inline-flex items-center gap-2 text-sl-heading">
                <Printer className="w-3.5 h-3.5 text-sl-muted" />
                Browser-Druckansicht
              </span>
              {!activeRunbook && <span className="text-[10px] text-sl-muted">Plan wählen</span>}
            </button>
            <button
              type="button"
              disabled={!activeRunbook}
              onClick={handleExportRunbookJson}
              className="w-full px-3 py-2 text-left flex items-center justify-between gap-2 hover:bg-sl-surface-2 disabled:opacity-45 disabled:hover:bg-transparent"
            >
              <span className="inline-flex items-center gap-2 text-sl-heading">
                <FileJson className="w-3.5 h-3.5 text-sl-muted" />
                Runbook (.runbook.json)
              </span>
              {!activeRunbook && <span className="text-[10px] text-sl-muted">Plan wählen</span>}
            </button>
            <button
              type="button"
              disabled={!activeRunbook}
              onClick={handleExportRunbookMarkdown}
              className="w-full px-3 py-2 text-left flex items-center justify-between gap-2 hover:bg-sl-surface-2 disabled:opacity-45 disabled:hover:bg-transparent"
            >
              <span className="inline-flex items-center gap-2 text-sl-heading">
                <FileText className="w-3.5 h-3.5 text-sl-muted" />
                Ablaufplan (.runbook.md)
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
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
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

      {/* Modal 2: pdfme Export (Master-Plan, Gruppen-/Spieler-Plan, Aushang) */}
      {pdfModalOpen && activeRunbook && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-xl rounded-xl border border-sl-border bg-sl-surface shadow-xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-sl-border">
              <div>
                <h3 className="sl-rb-display text-base font-semibold text-sl-heading">
                  Als PDF exportieren (SidelineOS pdfme)
                </h3>
                <p className="text-xs text-sl-muted">
                  Wähle Perspektive und Vorlage — Direkt-PDF oder Nachbearbeitung im pdfme-Editor.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPdfModalOpen(false)}
                className="p-1 text-sl-muted hover:text-sl-heading"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs">
              <div className="space-y-1.5">
                <label className="font-medium text-sl-heading block">Ansichtsprofil</label>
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
                      className={`p-3 rounded-lg border text-left sl-rb-transition ${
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
              </div>

              {pdfProfile === 'group' && (
                <div className="space-y-1.5">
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
                <div className="space-y-1.5">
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
                <div className="p-3 rounded-md border border-sl-border bg-sl-surface-2 text-sl-muted">
                  Das Modul <strong>pdfme</strong> stellt aktuell keine Vorlage mit Modul-Tag{' '}
                  <span className="sl-rb-mono">runbook</span> bereit. Du kannst stattdessen direkt
                  die Browser-Druckansicht nutzen.
                </div>
              )}

              {pdfStatus && (
                <div className="p-3 rounded-md border border-sl-border bg-sl-surface-2 text-sl-heading">
                  {pdfStatus}
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-3.5 border-t border-sl-border bg-sl-surface-2/50">
              <button
                type="button"
                onClick={() => {
                  setPdfModalOpen(false);
                  window.print();
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-sl-border bg-sl-surface text-sl-heading hover:bg-sl-canvas"
              >
                <Printer className="w-3.5 h-3.5" />
                Druckansicht
              </button>

              <div className="flex items-center gap-2">
                {pdfAvailable && pdfTemplates.length > 0 && (
                  <>
                    <button
                      type="button"
                      disabled={pdfBusy}
                      onClick={() => void handlePdfAction('handoff')}
                      className="px-3 py-1.5 text-xs font-medium rounded-md border border-sl-border bg-sl-surface text-sl-heading hover:bg-sl-canvas disabled:opacity-45 whitespace-nowrap shrink-0"
                    >
                      In pdfme nachbearbeiten
                    </button>
                    <button
                      type="button"
                      disabled={pdfBusy}
                      onClick={() => void handlePdfAction('direct')}
                      className="px-4 py-1.5 text-xs font-medium rounded-md bg-sl-accent text-white hover:opacity-90 disabled:opacity-45 whitespace-nowrap shrink-0"
                    >
                      {pdfBusy ? 'Erzeugt PDF …' : 'Direkt-PDF erstellen'}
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
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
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

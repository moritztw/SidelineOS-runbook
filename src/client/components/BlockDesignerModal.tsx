import { useState } from 'react';
import { Download, Plus, Trash2, X } from 'lucide-react';
import type { PluginLaufzeitKontext } from '@sidelineos/plugin-sdk';
import {
  ALLOWED_BLOCK_ACCENTS,
  ALLOWED_BLOCK_ICONS,
  ALLOWED_BLOCK_LAYOUTS,
  createDefaultRules,
  createId,
  slugifyBlockKey,
} from '../../domain/blocks';
import { buildBlockExportEnvelope, slugifyFilename } from '../../domain/importExport';
import type {
  BlockDefinition,
  BlockFieldKind,
  BlockFieldSpec,
  BlockIconName,
  BlockPayload,
  BlockPlacement,
  BlockVisualAccent,
  BlockVisualLayout,
  DurationMode,
} from '../../domain/types';
import { BlockContentCard, renderBlockIcon, type AvailableMemberOption } from './BlockRenderer';

interface BlockDesignerModalProps {
  ctx: PluginLaufzeitKontext;
  initial?: Partial<BlockDefinition> | null;
  availableTags: string[];
  availableMembers: AvailableMemberOption[];
  memberNamesByUuid: Record<string, string>;
  onSave: (def: Partial<BlockDefinition>) => Promise<void>;
  onClose: () => void;
}

const LAYOUT_LABELS: Record<BlockVisualLayout, string> = {
  card: 'Kompakt-Karte',
  document: 'Dokument-Abschnitt',
  checklist: 'Checklisten-Fokus',
  grid: 'Zweispaltiges Raster',
};

const ACCENT_LABELS: Record<BlockVisualAccent, string> = {
  neutral: 'Neutral',
  accent: 'Primär-Akzent',
  info: 'Info',
  success: 'Erfolg / Check',
  warning: 'Hinweis',
};

const FIELD_KIND_LABELS: Record<BlockFieldKind, string> = {
  richtext: 'Freitext / Notizen',
  checklist: 'Checkliste',
  table: 'Tabelle (Spalten/Zeilen)',
  meta: 'Steckbrief (Schlüssel/Wert)',
};

export function triggerTextDownload(filename: string, content: string, mime = 'application/json') {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function BlockDesignerModal({
  ctx,
  initial,
  availableTags,
  availableMembers,
  memberNamesByUuid,
  onSave,
  onClose,
}: BlockDesignerModalProps) {
  const [name, setName] = useState(initial?.name ?? '');
  const [description, setDescription] = useState(initial?.description ?? '');
  const [placement, setPlacement] = useState<BlockPlacement>(initial?.placement ?? 'both');
  const [layout, setLayout] = useState<BlockVisualLayout>(initial?.visual?.layout ?? 'card');
  const [accent, setAccent] = useState<BlockVisualAccent>(initial?.visual?.accent ?? 'neutral');
  const [icon, setIcon] = useState<BlockIconName>(initial?.visual?.icon ?? 'clipboard-check');
  const [highlightOnPrint, setHighlightOnPrint] = useState(
    Boolean(initial?.visual?.highlightOnPrint)
  );
  const [durationMode, setDurationMode] = useState<DurationMode>(
    initial?.defaultDurationMode ?? 'fixed_duration'
  );
  const [durationMinutes, setDurationMinutes] = useState<number>(
    initial?.defaultDurationMinutes ?? 15
  );
  const [fields, setFields] = useState<BlockFieldSpec[]>(
    initial?.fields && initial.fields.length > 0
      ? initial.fields
      : [
          { id: 'f_text', kind: 'richtext', label: 'Aufgabenbeschreibung' },
          { id: 'f_chk', kind: 'checklist', label: 'Checkpunkte' },
        ]
  );
  const [defaultPayload, setDefaultPayload] = useState<BlockPayload>(
    initial?.defaultPayload ?? {
      richtext: 'Kurze Beschreibung der wiederkehrenden Aufgabe …',
      checklist: [
        { id: createId('chk'), text: 'Erster Prüfpunkt', checked: false },
        { id: createId('chk'), text: 'Zweiter Prüfpunkt', checked: false },
      ],
    }
  );
  const [defaultRules, setDefaultRules] = useState(initial?.defaultRules ?? createDefaultRules());
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const previewDef: BlockDefinition = {
    id: initial?.id ?? 'preview',
    slug: initial?.slug ?? slugifyBlockKey(name || 'mein_baustein'),
    name: name || 'Neuer Baustein',
    description,
    placement,
    isBuiltin: false,
    scopeType: ctx.activeScope.type,
    scopeId: ctx.space?.id ?? ctx.user.uuid,
    visual: { layout, accent, icon, highlightOnPrint },
    fields,
    defaultDurationMode: durationMode,
    defaultDurationMinutes: durationMode === 'fixed_duration' ? durationMinutes : null,
    defaultRules,
    defaultPayload,
    createdBy: ctx.user.uuid,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  const addFieldKind = (kind: BlockFieldKind) => {
    if (fields.some((f) => f.kind === kind)) return;
    setFields((prev) => [...prev, { id: createId('fld'), kind, label: FIELD_KIND_LABELS[kind] }]);
    setDefaultPayload((prev) => {
      if (kind === 'checklist' && !prev.checklist) {
        return { ...prev, checklist: [{ id: createId('chk'), text: 'Punkt 1', checked: false }] };
      }
      if (kind === 'table' && !prev.table) {
        return {
          ...prev,
          table: { columns: ['Aufgabe', 'Verantwortlich'], rows: [['Vorbereitung', 'Staff']] },
        };
      }
      if (kind === 'meta' && !prev.metaEntries) {
        return { ...prev, metaEntries: [{ key: 'Status', value: 'Offen' }] };
      }
      if (kind === 'richtext' && prev.richtext === undefined) {
        return { ...prev, richtext: '' };
      }
      return prev;
    });
  };

  const removeField = (kind: BlockFieldKind) => {
    if (fields.length <= 1) return;
    setFields((prev) => prev.filter((f) => f.kind !== kind));
  };

  const handleSubmit = async () => {
    setError(null);
    if (!name.trim()) {
      setError('Bitte einen Namen für den Blocktyp angeben.');
      return;
    }
    setSaving(true);
    try {
      await onSave(previewDef);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Speichern fehlgeschlagen.');
    } finally {
      setSaving(false);
    }
  };

  const handleExportSingleBlock = () => {
    const envelope = buildBlockExportEnvelope(previewDef);
    triggerTextDownload(
      `${slugifyFilename(previewDef.name, 'block')}.runbook-block.json`,
      JSON.stringify(envelope, null, 2)
    );
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 overflow-y-auto">
      <div className="w-full max-w-4xl rounded-xl border border-sl-border bg-sl-surface shadow-xl overflow-hidden my-auto">
        <div className="flex items-center justify-between gap-4 px-5 py-4 border-b border-sl-border">
          <div>
            <h3 className="sl-rb-display text-lg font-semibold text-sl-heading">
              Block-Baukasten · Baustein gestalten
            </h3>
            <p className="text-xs text-sl-muted">
              Struktur, visuelle Form und Standard-Regeln festlegen — direkt nutzbar &amp; als{' '}
              <span className="sl-rb-mono">.runbook-block.json</span> exportierbar.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-sl-muted hover:text-sl-heading rounded"
            aria-label="Schließen"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 divide-y lg:divide-y-0 lg:divide-x divide-sl-border max-h-[76vh] overflow-y-auto">
          {/* Linke Spalte: Konfiguration */}
          <div className="p-5 space-y-4 text-xs">
            <div className="space-y-1.5">
              <label className="font-medium text-sl-heading block">Name des Blocktyps</label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="z. B. Feldaufbau & Kreiden, Video-Review-Station …"
                className="w-full px-3 py-2 rounded-md border border-sl-border bg-sl-canvas text-sm text-sl-text"
              />
            </div>

            <div className="space-y-1.5">
              <label className="font-medium text-sl-heading block">Kurzbeschreibung</label>
              <input
                type="text"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Wofür wird dieser Baustein eingesetzt?"
                className="w-full px-3 py-2 rounded-md border border-sl-border bg-sl-canvas text-xs text-sl-text"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label className="font-medium text-sl-heading block">Einsatzort</label>
                <select
                  value={placement}
                  onChange={(e) => setPlacement(e.target.value as BlockPlacement)}
                  className="w-full px-2.5 py-2 rounded-md border border-sl-border bg-sl-canvas text-xs text-sl-text"
                >
                  <option value="both">Meta &amp; Timeline</option>
                  <option value="meta">Nur Meta-Bereich</option>
                  <option value="timeline">Nur Timeline</option>
                </select>
              </div>
              <div className="space-y-1.5">
                <label className="font-medium text-sl-heading block">Standard-Zeitmodus</label>
                <div className="flex items-center gap-1.5">
                  <select
                    value={durationMode}
                    onChange={(e) => setDurationMode(e.target.value as DurationMode)}
                    className="flex-1 px-2 py-2 rounded-md border border-sl-border bg-sl-canvas text-xs text-sl-text"
                  >
                    <option value="fixed_duration">Minuten</option>
                    <option value="until_next_anchor">Bis Anker</option>
                  </select>
                  {durationMode === 'fixed_duration' && (
                    <input
                      type="number"
                      min={1}
                      max={480}
                      value={durationMinutes}
                      onChange={(e) => setDurationMinutes(Number.parseInt(e.target.value, 10) || 15)}
                      className="w-16 px-2 py-2 sl-rb-mono rounded-md border border-sl-border bg-sl-canvas text-xs text-sl-text"
                    />
                  )}
                </div>
              </div>
            </div>

            {/* Visuelle Form */}
            <div className="space-y-2.5 pt-2 border-t border-sl-border">
              <div className="font-semibold text-sl-heading">Visuelle Form (Theme Engine 2.0)</div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-sl-muted block">Layout-Variante</label>
                  <select
                    value={layout}
                    onChange={(e) => setLayout(e.target.value as BlockVisualLayout)}
                    className="w-full px-2.5 py-1.5 rounded border border-sl-border bg-sl-canvas text-sl-text"
                  >
                    {ALLOWED_BLOCK_LAYOUTS.map((l) => (
                      <option key={l} value={l}>
                        {LAYOUT_LABELS[l]}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="text-sl-muted block">Semantischer Akzent</label>
                  <select
                    value={accent}
                    onChange={(e) => setAccent(e.target.value as BlockVisualAccent)}
                    className="w-full px-2.5 py-1.5 rounded border border-sl-border bg-sl-canvas text-sl-text"
                  >
                    {ALLOWED_BLOCK_ACCENTS.map((a) => (
                      <option key={a} value={a}>
                        {ACCENT_LABELS[a]}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-sl-muted block">Icon</label>
                <div className="flex flex-wrap gap-1.5">
                  {ALLOWED_BLOCK_ICONS.map((ic) => (
                    <button
                      key={ic}
                      type="button"
                      onClick={() => setIcon(ic)}
                      className={`p-2 rounded border sl-rb-transition ${
                        icon === ic
                          ? 'border-sl-accent bg-sl-accent text-white'
                          : 'border-sl-border bg-sl-surface-2 text-sl-muted hover:text-sl-heading'
                      }`}
                      title={ic}
                    >
                      {renderBlockIcon(ic, 'w-3.5 h-3.5')}
                    </button>
                  ))}
                </div>
              </div>

              <label className="flex items-center gap-2 text-sl-text cursor-pointer pt-1">
                <input
                  type="checkbox"
                  checked={highlightOnPrint}
                  onChange={(e) => setHighlightOnPrint(e.target.checked)}
                />
                <span>Im Druck &amp; Aushang visuell hervorheben</span>
              </label>
            </div>

            {/* Inhalts-Module */}
            <div className="space-y-2 pt-2 border-t border-sl-border">
              <div className="font-semibold text-sl-heading">Inhalts-Module im Block</div>
              <div className="space-y-1.5">
                {fields.map((f) => (
                  <div
                    key={f.kind}
                    className="flex items-center justify-between px-2.5 py-1.5 rounded border border-sl-border bg-sl-surface-2"
                  >
                    <span className="font-medium text-sl-heading">{FIELD_KIND_LABELS[f.kind]}</span>
                    {fields.length > 1 && (
                      <button
                        type="button"
                        onClick={() => removeField(f.kind)}
                        className="text-sl-muted hover:text-red-600"
                        aria-label={`${f.label} entfernen`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
              <div className="flex flex-wrap gap-1.5 pt-1">
                {(['richtext', 'checklist', 'table', 'meta'] as BlockFieldKind[])
                  .filter((k) => !fields.some((f) => f.kind === k))
                  .map((k) => (
                    <button
                      key={k}
                      type="button"
                      onClick={() => addFieldKind(k)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-dashed border-sl-border text-sl-muted hover:text-sl-heading hover:border-sl-heading whitespace-nowrap shrink-0"
                    >
                      <Plus className="w-3 h-3" />
                      {FIELD_KIND_LABELS[k]}
                    </button>
                  ))}
              </div>
            </div>
          </div>

          {/* Rechte Spalte: Interaktive Live-Vorschau */}
          <div className="p-5 bg-sl-canvas/60 space-y-3">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-sl-heading">
                Live-Vorschau &amp; Standard-Inhalt
              </span>
              <span className="sl-rb-mono text-sl-muted">{previewDef.slug}</span>
            </div>
            <p className="text-xs text-sl-muted">
              Inhalte und 3-Regeln lassen sich direkt in der Vorschau als Standardwert vorbefüllen.
            </p>
            <BlockContentCard
              ctx={ctx}
              definition={previewDef}
              title={previewDef.name}
              payload={defaultPayload}
              rules={defaultRules}
              attachments={[]}
              canEditContent={true}
              canEditRules={true}
              availableTags={availableTags}
              availableMembers={availableMembers}
              availableTrackLabels={[]}
              memberNamesByUuid={memberNamesByUuid}
              onChangePayload={setDefaultPayload}
              onChangeRules={setDefaultRules}
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 border-t border-sl-border bg-sl-surface-2/60">
          <button
            type="button"
            onClick={handleExportSingleBlock}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-sl-border bg-sl-surface text-sl-heading hover:bg-sl-canvas whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            Als .runbook-block.json exportieren
          </button>

          <div className="flex items-center gap-2">
            {error && <span className="text-xs text-red-600 font-medium mr-2">{error}</span>}
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 text-xs font-medium text-sl-muted hover:text-sl-heading whitespace-nowrap shrink-0"
            >
              Abbrechen
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSubmit()}
              className="px-4 py-1.5 text-xs font-medium rounded-md bg-sl-accent text-white hover:opacity-90 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              {saving ? 'Speichert …' : 'Baustein speichern'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

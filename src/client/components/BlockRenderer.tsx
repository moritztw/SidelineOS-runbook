import { useState, type ReactNode } from 'react';
import {
  Check,
  ClipboardCheck,
  Clock,
  Eye,
  FileText,
  Flag,
  Layers,
  Link2,
  ListChecks,
  MapPin,
  Paperclip,
  Pencil,
  Plus,
  Shield,
  Table2,
  Target,
  Trash2,
  User,
  Users,
  X,
} from 'lucide-react';
import type { PluginLaufzeitKontext, SpaceRolle } from '@sidelineos/plugin-sdk';
import { createId } from '../../domain/blocks';
import { formatRuleTargetSummary } from '../../domain/rules';
import type {
  BlockAttachment,
  BlockDefinition,
  BlockIconName,
  BlockPayload,
  BlockRuleSet,
  RuleTarget,
} from '../../domain/types';

export function renderBlockIcon(icon: BlockIconName, className = 'w-4 h-4'): ReactNode {
  switch (icon) {
    case 'map-pin':
      return <MapPin className={className} />;
    case 'clipboard-check':
      return <ClipboardCheck className={className} />;
    case 'target':
      return <Target className={className} />;
    case 'clock':
      return <Clock className={className} />;
    case 'users':
      return <Users className={className} />;
    case 'table':
      return <Table2 className={className} />;
    case 'list-checks':
      return <ListChecks className={className} />;
    case 'shield':
      return <Shield className={className} />;
    case 'flag':
      return <Flag className={className} />;
    case 'link-2':
      return <Link2 className={className} />;
    case 'layers':
      return <Layers className={className} />;
    default:
      return <FileText className={className} />;
  }
}

export interface AvailableMemberOption {
  uuid: string;
  name: string;
  role: SpaceRolle;
  tags: string[];
}

interface RuleEditorPopoverProps {
  rules: BlockRuleSet;
  availableTags: string[];
  availableMembers: AvailableMemberOption[];
  availableTrackLabels: string[];
  onSave: (next: BlockRuleSet) => void;
  onClose: () => void;
}

const ALL_ROLES: Array<{ value: SpaceRolle; label: string }> = [
  { value: 'SPACE_ADMIN', label: 'Admin' },
  { value: 'STAFF', label: 'Staff' },
  { value: 'MEMBER', label: 'Mitglieder' },
  { value: 'GUEST', label: 'Gäste' },
];

function RuleEditorPopover({
  rules,
  availableTags,
  availableMembers,
  availableTrackLabels,
  onSave,
  onClose,
}: RuleEditorPopoverProps) {
  const [draft, setDraft] = useState<BlockRuleSet>(() => structuredClone(rules));
  const [activeTab, setActiveTab] = useState<'visibleFor' | 'responsibleFor' | 'editableBy'>(
    'visibleFor'
  );
  const [freeInput, setFreeInput] = useState('');

  const target = draft[activeTab];

  const updateTarget = (updater: (t: RuleTarget) => RuleTarget) => {
    setDraft((prev) => ({ ...prev, [activeTab]: updater(prev[activeTab]) }));
  };

  const toggleItem = <T extends string>(arr: T[], item: T): T[] =>
    arr.includes(item) ? arr.filter((x) => x !== item) : [...arr, item];

  const addFreeEntry = () => {
    const val = freeInput.trim();
    if (!val) return;
    updateTarget((t) => ({
      ...t,
      freeText: t.freeText.includes(val) ? t.freeText : [...t.freeText, val],
    }));
    setFreeInput('');
  };

  return (
    <div className="mt-3 p-4 rounded-lg border border-sl-border bg-sl-surface shadow-sm space-y-3 sl-rb-no-print">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1 p-0.5 rounded-md bg-sl-surface-2 border border-sl-border">
          {(
            [
              { id: 'visibleFor', label: 'Sichtbar für', icon: <Eye className="w-3.5 h-3.5" /> },
              {
                id: 'responsibleFor',
                label: 'Verantwortlich',
                icon: <User className="w-3.5 h-3.5" />,
              },
              { id: 'editableBy', label: 'Schreibrecht', icon: <Pencil className="w-3.5 h-3.5" /> },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded whitespace-nowrap shrink-0 sl-rb-transition ${
                activeTab === tab.id
                  ? 'bg-sl-surface text-sl-heading shadow-xs'
                  : 'text-sl-muted hover:text-sl-heading'
              }`}
            >
              {tab.icon}
              {tab.label}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={onClose}
          className="p-1 text-sl-muted hover:text-sl-heading rounded"
          aria-label="Regel-Editor schließen"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="space-y-3 text-xs">
        <label className="flex items-center gap-2 text-sl-text cursor-pointer">
          <input
            type="checkbox"
            checked={Boolean(target.allMembers)}
            onChange={(e) =>
              updateTarget((t) => ({ ...t, allMembers: e.target.checked }))
            }
            className="rounded border-sl-border"
          />
          <span>Alle Mitglieder im Bereich</span>
        </label>

        {!target.allMembers && (
          <>
            <div>
              <div className="text-sl-muted font-medium mb-1.5">Rollen</div>
              <div className="flex flex-wrap gap-1.5">
                {ALL_ROLES.map((r) => {
                  const active = target.roles.includes(r.value);
                  return (
                    <button
                      key={r.value}
                      type="button"
                      onClick={() =>
                        updateTarget((t) => ({ ...t, roles: toggleItem(t.roles, r.value) }))
                      }
                      className={`px-2.5 py-1 rounded border text-xs whitespace-nowrap shrink-0 sl-rb-transition ${
                        active
                          ? 'bg-sl-accent text-white border-sl-accent'
                          : 'bg-sl-surface-2 text-sl-text border-sl-border hover:border-sl-heading'
                      }`}
                    >
                      {r.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {availableTags.length > 0 && (
              <div>
                <div className="text-sl-muted font-medium mb-1.5">Positionsgruppen (userTags)</div>
                <div className="flex flex-wrap gap-1.5">
                  {availableTags.map((tag) => {
                    const active = target.tags.includes(tag);
                    return (
                      <button
                        key={tag}
                        type="button"
                        onClick={() =>
                          updateTarget((t) => ({ ...t, tags: toggleItem(t.tags, tag) }))
                        }
                        className={`px-2.5 py-1 rounded border text-xs whitespace-nowrap shrink-0 sl-rb-transition ${
                          active
                            ? 'bg-sl-accent text-white border-sl-accent'
                            : 'bg-sl-surface-2 text-sl-text border-sl-border hover:border-sl-heading'
                        }`}
                      >
                        {tag}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {availableMembers.length > 0 && (
              <div>
                <div className="text-sl-muted font-medium mb-1.5">Konkrete Mitglieder</div>
                <div className="flex flex-wrap gap-1.5">
                  {availableMembers.map((m) => {
                    const active = target.userUuids.includes(m.uuid);
                    return (
                      <button
                        key={m.uuid}
                        type="button"
                        onClick={() =>
                          updateTarget((t) => ({
                            ...t,
                            userUuids: toggleItem(t.userUuids, m.uuid),
                          }))
                        }
                        className={`px-2.5 py-1 rounded border text-xs whitespace-nowrap shrink-0 sl-rb-transition ${
                          active
                            ? 'bg-sl-accent text-white border-sl-accent'
                            : 'bg-sl-surface-2 text-sl-text border-sl-border hover:border-sl-heading'
                        }`}
                      >
                        {m.name}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {availableTrackLabels.length > 0 && (
              <div>
                <div className="text-sl-muted font-medium mb-1.5">Freie Track-Labels</div>
                <div className="flex flex-wrap gap-1.5">
                  {availableTrackLabels.map((lbl) => {
                    const active = target.trackLabels.includes(lbl);
                    return (
                      <button
                        key={lbl}
                        type="button"
                        onClick={() =>
                          updateTarget((t) => ({
                            ...t,
                            trackLabels: toggleItem(t.trackLabels, lbl),
                          }))
                        }
                        className={`px-2.5 py-1 rounded border text-xs whitespace-nowrap shrink-0 sl-rb-transition ${
                          active
                            ? 'bg-sl-accent text-white border-sl-accent'
                            : 'bg-sl-surface-2 text-sl-text border-sl-border hover:border-sl-heading'
                        }`}
                      >
                        {lbl}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div>
              <div className="text-sl-muted font-medium mb-1.5">Freier Zusatz (z. B. Gast-Coach, Station)</div>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={freeInput}
                  onChange={(e) => setFreeInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      addFreeEntry();
                    }
                  }}
                  placeholder="Bezeichnung eingeben …"
                  className="flex-1 px-2.5 py-1.5 text-xs rounded border border-sl-border bg-sl-canvas text-sl-text"
                />
                <button
                  type="button"
                  onClick={addFreeEntry}
                  className="px-3 py-1.5 text-xs font-medium rounded border border-sl-border bg-sl-surface-2 text-sl-heading hover:bg-sl-canvas whitespace-nowrap shrink-0"
                >
                  Hinzufügen
                </button>
              </div>
              {target.freeText.length > 0 && (
                <div className="flex flex-wrap gap-2 mt-2">
                  {target.freeText.map((ft) => (
                    <span
                      key={ft}
                      className="inline-flex items-center gap-1 text-xs text-sl-text bg-sl-surface-2 border border-sl-border rounded px-2 py-0.5"
                    >
                      {ft}
                      <button
                        type="button"
                        onClick={() =>
                          updateTarget((t) => ({
                            ...t,
                            freeText: t.freeText.filter((x) => x !== ft),
                          }))
                        }
                        className="text-sl-muted hover:text-sl-heading"
                        aria-label={`${ft} entfernen`}
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>
          </>
        )}
      </div>

      <div className="flex items-center justify-end gap-2 pt-2 border-t border-sl-border">
        <button
          type="button"
          onClick={onClose}
          className="px-3 py-1.5 text-xs font-medium text-sl-muted hover:text-sl-heading whitespace-nowrap shrink-0"
        >
          Abbrechen
        </button>
        <button
          type="button"
          onClick={() => {
            onSave(draft);
            onClose();
          }}
          className="px-3.5 py-1.5 text-xs font-medium rounded-md bg-sl-accent text-white hover:opacity-90 whitespace-nowrap shrink-0"
        >
          Regeln übernehmen
        </button>
      </div>
    </div>
  );
}

export function GovernanceFooter({
  rules,
  memberNamesByUuid,
  showLabels = false,
  canEditRules = false,
  editingRules = false,
  onToggleEditRules,
}: {
  rules: BlockRuleSet;
  memberNamesByUuid: Record<string, string>;
  showLabels?: boolean;
  canEditRules?: boolean;
  editingRules?: boolean;
  onToggleEditRules?: () => void;
}) {
  const visibleSummary = formatRuleTargetSummary(rules.visibleFor, memberNamesByUuid);
  const responsibleSummary = formatRuleTargetSummary(rules.responsibleFor, memberNamesByUuid);
  const editableSummary = formatRuleTargetSummary(rules.editableBy, memberNamesByUuid);
  const hasExplicitResponsible = responsibleSummary !== '—';

  return (
    <div className="pt-2.5 border-t border-sl-border/70 flex flex-wrap items-center justify-between gap-2 text-xs text-sl-muted">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="inline-flex items-center gap-1" title={`Sichtbar für: ${visibleSummary}`}>
          <Eye className="w-3.5 h-3.5 shrink-0 text-sl-muted" />
          {showLabels && <span className="text-sl-muted">Sichtbar:</span>}
          <span className="text-sl-text">{visibleSummary}</span>
        </span>
        <span className="inline-flex items-center gap-1" title={`Verantwortlich: ${responsibleSummary}`}>
          <User className={`w-3.5 h-3.5 shrink-0 ${hasExplicitResponsible ? 'text-sl-accent' : 'text-sl-muted'}`} />
          {showLabels && <span className="text-sl-muted">Verantwortlich:</span>}
          <span className={hasExplicitResponsible ? 'text-sl-heading font-medium' : 'text-sl-text'}>
            {responsibleSummary}
          </span>
        </span>
        <span className="inline-flex items-center gap-1" title={`Schreibrecht: ${editableSummary}`}>
          <Pencil className="w-3.5 h-3.5 shrink-0 text-sl-muted" />
          {showLabels && <span className="text-sl-muted">Schreibrecht:</span>}
          <span className="text-sl-text">{editableSummary}</span>
        </span>
      </div>

      {canEditRules && onToggleEditRules && (
        <button
          type="button"
          onClick={onToggleEditRules}
          className="text-xs font-medium text-sl-muted hover:text-sl-heading whitespace-nowrap shrink-0 sl-rb-no-print"
        >
          {editingRules ? 'Schließen' : 'Regeln'}
        </button>
      )}
    </div>
  );
}

export { RuleEditorPopover };

export interface BlockContentCardProps {
  ctx: PluginLaufzeitKontext;
  definition: BlockDefinition;
  title: string;
  payload: BlockPayload;
  rules: BlockRuleSet;
  attachments: BlockAttachment[];
  canEditContent: boolean;
  canEditRules: boolean;
  availableTags: string[];
  availableMembers: AvailableMemberOption[];
  availableTrackLabels: string[];
  memberNamesByUuid: Record<string, string>;
  compact?: boolean;
  embedded?: boolean;
  showGovernanceLabels?: boolean;
  headerExtra?: ReactNode;
  onChangeTitle?: (title: string) => void;
  onChangePayload: (payload: BlockPayload) => void;
  onChangeRules?: (rules: BlockRuleSet) => void;
  onAddAttachment?: (att: BlockAttachment) => void;
  onRemoveAttachment?: (attId: string) => void;
  onSaveAsBlockTemplate?: () => void;
  onDelete?: () => void;
}

export function BlockContentCard({
  ctx,
  definition,
  title,
  payload,
  rules,
  attachments,
  canEditContent,
  canEditRules,
  availableTags,
  availableMembers,
  availableTrackLabels,
  memberNamesByUuid,
  compact = false,
  embedded = false,
  showGovernanceLabels = false,
  headerExtra,
  onChangeTitle,
  onChangePayload,
  onChangeRules,
  onAddAttachment,
  onRemoveAttachment,
  onSaveAsBlockTemplate,
  onDelete,
}: BlockContentCardProps) {
  const [editingRules, setEditingRules] = useState(false);
  const [newCheckText, setNewCheckText] = useState('');
  const [newMetaKey, setNewMetaKey] = useState('');
  const [newMetaValue, setNewMetaValue] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);

  const accentClass = embedded ? '' : `sl-rb-accent-${definition.visual.accent}`;
  const printHighlight = definition.visual.highlightOnPrint ? 'sl-rb-print-highlight' : '';

  const hasField = (kind: 'richtext' | 'checklist' | 'table' | 'meta') =>
    definition.fields.some((f) => f.kind === kind);

  const checklist = payload.checklist ?? [];
  const checkDone = checklist.filter((c) => c.checked).length;

  const handleOpenPicker = () => {
    if (!ctx.openEntityPicker || !onAddAttachment) return;
    ctx.openEntityPicker({
      allowedKinds: ['item'],
      defaultDisplayMode: 'chip',
      spaceId: ctx.space?.id ?? null,
      title: 'Playbook, Video oder Drill anhängen',
      onSelect: (sel) => {
        onAddAttachment({
          id: createId('att'),
          uri: sel.uri,
          entityType: sel.entityType,
          pluginId: sel.pluginId,
          titleSnapshot: sel.title,
          displayMode: sel.displayMode === 'card' ? 'card' : 'chip',
        });
      },
    });
  };

  const toggleChecklistItem = (itemId: string) => {
    if (!canEditContent) return;
    const next = checklist.map((item) =>
      item.id === itemId
        ? {
            ...item,
            checked: !item.checked,
            checkedBy: !item.checked ? ctx.user.vollerName : null,
            checkedAt: !item.checked ? new Date().toISOString() : null,
          }
        : item
    );
    onChangePayload({ ...payload, checklist: next });
  };

  const addChecklistItem = () => {
    const text = newCheckText.trim();
    if (!text || !canEditContent) return;
    onChangePayload({
      ...payload,
      checklist: [...checklist, { id: createId('chk'), text, checked: false }],
    });
    setNewCheckText('');
  };

  const addMetaEntry = () => {
    const k = newMetaKey.trim();
    const v = newMetaValue.trim();
    if ((!k && !v) || !canEditContent) return;
    onChangePayload({
      ...payload,
      metaEntries: [...(payload.metaEntries ?? []), { key: k || 'Info', value: v }],
    });
    setNewMetaKey('');
    setNewMetaValue('');
  };

  const updateTableCell = (rIdx: number, cIdx: number, val: string) => {
    if (!payload.table || !canEditContent) return;
    const nextRows = payload.table.rows.map((r, ri) =>
      ri === rIdx ? r.map((cell, ci) => (ci === cIdx ? val : cell)) : r
    );
    onChangePayload({ ...payload, table: { ...payload.table, rows: nextRows } });
  };

  const addTableRow = () => {
    if (!payload.table || !canEditContent) return;
    const emptyRow = payload.table.columns.map(() => '');
    onChangePayload({
      ...payload,
      table: { ...payload.table, rows: [...payload.table.rows, emptyRow] },
    });
  };

  return (
    <div
      className={
        embedded
          ? `${printHighlight} flex flex-col gap-2.5 flex-1 justify-between`
          : `rounded-lg border ${accentClass} ${printHighlight} ${
              compact ? 'p-3.5' : 'p-4'
            } flex flex-col gap-2.5 justify-between sl-rb-transition`
      }
    >
      {/* Block-Kopfzeile */}
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <span className="text-sl-muted shrink-0" aria-hidden="true">
            {renderBlockIcon(definition.visual.icon, 'w-4 h-4')}
          </span>
          {canEditContent && onChangeTitle ? (
            <input
              type="text"
              value={title}
              onChange={(e) => onChangeTitle(e.target.value)}
              className="w-full bg-transparent text-sm font-semibold text-sl-heading focus:outline-none focus:underline"
              aria-label="Block-Titel"
            />
          ) : (
            <h4 className="text-sm font-semibold text-sl-heading truncate">{title}</h4>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0 sl-rb-no-print">
          {headerExtra}
          {canEditContent && ctx.openEntityPicker && onAddAttachment && (
            <button
              type="button"
              onClick={handleOpenPicker}
              className="inline-flex items-center gap-1 px-2 py-1 text-xs text-sl-muted hover:text-sl-heading rounded hover:bg-sl-surface-2 whitespace-nowrap shrink-0"
              title="Playbook, Video oder Drill anhängen"
            >
              <Paperclip className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Anhang</span>
            </button>
          )}
          {canEditRules && onSaveAsBlockTemplate && (
            <button
              type="button"
              onClick={onSaveAsBlockTemplate}
              className="px-2 py-1 text-xs text-sl-muted hover:text-sl-heading rounded hover:bg-sl-surface-2 whitespace-nowrap shrink-0"
              title="Als wiederverwendbaren Baustein im Block-Baukasten speichern"
            >
              Als Baustein
            </button>
          )}
          {canEditRules && onDelete && (
            confirmDelete ? (
              <div className="inline-flex items-center gap-1 text-xs">
                <button
                  type="button"
                  onClick={onDelete}
                  className="px-2 py-1 rounded bg-red-600 text-white font-medium whitespace-nowrap shrink-0"
                >
                  Löschen
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDelete(false)}
                  className="px-1.5 py-1 text-sl-muted hover:text-sl-heading whitespace-nowrap shrink-0"
                >
                  Abbrechen
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmDelete(true)}
                className="p-1 text-sl-muted hover:text-red-600 rounded"
                aria-label="Block löschen"
                title="Block löschen"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )
          )}
        </div>
      </div>

      {/* Inhalts-Module (deklarativ gesteuert durch BlockDefinition.fields) */}
      <div className="space-y-3">
        {/* 1. Steckbrief / Key-Value Meta */}
        {(hasField('meta') || (payload.metaEntries && payload.metaEntries.length > 0)) && (
          <div
            className={
              definition.visual.layout === 'grid'
                ? 'grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-2'
                : 'space-y-1.5'
            }
          >
            {(payload.metaEntries ?? []).map((entry, idx) => (
              <div
                key={`${entry.key}-${idx}`}
                className="flex items-baseline justify-between gap-2 text-xs py-1 border-b border-sl-border/60 last:border-b-0"
              >
                <span className="text-sl-muted shrink-0">{entry.key}</span>
                {canEditContent ? (
                  <div className="flex items-center gap-1 min-w-0 flex-1 justify-end">
                    <input
                      type="text"
                      value={entry.value}
                      onChange={(e) => {
                        const next = (payload.metaEntries ?? []).map((m, mi) =>
                          mi === idx ? { ...m, value: e.target.value } : m
                        );
                        onChangePayload({ ...payload, metaEntries: next });
                      }}
                      className="text-right bg-transparent text-sl-heading font-medium focus:outline-none focus:underline w-full"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const next = (payload.metaEntries ?? []).filter((_, mi) => mi !== idx);
                        onChangePayload({ ...payload, metaEntries: next });
                      }}
                      className="text-sl-muted hover:text-sl-heading sl-rb-no-print"
                      aria-label="Eintrag entfernen"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                ) : (
                  <span className="text-sl-heading font-medium text-right">{entry.value}</span>
                )}
              </div>
            ))}
            {canEditContent && (
              <div className="flex items-center gap-1.5 pt-1 sm:col-span-2 sl-rb-no-print">
                <input
                  type="text"
                  value={newMetaKey}
                  onChange={(e) => setNewMetaKey(e.target.value)}
                  placeholder="Feld (z. B. Kabine)"
                  className="w-1/3 px-2 py-1 text-xs rounded border border-sl-border bg-sl-canvas text-sl-text"
                />
                <input
                  type="text"
                  value={newMetaValue}
                  onChange={(e) => setNewMetaValue(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      addMetaEntry();
                    }
                  }}
                  placeholder="Wert …"
                  className="flex-1 px-2 py-1 text-xs rounded border border-sl-border bg-sl-canvas text-sl-text"
                />
                <button
                  type="button"
                  onClick={addMetaEntry}
                  className="p-1 rounded border border-sl-border bg-sl-surface-2 text-sl-heading hover:bg-sl-canvas"
                  aria-label="Feld hinzufügen"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>
        )}

        {/* 2. Freitext / Coaching-Notizen */}
        {(hasField('richtext') || Boolean(payload.richtext)) && (
          <div>
            {canEditContent ? (
              <textarea
                value={payload.richtext ?? ''}
                onChange={(e) => onChangePayload({ ...payload, richtext: e.target.value })}
                rows={definition.visual.layout === 'document' ? 3 : 2}
                placeholder={
                  definition.fields.find((f) => f.kind === 'richtext')?.placeholder ??
                  'Ablauf, Hinweise oder Coaching-Keys …'
                }
                className="w-full text-sm leading-relaxed text-sl-text bg-transparent border border-transparent hover:border-sl-border focus:border-sl-accent focus:bg-sl-canvas rounded-md px-2 py-1.5 -mx-2 focus:outline-none resize-y"
              />
            ) : (
              payload.richtext?.trim() && (
                <p className="text-sm leading-relaxed text-sl-text whitespace-pre-line">
                  {payload.richtext}
                </p>
              )
            )}
          </div>
        )}

        {/* 3. Interaktive Checkliste */}
        {(hasField('checklist') || checklist.length > 0) && (
          <div className="space-y-1.5">
            {checklist.length > 0 && (
              <div className="flex items-center justify-between text-xs text-sl-muted">
                <span>Checkliste</span>
                <span className="sl-rb-mono">
                  {checkDone} / {checklist.length} erledigt
                </span>
              </div>
            )}
            <ul className="space-y-1">
              {checklist.map((item) => (
                <li
                  key={item.id}
                  className="flex items-center justify-between gap-2 text-sm py-0.5 group"
                >
                  <button
                    type="button"
                    disabled={!canEditContent}
                    onClick={() => toggleChecklistItem(item.id)}
                    className={`flex items-center gap-2 text-left min-w-0 flex-1 ${
                      canEditContent ? 'cursor-pointer' : 'cursor-default'
                    }`}
                  >
                    <span
                      className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 sl-rb-transition ${
                        item.checked
                          ? 'bg-sl-accent border-sl-accent text-white'
                          : 'border-sl-border bg-sl-canvas'
                      }`}
                    >
                      {item.checked && <Check className="w-3 h-3" />}
                    </span>
                    <span
                      className={`truncate ${
                        item.checked ? 'line-through text-sl-muted' : 'text-sl-text'
                      }`}
                    >
                      {item.text}
                    </span>
                  </button>
                  {canEditContent && (
                    <button
                      type="button"
                      onClick={() =>
                        onChangePayload({
                          ...payload,
                          checklist: checklist.filter((c) => c.id !== item.id),
                        })
                      }
                      className="opacity-0 group-hover:opacity-100 p-0.5 text-sl-muted hover:text-sl-heading sl-rb-no-print"
                      aria-label="Checkpunkt entfernen"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </li>
              ))}
            </ul>
            {canEditContent && (
              <div className="flex items-center gap-1.5 pt-1 sl-rb-no-print">
                <input
                  type="text"
                  value={newCheckText}
                  onChange={(e) => setNewCheckText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      addChecklistItem();
                    }
                  }}
                  placeholder="Neuen Punkt hinzufügen …"
                  className="flex-1 px-2.5 py-1 text-xs rounded border border-sl-border bg-sl-canvas text-sl-text"
                />
                <button
                  type="button"
                  onClick={addChecklistItem}
                  className="px-2.5 py-1 text-xs font-medium rounded border border-sl-border bg-sl-surface-2 text-sl-heading hover:bg-sl-canvas whitespace-nowrap shrink-0"
                >
                  Hinzufügen
                </button>
              </div>
            )}
          </div>
        )}

        {/* 4. Bearbeitbare Tabelle */}
        {(hasField('table') || Boolean(payload.table)) && payload.table && (
          <div className="overflow-x-auto">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="border-b border-sl-border text-left text-sl-muted">
                  {payload.table.columns.map((col, ci) => (
                    <th key={ci} className="py-1.5 pr-3 font-medium">
                      {col}
                    </th>
                  ))}
                  {canEditContent && <th className="w-6 sl-rb-no-print" />}
                </tr>
              </thead>
              <tbody>
                {payload.table.rows.map((row, ri) => (
                  <tr key={ri} className="border-b border-sl-border/60 last:border-b-0">
                    {row.map((cell, ci) => (
                      <td key={ci} className="py-1.5 pr-3 align-top">
                        {canEditContent ? (
                          <input
                            type="text"
                            value={cell}
                            onChange={(e) => updateTableCell(ri, ci, e.target.value)}
                            className="w-full bg-transparent text-sl-text focus:outline-none focus:underline"
                          />
                        ) : (
                          <span className="text-sl-text">{cell}</span>
                        )}
                      </td>
                    ))}
                    {canEditContent && (
                      <td className="py-1.5 sl-rb-no-print">
                        <button
                          type="button"
                          onClick={() => {
                            const nextRows = payload.table!.rows.filter((_, idx) => idx !== ri);
                            onChangePayload({
                              ...payload,
                              table: { ...payload.table!, rows: nextRows },
                            });
                          }}
                          className="text-sl-muted hover:text-sl-heading"
                          aria-label="Zeile entfernen"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
            {canEditContent && (
              <button
                type="button"
                onClick={addTableRow}
                className="mt-1.5 inline-flex items-center gap-1 text-xs text-sl-muted hover:text-sl-heading sl-rb-no-print"
              >
                <Plus className="w-3 h-3" />
                Zeile hinzufügen
              </button>
            )}
          </div>
        )}

        {/* 5. Verknüpfte SidelineOS-Entities (Playbook, Video, Drills) */}
        {attachments.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 pt-1">
            {attachments.map((att) =>
              ctx.renderEntity ? (
                <div key={att.id} className="inline-flex items-center">
                  {ctx.renderEntity({
                    uri: att.uri,
                    mode: att.displayMode,
                    spaceId: ctx.space?.id ?? null,
                    onRemove:
                      canEditContent && onRemoveAttachment
                        ? () => onRemoveAttachment(att.id)
                        : undefined,
                  })}
                </div>
              ) : (
                <button
                  key={att.id}
                  type="button"
                  onClick={() => ctx.navigateToUri?.(att.uri)}
                  className="inline-flex items-center gap-1.5 text-xs text-sl-accent hover:underline"
                >
                  <Paperclip className="w-3 h-3" />
                  <span>{att.titleSnapshot}</span>
                </button>
              )
            )}
          </div>
        )}
      </div>

      {/* 3-Regeln-Fußzeile (saubere ungerahmte Inline-Metadaten wie im Mockup) */}
      <GovernanceFooter
        rules={rules}
        memberNamesByUuid={memberNamesByUuid}
        showLabels={showGovernanceLabels}
        canEditRules={Boolean(canEditRules && onChangeRules)}
        editingRules={editingRules}
        onToggleEditRules={() => setEditingRules((v) => !v)}
      />

      {editingRules && onChangeRules && (
        <RuleEditorPopover
          rules={rules}
          availableTags={availableTags}
          availableMembers={availableMembers}
          availableTrackLabels={availableTrackLabels}
          onSave={onChangeRules}
          onClose={() => setEditingRules(false)}
        />
      )}
    </div>
  );
}

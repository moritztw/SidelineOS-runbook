import { useState } from 'react';
import { FileText, Layers, LayoutTemplate, Link2, Lock, UserCheck, X } from 'lucide-react';
import type { RunbookRecord, TimelineSlot } from '../../domain/types';
import type { AvailableMemberOption } from './BlockRenderer';

export interface SubRunbookAttachPayload {
  source: 'blank' | 'template' | 'draft';
  templateId?: string;
  draftId?: string;
  title?: string;
  delegatedToUserUuid?: string | null;
}

interface SubRunbookModalProps {
  slot: TimelineSlot;
  budgetMinutes: number | null;
  startTimeLabel: string;
  templates: RunbookRecord[];
  personalTemplates: RunbookRecord[];
  drafts: RunbookRecord[];
  personalDrafts: RunbookRecord[];
  availableMembers: AvailableMemberOption[];
  excludeRunbookId: string;
  onAttach: (payload: SubRunbookAttachPayload) => Promise<void>;
  onClose: () => void;
}

export function SubRunbookModal({
  slot,
  budgetMinutes,
  startTimeLabel,
  templates,
  personalTemplates,
  drafts,
  personalDrafts,
  availableMembers,
  excludeRunbookId,
  onAttach,
  onClose,
}: SubRunbookModalProps) {
  const [tab, setTab] = useState<'blank' | 'template' | 'draft'>('blank');
  const [title, setTitle] = useState(slot.title);
  const [delegatedTo, setDelegatedTo] = useState<string>(
    slot.rules.responsibleFor.userUuids[0] ?? ''
  );
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>(
    templates[0]?.id ?? personalTemplates[0]?.id ?? ''
  );
  const [selectedDraftId, setSelectedDraftId] = useState<string>('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const linkableSpaceDrafts = drafts.filter(
    (d) => d.kind === 'draft' && d.id !== excludeRunbookId && !d.parentRunbookId
  );
  const linkablePersonalDrafts = personalDrafts.filter(
    (d) => d.kind === 'draft' && d.id !== excludeRunbookId
  );

  const handleSubmit = async () => {
    setError(null);
    if (tab === 'template' && !selectedTemplateId) {
      setError('Bitte wähle eine Vorlage aus.');
      return;
    }
    if (tab === 'draft' && !selectedDraftId) {
      setError('Bitte wähle einen bestehenden Entwurf zum Verknüpfen aus.');
      return;
    }

    setBusy(true);
    try {
      await onAttach({
        source: tab,
        title: title.trim() || slot.title,
        templateId: tab === 'template' ? selectedTemplateId : undefined,
        draftId: tab === 'draft' ? selectedDraftId : undefined,
        delegatedToUserUuid: tab === 'draft' ? null : delegatedTo || null,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unter-Runbook konnte nicht verknüpft werden.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 sl-rb-no-print">
      <div className="w-full max-w-xl rounded-xl border border-sl-border bg-sl-surface shadow-xl overflow-hidden">
        <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-sl-border">
          <div>
            <h3 className="sl-rb-display text-base font-semibold text-sl-heading flex items-center gap-2">
              <Layers className="w-4 h-4 text-sl-accent" />
              Unter-Runbook für „{slot.title}“
            </h3>
            <p className="text-xs text-sl-muted mt-0.5">
              Zeitfenster <span className="sl-rb-mono">{startTimeLabel}</span>
              {budgetMinutes !== null && (
                <>
                  {' · '}Budget <span className="sl-rb-mono">{budgetMinutes} Min</span>
                </>
              )}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 text-sl-muted hover:text-sl-heading rounded"
            aria-label="Schließen"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 text-xs">
          {/* Modus-Auswahl */}
          <div className="grid grid-cols-3 gap-1.5 p-1 rounded-lg bg-sl-surface-2 border border-sl-border">
            {(
              [
                { id: 'blank', label: 'Neu & delegieren', icon: <UserCheck className="w-3.5 h-3.5" /> },
                { id: 'template', label: 'Aus Vorlage', icon: <LayoutTemplate className="w-3.5 h-3.5" /> },
                { id: 'draft', label: 'Entwurf verknüpfen', icon: <Link2 className="w-3.5 h-3.5" /> },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setTab(item.id);
                  setError(null);
                }}
                className={`inline-flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-md font-medium whitespace-nowrap sl-rb-transition ${
                  tab === item.id
                    ? 'bg-sl-surface text-sl-heading shadow-xs'
                    : 'text-sl-muted hover:text-sl-heading'
                }`}
              >
                {item.icon}
                <span>{item.label}</span>
              </button>
            ))}
          </div>

          {tab === 'blank' && (
            <div className="space-y-3">
              <p className="text-sl-muted leading-relaxed">
                Legt ein neues Unter-Runbook als eigene Instanz an. Wird eine zuständige Person
                ausgewählt, erscheint das Unter-Runbook direkt in deren persönlichem Bereich und kann
                dort eigenständig (auch mit eigenen Vorlagen) ausgeplant werden.
              </p>

              <div className="space-y-1.5">
                <label className="block font-medium text-sl-heading">Titel des Unter-Runbooks</label>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="z. B. Offense Indy (WR/QB)"
                  className="w-full px-3 py-2 rounded-md border border-sl-border bg-sl-canvas text-sl-heading"
                />
              </div>

              <div className="space-y-1.5">
                <label className="block font-medium text-sl-heading">
                  Verantwortliche Person (Delegation)
                </label>
                <select
                  value={delegatedTo}
                  onChange={(e) => setDelegatedTo(e.target.value)}
                  className="w-full px-3 py-2 rounded-md border border-sl-border bg-sl-canvas text-sl-text"
                >
                  <option value="">Im aktuellen Bereich verwalten (keine Personendelegation)</option>
                  {availableMembers.map((m) => (
                    <option key={m.uuid} value={m.uuid}>
                      {m.name} — erscheint im persönlichen Bereich
                    </option>
                  ))}
                </select>
              </div>
            </div>
          )}

          {tab === 'template' && (
            <div className="space-y-3">
              <p className="text-sl-muted leading-relaxed">
                Die gewählte Vorlage wird als unabhängige Kopie in diesen Slot eingefügt. Bei
                Delegation erhält die zuständige Person die neue Instanz direkt im persönlichen Bereich.
              </p>

              <div className="space-y-1.5">
                <label className="block font-medium text-sl-heading">Vorlage wählen</label>
                <div className="max-h-44 overflow-y-auto space-y-1.5 pr-1">
                  {templates.map((tpl) => (
                    <button
                      key={tpl.id}
                      type="button"
                      onClick={() => {
                        setSelectedTemplateId(tpl.id);
                        setTitle(tpl.title);
                      }}
                      className={`w-full text-left px-3 py-2 rounded-md border sl-rb-transition ${
                        selectedTemplateId === tpl.id
                          ? 'border-sl-accent bg-sl-surface-2 text-sl-heading'
                          : 'border-sl-border bg-sl-canvas text-sl-text hover:border-sl-heading'
                      }`}
                    >
                      <div className="font-medium truncate">{tpl.title}</div>
                      <div className="text-[11px] text-sl-muted">
                        Vorlage · {tpl.templateCategory} · {tpl.slots.length} Slots
                      </div>
                    </button>
                  ))}
                  {personalTemplates.map((tpl) => (
                    <button
                      key={tpl.id}
                      type="button"
                      onClick={() => {
                        setSelectedTemplateId(tpl.id);
                        setTitle(tpl.title);
                      }}
                      className={`w-full text-left px-3 py-2 rounded-md border sl-rb-transition ${
                        selectedTemplateId === tpl.id
                          ? 'border-sl-accent bg-sl-surface-2 text-sl-heading'
                          : 'border-sl-border bg-sl-canvas text-sl-text hover:border-sl-heading'
                      }`}
                    >
                      <div className="font-medium truncate flex items-center gap-1.5">
                        <Lock className="w-3 h-3 text-sl-muted shrink-0" />
                        <span>{tpl.title}</span>
                      </div>
                      <div className="text-[11px] text-sl-muted">
                        Persönliche Vorlage · {tpl.templateCategory} · {tpl.slots.length} Slots
                      </div>
                    </button>
                  ))}
                  {templates.length === 0 && personalTemplates.length === 0 && (
                    <div className="p-3 rounded-md border border-dashed border-sl-border text-sl-muted text-center">
                      Keine Vorlagen verfügbar.
                    </div>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="block font-medium text-sl-heading">Titel im Plan</label>
                  <input
                    type="text"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    className="w-full px-2.5 py-1.5 rounded-md border border-sl-border bg-sl-canvas text-sl-heading"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block font-medium text-sl-heading">Delegieren an (optional)</label>
                  <select
                    value={delegatedTo}
                    onChange={(e) => setDelegatedTo(e.target.value)}
                    className="w-full px-2.5 py-1.5 rounded-md border border-sl-border bg-sl-canvas text-sl-text"
                  >
                    <option value="">Aktueller Bereich</option>
                    {availableMembers.map((m) => (
                      <option key={m.uuid} value={m.uuid}>
                        {m.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>
          )}

          {tab === 'draft' && (
            <div className="space-y-3">
              <p className="text-sl-muted leading-relaxed">
                Verknüpft einen bestehenden Entwurf live. Der Ersteller bearbeitet ihn weiterhin im
                persönlichen Bereich — alle Änderungen sind sofort im Gesamtplan sichtbar.
              </p>

              <div className="max-h-56 overflow-y-auto space-y-1.5 pr-1">
                {linkablePersonalDrafts.map((dr) => {
                  const usedCount = dr.usedIn?.length ?? 0;
                  return (
                    <button
                      key={dr.id}
                      type="button"
                      onClick={() => setSelectedDraftId(dr.id)}
                      className={`w-full text-left px-3 py-2 rounded-md border sl-rb-transition ${
                        selectedDraftId === dr.id
                          ? 'border-sl-accent bg-sl-surface-2 text-sl-heading'
                          : 'border-sl-border bg-sl-canvas text-sl-text hover:border-sl-heading'
                      }`}
                    >
                      <div className="font-medium truncate flex items-center gap-1.5">
                        <Lock className="w-3 h-3 text-sl-muted shrink-0" />
                        <span>{dr.title}</span>
                      </div>
                      <div className="text-[11px] text-sl-muted">
                        Mein Entwurf · {dr.slots.length} Slots
                        {usedCount > 0 ? ` · Bereits in ${usedCount} Plan genutzt` : ' · Unverknüpft'}
                      </div>
                    </button>
                  );
                })}
                {linkableSpaceDrafts.map((dr) => {
                  const usedCount = dr.usedIn?.length ?? 0;
                  return (
                    <button
                      key={dr.id}
                      type="button"
                      onClick={() => setSelectedDraftId(dr.id)}
                      className={`w-full text-left px-3 py-2 rounded-md border sl-rb-transition ${
                        selectedDraftId === dr.id
                          ? 'border-sl-accent bg-sl-surface-2 text-sl-heading'
                          : 'border-sl-border bg-sl-canvas text-sl-text hover:border-sl-heading'
                      }`}
                    >
                      <div className="font-medium truncate flex items-center gap-1.5">
                        <FileText className="w-3 h-3 text-sl-muted shrink-0" />
                        <span>{dr.title}</span>
                      </div>
                      <div className="text-[11px] text-sl-muted">
                        Bereichs-Entwurf · {dr.slots.length} Slots
                        {usedCount > 0 ? ` · Bereits in ${usedCount} Plan genutzt` : ' · Unverknüpft'}
                      </div>
                    </button>
                  );
                })}
                {linkablePersonalDrafts.length === 0 && linkableSpaceDrafts.length === 0 && (
                  <div className="p-4 rounded-md border border-dashed border-sl-border text-sl-muted text-center">
                    Keine passenden Entwürfe zum Verknüpfen vorhanden.
                  </div>
                )}
              </div>
            </div>
          )}

          {error && (
            <div className="p-2.5 rounded-md border border-red-500/40 bg-red-500/10 text-red-600">
              {error}
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 px-5 py-3.5 border-t border-sl-border bg-sl-surface-2/50">
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1.5 text-xs text-sl-muted hover:text-sl-heading"
          >
            Abbrechen
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleSubmit()}
            className="px-4 py-1.5 text-xs font-medium rounded-md bg-sl-accent text-white hover:opacity-90 disabled:opacity-45 whitespace-nowrap shrink-0"
          >
            {busy
              ? 'Verknüpft …'
              : tab === 'draft'
                ? 'Entwurf live verknüpfen'
                : tab === 'template'
                  ? 'Aus Vorlage einfügen'
                  : delegatedTo
                    ? 'Anlegen & delegieren'
                    : 'Unter-Runbook anlegen'}
          </button>
        </div>
      </div>
    </div>
  );
}

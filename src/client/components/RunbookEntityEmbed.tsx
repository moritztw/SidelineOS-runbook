import { useEffect, useMemo, useState } from 'react';
import {
  ArrowUpRight,
  Check,
  ClipboardCheck,
  Clock,
  Link2,
  ListChecks,
} from 'lucide-react';
import type { PluginEntityEmbedProps } from '@sidelineos/plugin-sdk';
import { computeRunbookSchedule } from '../../domain/timing';
import type { BlockChecklistItem, RunbookRecord } from '../../domain/types';
import { runbookApi } from '../api';

const MAX_EMBED_SLOTS = 6;
const MAX_EMBED_CHECKLIST = 4;

function extractPlanId(props: Pick<PluginEntityEmbedProps, 'kind' | 'entityId' | 'uri' | 'resolved'>): string | null {
  const routeSeg = props.resolved?.routeSegment;
  if (routeSeg) {
    const m = /^\/?plan\/([a-zA-Z0-9._-]+)$/.exec(routeSeg);
    if (m) return m[1];
  }
  if (props.kind === 'item') {
    const uriMatch = /^sideline:\/\/runbook\/plan\/([a-zA-Z0-9._-]+)$/.exec(props.uri);
    if (uriMatch) return uriMatch[1];
    if (props.entityId) return props.entityId;
  }
  return null;
}

function collectChecklistItems(runbook: RunbookRecord): BlockChecklistItem[] {
  const items: BlockChecklistItem[] = [];
  for (const m of runbook.metaBlocks) {
    if (m.payload.checklist?.length) items.push(...m.payload.checklist);
  }
  for (const s of runbook.slots) {
    if (s.payload.checklist?.length) items.push(...s.payload.checklist);
  }
  return items;
}

function collectKeyMetaEntries(runbook: RunbookRecord): Array<{ key: string; value: string }> {
  const entries: Array<{ key: string; value: string }> = [];
  for (const m of runbook.metaBlocks) {
    for (const e of m.payload.metaEntries ?? []) {
      if (e.key.trim() && e.value.trim()) {
        entries.push({ key: e.key.trim(), value: e.value.trim() });
      }
      if (entries.length >= 3) return entries;
    }
  }
  return entries;
}

/**
 * Universal-Entity-Embed für `sideline://runbook/plan/:id` und Preset `next-runbook`.
 * Unterstützt die Darstellungsmodi `chip`, `card` und `embed` (kompakte Zeitplan- & Checklisten-Vorschau).
 */
export function RunbookEntityEmbed(props: PluginEntityEmbedProps) {
  const { ctx, mode, resolved, onOpenFull } = props;
  const isDetailedEmbed = mode === 'embed' || mode === 'stage';
  const planId = extractPlanId(props);

  const [runbook, setRunbook] = useState<RunbookRecord | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!isDetailedEmbed || !resolved?.accessible || !planId) {
      setRunbook(null);
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    void runbookApi
      .getRunbook(ctx, planId)
      .then((res) => {
        if (!cancelled) setRunbook(res.runbook);
      })
      .catch(() => {
        if (!cancelled) setRunbook(null);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [ctx, isDetailedEmbed, planId, resolved?.accessible]);

  const schedule = useMemo(
    () => (runbook ? computeRunbookSchedule(runbook) : null),
    [runbook]
  );

  if (!resolved || !resolved.accessible) {
    return (
      <div className="sl-runbook-scope text-xs text-sl-muted px-3 py-2 rounded-lg border border-sl-border bg-sl-surface-2">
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

  // Modus 1: Kompakter Chip
  if (mode === 'chip') {
    return (
      <button
        type="button"
        onClick={handleOpen}
        className="sl-runbook-scope inline-flex items-center gap-1.5 px-2.5 py-1 text-xs rounded-md border border-sl-border bg-sl-surface hover:border-sl-accent text-sl-heading whitespace-nowrap shrink-0 sl-rb-transition"
      >
        <ClipboardCheck className="w-3.5 h-3.5 text-sl-accent shrink-0" />
        <span className="truncate max-w-[260px]">{resolved.title}</span>
      </button>
    );
  }

  // Modus 2: Kompakte Übersichts-Karte (oder Fallback wenn im Embed kein Voll-Runbook vorliegt)
  if (!isDetailedEmbed || (!loading && !runbook)) {
    return (
      <div className="sl-runbook-scope sl-rb-surface p-4 space-y-3">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="text-[11px] text-sl-muted flex items-center gap-1.5">
              <Clock className="w-3 h-3 shrink-0" />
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
            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md border border-sl-border bg-sl-surface-2 text-sl-heading hover:border-sl-accent whitespace-nowrap shrink-0 sl-rb-transition"
          >
            Öffnen
            <ArrowUpRight className="w-3.5 h-3.5" />
          </button>
        </div>

        {resolved.summaryFields && resolved.summaryFields.length > 0 && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2.5 border-t border-sl-border/70">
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

  // Modus 3: Lade-Skelett für detailliertes Embed
  if (loading) {
    return (
      <div className="sl-runbook-scope sl-rb-surface p-4 space-y-3 animate-pulse">
        <div className="flex items-center justify-between gap-3">
          <div className="space-y-1.5 flex-1">
            <div className="h-3 w-28 rounded bg-sl-surface-2" />
            <div className="h-5 w-56 rounded bg-sl-surface-2" />
          </div>
          <div className="h-7 w-28 rounded bg-sl-surface-2" />
        </div>
        <div className="space-y-2 pt-2 border-t border-sl-border/70">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-5 rounded bg-sl-surface-2/80" />
          ))}
        </div>
      </div>
    );
  }

  // Modus 3 (befüllt): Kompakte Vorschau mit Zeitplan, Checkliste & Öffnen-Link
  const activeRb = runbook!;
  const activeSched = schedule!;
  const sectionOrderById = new Map(activeRb.sections.map((s) => [s.id, s.sortOrder]));
  const trackLabelByKey = new Map<string, string>();
  for (const sec of activeRb.sections) {
    for (const tr of sec.tracks) {
      trackLabelByKey.set(`${sec.id}:${tr.id}`, tr.label);
    }
  }

  const orderedSlots = [...activeRb.slots].sort((a, b) => {
    const ta = activeSched.bySlotId[a.id]?.startMinutes ?? Number.MAX_SAFE_INTEGER;
    const tb = activeSched.bySlotId[b.id]?.startMinutes ?? Number.MAX_SAFE_INTEGER;
    if (ta !== tb) return ta - tb;
    const sa = sectionOrderById.get(a.sectionId) ?? 0;
    const sb = sectionOrderById.get(b.sectionId) ?? 0;
    if (sa !== sb) return sa - sb;
    return a.sortOrder - b.sortOrder;
  });

  const visibleSlots = orderedSlots.slice(0, MAX_EMBED_SLOTS);
  const remainingSlots = Math.max(0, orderedSlots.length - visibleSlots.length);

  const checklist = collectChecklistItems(activeRb);
  const checkDone = checklist.filter((c) => c.checked).length;
  // Offene Checkpunkte zuerst zeigen, damit direkt handlungsrelevante Punkte sichtbar sind
  const previewChecklist = [
    ...checklist.filter((c) => !c.checked),
    ...checklist.filter((c) => c.checked),
  ].slice(0, MAX_EMBED_CHECKLIST);
  const remainingChecks = Math.max(0, checklist.length - previewChecklist.length);

  const metaHighlights = collectKeyMetaEntries(activeRb);
  const endTimeLabel =
    activeSched.runbookEndMinutes !== null
      ? `${String(Math.floor(activeSched.runbookEndMinutes / 60) % 24).padStart(2, '0')}:${String(
          activeSched.runbookEndMinutes % 60
        ).padStart(2, '0')}`
      : activeRb.endTime;

  return (
    <div className="sl-runbook-scope sl-rb-surface p-4 space-y-4">
      {/* Kopfzeile */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-sl-muted">
            <span className="inline-flex items-center gap-1">
              <ClipboardCheck className="w-3.5 h-3.5 text-sl-accent shrink-0" />
              <span>{resolved.kind === 'preset' ? 'Nächstes Event-Runbook' : 'Event-Runbook'}</span>
            </span>
            <span aria-hidden="true">·</span>
            <span>{activeRb.templateCategory}</span>
            <span aria-hidden="true">·</span>
            <span className="sl-rb-mono text-sl-heading">
              {activeRb.startTime}
              {endTimeLabel ? ` – ${endTimeLabel}` : ''}
            </span>
            <span aria-hidden="true">·</span>
            <span className="sl-rb-mono">{activeSched.totalDurationMinutes} Min</span>
          </div>

          <h4 className="sl-rb-display text-base font-semibold text-sl-heading truncate">
            {activeRb.title}
          </h4>

          {metaHighlights.length > 0 && (
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-sl-muted">
              {metaHighlights.map((entry, idx) => (
                <span key={`${entry.key}-${idx}`} className="inline-flex items-center gap-1">
                  {idx > 0 && <span aria-hidden="true">·</span>}
                  <span>{entry.key}:</span>
                  <span className="text-sl-text font-medium">{entry.value}</span>
                </span>
              ))}
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={handleOpen}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-sl-border bg-sl-surface-2 text-sl-heading hover:border-sl-accent whitespace-nowrap shrink-0 sl-rb-transition"
        >
          Im Runbook öffnen
          <ArrowUpRight className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Kompakter Zeitplan-Auszug */}
      <div className="pt-3 border-t border-sl-border/70 space-y-2">
        <div className="flex items-center justify-between text-xs text-sl-muted">
          <span className="font-medium text-sl-heading inline-flex items-center gap-1.5">
            <Clock className="w-3.5 h-3.5 text-sl-muted" />
            Zeitplan
          </span>
          <span className="sl-rb-mono">{orderedSlots.length} Zeitslots</span>
        </div>

        {visibleSlots.length === 0 ? (
          <p className="text-xs text-sl-muted py-1">Noch keine Zeitslots im Ablaufplan angelegt.</p>
        ) : (
          <ul className="divide-y divide-sl-border/50">
            {visibleSlots.map((slot) => {
              const t = activeSched.bySlotId[slot.id];
              const trackNames =
                slot.mergeTrackIds.length > 1
                  ? slot.mergeTrackIds
                      .map((tid) => trackLabelByKey.get(`${slot.sectionId}:${tid}`))
                      .filter(Boolean)
                      .join(' + ')
                  : slot.trackId !== 'shared'
                    ? trackLabelByKey.get(`${slot.sectionId}:${slot.trackId}`) ?? null
                    : null;

              const detailParts: string[] = [];
              if (trackNames) detailParts.push(trackNames);
              if (t?.isFixedAnchor) detailParts.push('Fixzeit');
              if (t?.isNegotiated) detailParts.push('Treffpunkt');
              if (t?.isUntilNextAnchor) detailParts.push('Bis Anker');

              return (
                <li
                  key={slot.id}
                  className="py-1.5 flex items-baseline justify-between gap-3 text-xs"
                >
                  <div className="flex items-baseline gap-3 min-w-0 flex-1">
                    <span className="sl-rb-mono text-sl-heading font-medium w-[92px] shrink-0">
                      {t ? `${t.startLabel} – ${t.endLabel}` : '—'}
                    </span>
                    <div className="min-w-0 flex-1">
                      <span className="text-sl-heading font-medium truncate block">
                        {slot.title}
                      </span>
                      {detailParts.length > 0 && (
                        <span className="text-[11px] text-sl-muted inline-flex items-center gap-1">
                          {t?.isNegotiated && <Link2 className="w-3 h-3 text-sl-accent shrink-0" />}
                          {detailParts.join(' · ')}
                        </span>
                      )}
                    </div>
                  </div>
                  <span className="sl-rb-mono text-[11px] text-sl-muted shrink-0">
                    {t?.effectiveDurationMinutes != null
                      ? `${t.isUntilNextAnchor ? '~' : ''}${t.effectiveDurationMinutes} Min`
                      : 'Offen'}
                  </span>
                </li>
              );
            })}
          </ul>
        )}

        {remainingSlots > 0 && (
          <button
            type="button"
            onClick={handleOpen}
            className="text-xs text-sl-accent hover:underline font-medium"
          >
            + {remainingSlots} weitere {remainingSlots === 1 ? 'Zeitslot' : 'Zeitslots'} im vollständigen Runbook anzeigen
          </button>
        )}
      </div>

      {/* Kompakte Checklisten-Übersicht (nur wenn Checkpunkte vorhanden) */}
      {checklist.length > 0 && (
        <div className="pt-3 border-t border-sl-border/70 space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium text-sl-heading inline-flex items-center gap-1.5">
              <ListChecks className="w-3.5 h-3.5 text-sl-muted" />
              Checkliste
            </span>
            <span className="sl-rb-mono text-sl-muted">
              {checkDone} / {checklist.length} erledigt
            </span>
          </div>

          <ul className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1">
            {previewChecklist.map((item) => (
              <li key={item.id} className="flex items-center gap-2 text-xs min-w-0">
                <span
                  className={`w-3.5 h-3.5 rounded border flex items-center justify-center shrink-0 ${
                    item.checked
                      ? 'bg-sl-accent border-sl-accent text-white'
                      : 'border-sl-border bg-sl-canvas'
                  }`}
                >
                  {item.checked && <Check className="w-2.5 h-2.5" />}
                </span>
                <span
                  className={`truncate ${
                    item.checked ? 'line-through text-sl-muted' : 'text-sl-text'
                  }`}
                >
                  {item.text}
                </span>
              </li>
            ))}
          </ul>

          {remainingChecks > 0 && (
            <div className="text-[11px] text-sl-muted">
              + {remainingChecks} weitere {remainingChecks === 1 ? 'Checkpunkt' : 'Checkpunkte'}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

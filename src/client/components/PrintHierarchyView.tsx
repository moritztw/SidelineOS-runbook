import { formatPayloadPlainText } from '../../domain/blocks';
import {
  collectSelectedDescendants,
  describeExportSelection,
} from '../../domain/importExport';
import { formatRuleTargetSummary } from '../../domain/rules';
import { computeRunbookSchedule } from '../../domain/timing';
import type {
  ExportLevelSelection,
  RunbookHierarchyNode,
  RunbookRecord,
} from '../../domain/types';

interface PrintHierarchyViewProps {
  tree: RunbookHierarchyNode;
  selection: ExportLevelSelection;
  memberNamesByUuid: Record<string, string>;
}

function PrintRunbookSection({
  runbook,
  depth,
  parentSlotTitle,
  budgetMinutes,
  plannedMinutes,
  overBudgetMinutes,
  memberNamesByUuid,
}: {
  runbook: RunbookRecord;
  depth: number;
  parentSlotTitle: string | null;
  budgetMinutes: number | null;
  plannedMinutes: number;
  overBudgetMinutes: number;
  memberNamesByUuid: Record<string, string>;
}) {
  const schedule = computeRunbookSchedule(runbook);
  const orderedSections = [...runbook.sections].sort((a, b) => a.sortOrder - b.sortOrder);

  return (
    <article
      className={`space-y-4 ${depth > 0 ? 'pt-6 mt-6 border-t-2 border-sl-border break-before-auto' : ''}`}
    >
      <header className="pb-3 border-b border-sl-border space-y-1">
        <div className="flex items-center justify-between gap-4 text-xs text-sl-muted">
          <span>
            {depth === 0
              ? `Hauptplan · ${runbook.templateCategory}`
              : `Detail-Runbook (Ebene ${depth}) · Slot: ${parentSlotTitle ?? 'Unter-Slot'}`}
          </span>
          <span className="sl-rb-mono">
            Start {runbook.startTime}
            {runbook.endTime ? ` – ${runbook.endTime}` : ''} · {plannedMinutes} Min.
            {budgetMinutes !== null ? ` (Budget ${budgetMinutes} Min.)` : ''}
            {overBudgetMinutes > 0 ? ` · +${overBudgetMinutes} Min. über Budget` : ''}
          </span>
        </div>
        <h2 className="sl-rb-display text-xl font-semibold text-sl-heading">{runbook.title}</h2>
        {runbook.subtitle && <p className="text-xs text-sl-muted">{runbook.subtitle}</p>}
      </header>

      {runbook.metaBlocks.length > 0 && (
        <div className="grid grid-cols-3 gap-3">
          {[...runbook.metaBlocks]
            .sort((a, b) => a.sortOrder - b.sortOrder)
            .map((block) => (
              <div
                key={block.id}
                className="p-3 rounded-lg border border-sl-border bg-sl-surface space-y-1.5"
              >
                <div className="text-xs font-semibold text-sl-heading">{block.title}</div>
                <div className="text-[11px] text-sl-text whitespace-pre-line">
                  {formatPayloadPlainText(block.payload) || '—'}
                </div>
                <div className="pt-1.5 border-t border-sl-border/60 text-[10px] text-sl-muted">
                  Sichtbar: {formatRuleTargetSummary(block.rules.visibleFor, memberNamesByUuid)} ·
                  Leitung: {formatRuleTargetSummary(block.rules.responsibleFor, memberNamesByUuid)}
                </div>
              </div>
            ))}
        </div>
      )}

      <div className="space-y-2.5">
        {orderedSections.map((sec) => {
          const secSlots = runbook.slots
            .filter((s) => s.sectionId === sec.id)
            .sort((a, b) => a.sortOrder - b.sortOrder);

          return (
            <div key={sec.id} className="space-y-1.5">
              <div className="text-xs font-semibold text-sl-muted uppercase tracking-wide">
                {sec.title}
              </div>
              <table className="w-full text-xs border-collapse border border-sl-border">
                <thead>
                  <tr className="bg-sl-surface-2 text-left text-sl-muted">
                    <th className="p-2 border-b border-sl-border w-32">Zeit</th>
                    <th className="p-2 border-b border-sl-border w-28">Gruppe</th>
                    <th className="p-2 border-b border-sl-border">Inhalt &amp; Ablauf</th>
                    <th className="p-2 border-b border-sl-border w-40">Verantwortlich</th>
                  </tr>
                </thead>
                <tbody>
                  {secSlots.map((slot) => {
                    const t = schedule.bySlotId[slot.id];
                    const trackName =
                      slot.mergeTrackIds.length > 1
                        ? sec.tracks
                            .filter((tr) => slot.mergeTrackIds.includes(tr.id))
                            .map((tr) => tr.label)
                            .join(' + ')
                        : sec.tracks.find((tr) => tr.id === slot.trackId)?.label ?? 'Gesamt';
                    const subSummary = runbook.subRunbookSummaries?.[slot.id];
                    const plain = formatPayloadPlainText(slot.payload);

                    return (
                      <tr key={slot.id} className="border-b border-sl-border/70 align-top">
                        <td className="p-2 sl-rb-mono whitespace-nowrap">
                          <div className="font-semibold text-sl-heading">
                            {t ? `${t.startLabel} – ${t.endLabel}` : runbook.startTime}
                          </div>
                          <div className="text-[11px] text-sl-muted">
                            {t?.effectiveDurationMinutes !== null &&
                            t?.effectiveDurationMinutes !== undefined
                              ? `${t.isUntilNextAnchor ? '~' : ''}${t.effectiveDurationMinutes} Min.`
                              : 'Offen'}
                          </div>
                        </td>
                        <td className="p-2 font-medium text-sl-heading">{trackName}</td>
                        <td className="p-2 space-y-1">
                          <div className="font-semibold text-sl-heading">{slot.title}</div>
                          {slot.subRunbook && subSummary ? (
                            <div className="text-[11px] text-sl-muted">
                              Unter-Runbook · {subSummary.slotCount} Unter-Slots ·{' '}
                              {subSummary.plannedMinutes}
                              {subSummary.budgetMinutes !== null
                                ? `/${subSummary.budgetMinutes}`
                                : ''}{' '}
                              Min.
                              {subSummary.overBudgetMinutes > 0
                                ? ` (+${subSummary.overBudgetMinutes} Min. über Budget)`
                                : ''}
                            </div>
                          ) : (
                            plain && (
                              <div className="text-[11px] text-sl-text whitespace-pre-line">
                                {plain}
                              </div>
                            )
                          )}
                          {slot.attachments.length > 0 && (
                            <div className="text-[10px] text-sl-muted">
                              Anhänge: {slot.attachments.map((a) => a.titleSnapshot).join(', ')}
                            </div>
                          )}
                        </td>
                        <td className="p-2 text-[11px] text-sl-text">
                          {formatRuleTargetSummary(slot.rules.responsibleFor, memberNamesByUuid)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          );
        })}
      </div>
    </article>
  );
}

/**
 * Druck-Dokument für den mehrstufigen Ebenen-Druck (`window.print()`).
 * Im Bildschirmmodus verborgen (`hidden print:block`), beim Drucken exakt auf die gewählten Ebenen fokussiert.
 */
export function PrintHierarchyView({
  tree,
  selection,
  memberNamesByUuid,
}: PrintHierarchyViewProps) {
  const descendants = collectSelectedDescendants(tree, selection);

  return (
    <div className="sl-rb-print-only space-y-6">
      <div className="flex items-center justify-between text-[11px] text-sl-muted pb-2 border-b border-sl-border">
        <span>SidelineOS Runbook · Druckansicht</span>
        <span>Ebenen-Auswahl: {describeExportSelection(tree, selection)}</span>
      </div>

      <PrintRunbookSection
        runbook={tree.runbook}
        depth={0}
        parentSlotTitle={null}
        budgetMinutes={tree.budgetMinutes}
        plannedMinutes={tree.plannedMinutes}
        overBudgetMinutes={tree.overBudgetMinutes}
        memberNamesByUuid={memberNamesByUuid}
      />

      {descendants.map((child) => (
        <PrintRunbookSection
          key={child.runbook.id}
          runbook={child.runbook}
          depth={child.depth}
          parentSlotTitle={child.parentSlotTitle ?? null}
          budgetMinutes={child.budgetMinutes}
          plannedMinutes={child.plannedMinutes}
          overBudgetMinutes={child.overBudgetMinutes}
          memberNamesByUuid={memberNamesByUuid}
        />
      ))}
    </div>
  );
}

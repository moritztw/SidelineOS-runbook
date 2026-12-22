import type {
  ActorContext,
  BlockRuleSet,
  RuleTarget,
  RunbookRecord,
  TimelineSlot,
} from './types';

function matchesTarget(target: RuleTarget, actor: ActorContext): boolean {
  if (target.allMembers) return true;
  if (actor.effectiveRole && target.roles.includes(actor.effectiveRole)) return true;
  if (target.userUuids.includes(actor.userUuid)) return true;
  const actorTagsLower = new Set(actor.userTags.map((t) => t.toLowerCase()));
  if (target.tags.some((t) => actorTagsLower.has(t.toLowerCase()))) return true;
  return false;
}

export function isRunbookManager(
  runbook: Pick<RunbookRecord, 'createdBy' | 'scopeType' | 'scopeId' | 'delegatedToUserUuid'>,
  actor: ActorContext
): boolean {
  if (actor.isReadOnly) return false;
  if (runbook.scopeType === 'user' && runbook.scopeId === actor.userUuid) {
    return true;
  }
  if (runbook.delegatedToUserUuid && runbook.delegatedToUserUuid === actor.userUuid) {
    return true;
  }
  if (runbook.createdBy === actor.userUuid) return true;
  return actor.effectiveRole === 'SPACE_ADMIN' || actor.effectiveRole === 'STAFF';
}

/** Regel 1 (👁): Darf der Nutzer diesen Block sehen? */
export function canViewBlock(
  rules: BlockRuleSet,
  runbook: Pick<RunbookRecord, 'createdBy' | 'scopeType' | 'scopeId' | 'delegatedToUserUuid'>,
  actor: ActorContext
): boolean {
  // Space-Admins, Staff, Ersteller und delegierte Inhaber sehen immer alle Blöcke für die Gesamtplanung
  if (
    runbook.createdBy === actor.userUuid ||
    (runbook.scopeType === 'user' && runbook.scopeId === actor.userUuid) ||
    (runbook.delegatedToUserUuid && runbook.delegatedToUserUuid === actor.userUuid) ||
    actor.effectiveRole === 'SPACE_ADMIN' ||
    actor.effectiveRole === 'STAFF'
  ) {
    return true;
  }
  // Wer Schreibrecht oder Verantwortung hat, darf den Block auch sehen
  if (matchesTarget(rules.editableBy, actor) || matchesTarget(rules.responsibleFor, actor)) {
    return true;
  }
  return matchesTarget(rules.visibleFor, actor);
}

/** Regel 2 (👤): Ist der Nutzer inhaltlich verantwortlich? */
export function isResponsibleForBlock(rules: BlockRuleSet, actor: ActorContext): boolean {
  return matchesTarget(rules.responsibleFor, actor);
}

/** Regel 3 (✎): Darf der Nutzer diesen Block inhaltlich bearbeiten? */
export function canEditBlock(
  rules: BlockRuleSet,
  runbook: Pick<RunbookRecord, 'createdBy' | 'scopeType' | 'scopeId' | 'delegatedToUserUuid'>,
  actor: ActorContext
): boolean {
  if (actor.isReadOnly) return false;
  if (isRunbookManager(runbook, actor)) return true;
  return matchesTarget(rules.editableBy, actor);
}

/**
 * Darf der Nutzer zwei parallele Slots koppeln?
 * Erlaubt für Planungs-Verantwortliche ODER für delegierte Personen mit Schreibrecht
 * auf den Ziel-Slot (sofern der Vorgänger-Slot für sie sichtbar ist).
 */
export function canCoupleSlots(
  dependsOnSlot: TimelineSlot,
  targetSlot: TimelineSlot,
  runbook: Pick<RunbookRecord, 'createdBy' | 'scopeType' | 'scopeId'>,
  actor: ActorContext
): boolean {
  if (actor.isReadOnly) return false;
  if (isRunbookManager(runbook, actor)) return true;
  return (
    canEditBlock(targetSlot.rules, runbook, actor) &&
    canViewBlock(dependsOnSlot.rules, runbook, actor)
  );
}

/**
 * Filtert ein Runbook serverseitig (Zero-Leak!) auf alle für `actor` sichtbaren Blöcke.
 * Verborgene Coaches-Notizen oder interne Checklisten verlassen das Backend niemals.
 */
export function filterRunbookForActor(runbook: RunbookRecord, actor: ActorContext): RunbookRecord {
  const visibleMeta = runbook.metaBlocks.filter((b) => canViewBlock(b.rules, runbook, actor));
  const visibleSlots = runbook.slots.filter((s) => canViewBlock(s.rules, runbook, actor));
  const visibleSlotIds = new Set(visibleSlots.map((s) => s.id));
  const visibleCouplings = runbook.couplings.filter(
    (c) => visibleSlotIds.has(c.targetSlotId) && visibleSlotIds.has(c.dependsOnSlotId)
  );
  return {
    ...runbook,
    metaBlocks: visibleMeta,
    slots: visibleSlots,
    couplings: visibleCouplings,
  };
}

/** Formatiert ein RuleTarget lesbar für die ruhige 3-Regeln-Fußzeile (ohne Pill-Stapel). */
export function formatRuleTargetSummary(
  target: RuleTarget,
  memberNamesByUuid?: Record<string, string>
): string {
  if (target.allMembers) return 'Alle';
  const parts: string[] = [];
  const roleLabels: Record<string, string> = {
    SPACE_ADMIN: 'Admin',
    STAFF: 'Staff',
    MEMBER: 'Mitglieder',
    GUEST: 'Gäste',
  };
  for (const r of target.roles) {
    parts.push(roleLabels[r] ?? r);
  }
  for (const t of target.tags) {
    parts.push(t);
  }
  for (const tl of target.trackLabels) {
    parts.push(tl);
  }
  for (const uuid of target.userUuids) {
    parts.push(memberNamesByUuid?.[uuid] ?? uuid);
  }
  for (const ft of target.freeText) {
    parts.push(ft);
  }
  return parts.length > 0 ? parts.join(', ') : '—';
}

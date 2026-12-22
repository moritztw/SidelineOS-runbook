import type {
  EntityHookKontext,
  GrantPermission,
  PickableEntityItem,
  PluginBackendAnfrage,
  PluginBackendAntwort,
  PluginBackendKontext,
  PluginManifest,
  PluginSearchResultItem,
  PrincipalRef,
  ResolveEntityRequestItem,
  ResolvedEntitySummary,
  SidelineBackendPlugin,
} from '@sidelineos/plugin-sdk';
import manifestJson from '../../plugin.json';
import {
  BUILTIN_BLOCK_DEFINITIONS,
  clonePayloadWithFreshIds,
  createDefaultRules,
  createId,
  sanitizeBlockPayload,
  sanitizeBlockRules,
  sanitizeDurationMode,
  sanitizeFieldSpecs,
  sanitizePlacement,
  sanitizeText,
  sanitizeVisualConfig,
  slugifyBlockKey,
} from '../domain/blocks';
import { parseImportJson } from '../domain/importExport';
import {
  canCoupleSlots,
  canEditBlock,
  canViewBlock,
  filterRunbookForActor,
  isRunbookManager,
} from '../domain/rules';
import { computeRunbookSchedule, detectCouplingCycle, parseTimeToMinutes } from '../domain/timing';
import {
  buildRunbookUri,
  parseEventIdFromUri,
  type ActorContext,
  type BlockAttachment,
  type BlockDefinition,
  type EventSnapshot,
  type PersonalLibraryData,
  type RunbookHierarchyNode,
  type RunbookKind,
  type RunbookMetaBlock,
  type RunbookRecord,
  type RunbookStatus,
  type RunbookUsageLink,
  type SlotCoupling,
  type SubRunbookLinkMode,
  type SubRunbookSlotSummary,
  type TimelineSection,
  type TimelineSlot,
  type TransferItemType,
} from '../domain/types';
import { RUNBOOK_MIGRATIONS } from './migrations';

interface RunbookDbRow {
  id: string;
  scope_type: 'user' | 'space';
  scope_id: string;
  kind: RunbookKind;
  status: RunbookStatus;
  title: string;
  subtitle: string;
  template_category: string;
  event_uri: string | null;
  event_snapshot_json: string | null;
  start_time: string;
  end_time: string | null;
  meta_blocks_json: string;
  sections_json: string;
  slots_json: string;
  couplings_json: string;
  created_by: string;
  created_at: string;
  updated_at: string;
  parent_runbook_id?: string | null;
  parent_slot_id?: string | null;
  delegated_to_user_uuid?: string | null;
}

interface RunbookLinkDbRow {
  id: string;
  parent_runbook_id: string;
  parent_slot_id: string;
  child_runbook_id: string;
  link_mode: SubRunbookLinkMode;
  created_by: string;
  created_at: string;
}

const MAX_NESTING_DEPTH = 2; // 0 = Hauptplan, 1 = Gruppe, 2 = Station (max. 3 Ebenen)

interface BlockDefDbRow {
  id: string;
  scope_type: 'user' | 'space';
  scope_id: string;
  slug: string;
  name: string;
  description: string;
  placement: 'meta' | 'timeline' | 'both';
  visual_json: string;
  fields_json: string;
  default_duration_mode: 'fixed_duration' | 'until_next_anchor';
  default_duration_minutes: number | null;
  default_rules_json: string;
  default_payload_json: string;
  created_by: string;
  created_at: string;
  updated_at: string;
}

const PRINCIPAL_REGEX =
  /^(user:[a-zA-Z0-9._-]+|space:[a-zA-Z0-9._-]+|space-role:[a-zA-Z0-9._-]+:(SPACE_ADMIN|STAFF|MEMBER|GUEST))$/;
const VALID_GRANT_PERMISSIONS = new Set<GrantPermission>(['read', 'comment', 'write']);
const SIDELINE_URI_REGEX = /^sideline:\/\/[a-z0-9-]+\/[a-z0-9-]+\/[a-zA-Z0-9._-]+$/;

function safeJsonParse<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

type ScopeAwareCtx = Pick<PluginBackendKontext, 'activeScope' | 'space' | 'user'>;
type ActorAwareCtx = Pick<
  PluginBackendKontext,
  'activeScope' | 'space' | 'user' | 'effectiveRole' | 'userTags'
> & { isReadOnly?: boolean };
type LoadAwareCtx = Pick<PluginBackendKontext, 'activeScope' | 'space' | 'user' | 'db' | 'grants'>;

function getScope(ctx: ScopeAwareCtx): { scopeType: 'user' | 'space'; scopeId: string } {
  if (ctx.activeScope.type === 'space' && ctx.space?.id) {
    return { scopeType: 'space', scopeId: ctx.space.id };
  }
  return { scopeType: 'user', scopeId: ctx.user.uuid };
}

function buildActor(ctx: ActorAwareCtx): ActorContext {
  const { scopeType, scopeId } = getScope(ctx);
  return {
    userUuid: ctx.user.uuid,
    displayName: ctx.user.vollerName,
    effectiveRole: ctx.effectiveRole,
    userTags: ctx.userTags ?? [],
    isReadOnly: Boolean(ctx.isReadOnly),
    scopeType,
    scopeId,
  };
}

function readOnlyAntwort(ctx: PluginBackendKontext): PluginBackendAntwort {
  if (ctx.space?.status === 'LOCKED') {
    return {
      status: 423,
      body: {
        fehler: 'Dieser Bereich ist vorübergehend gesperrt (Lesemodus).',
        code: 'SPACE_LOCKED',
        lockOwnerNode: ctx.lockInfo?.ownerNode ?? ctx.space.lockOwnerNode ?? null,
        lockExpiresAt: ctx.lockInfo?.expiresAt ?? ctx.space.lockExpiresAt ?? null,
      },
    };
  }
  if (ctx.space?.status === 'ARCHIVED') {
    return {
      status: 409,
      body: {
        fehler: 'Dieser Bereich ist archiviert und schreibgeschützt.',
        code: 'SPACE_ARCHIVED',
      },
    };
  }
  return {
    status: 403,
    body: {
      fehler: 'Keine Schreibberechtigung im aktuellen Bereich.',
      code: 'READ_ONLY',
    },
  };
}

function rowToRunbook(row: RunbookDbRow, accessMode: 'owner' | 'shared' = 'owner'): RunbookRecord {
  return {
    id: row.id,
    uri: buildRunbookUri(row.id),
    scopeType: row.scope_type,
    scopeId: row.scope_id,
    kind: row.kind,
    status: row.status,
    title: row.title,
    subtitle: row.subtitle,
    templateCategory: row.template_category,
    eventUri: row.event_uri,
    eventSnapshot: safeJsonParse<EventSnapshot | null>(row.event_snapshot_json, null),
    startTime: row.start_time,
    endTime: row.end_time,
    metaBlocks: safeJsonParse<RunbookMetaBlock[]>(row.meta_blocks_json, []),
    sections: safeJsonParse<TimelineSection[]>(row.sections_json, []),
    slots: safeJsonParse<TimelineSlot[]>(row.slots_json, []),
    couplings: safeJsonParse<SlotCoupling[]>(row.couplings_json, []),
    createdBy: row.created_by,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    accessMode,
    parentRunbookId: row.parent_runbook_id ?? null,
    parentSlotId: row.parent_slot_id ?? null,
    delegatedToUserUuid: row.delegated_to_user_uuid ?? null,
  };
}

function rowToBlockDef(row: BlockDefDbRow): BlockDefinition {
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    description: row.description,
    placement: row.placement,
    isBuiltin: false,
    scopeType: row.scope_type,
    scopeId: row.scope_id,
    visual: sanitizeVisualConfig(safeJsonParse(row.visual_json, {})),
    fields: sanitizeFieldSpecs(safeJsonParse(row.fields_json, [])),
    defaultDurationMode: sanitizeDurationMode(row.default_duration_mode),
    defaultDurationMinutes: row.default_duration_minutes,
    defaultRules: sanitizeBlockRules(safeJsonParse(row.default_rules_json, {})),
    defaultPayload: sanitizeBlockPayload(safeJsonParse(row.default_payload_json, {})),
    createdBy: row.created_by,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function emitMetric(ctx: PluginBackendKontext, key: string): void {
  if (!ctx.metrics) return;
  void ctx.metrics.increment(key, 1).catch(() => {
    // Non-blocking Fire-and-Forget gemäß SDK v3.0
  });
}

function computeChecklistCounts(runbook: RunbookRecord): { done: number; total: number } {
  let done = 0;
  let total = 0;
  for (const b of runbook.metaBlocks) {
    for (const item of b.payload.checklist ?? []) {
      total += 1;
      if (item.checked) done += 1;
    }
  }
  for (const s of runbook.slots) {
    for (const item of s.payload.checklist ?? []) {
      total += 1;
      if (item.checked) done += 1;
    }
  }
  return { done, total };
}

function remapStructureIds(
  runbookId: string,
  metaBlocks: readonly RunbookMetaBlock[],
  sections: readonly TimelineSection[],
  slots: readonly TimelineSlot[],
  couplings: readonly SlotCoupling[]
): {
  metaBlocks: RunbookMetaBlock[];
  sections: TimelineSection[];
  slots: TimelineSlot[];
  couplings: SlotCoupling[];
} {
  const secIdMap = new Map<string, string>();
  const slotIdMap = new Map<string, string>();

  const nextMeta = metaBlocks.map((m, idx) => ({
    ...m,
    id: createId('meta'),
    runbookId,
    sortOrder: idx,
    payload: clonePayloadWithFreshIds(m.payload),
    attachments: m.attachments.map((a) => ({ ...a, id: createId('att') })),
  }));

  const nextSections = sections.map((sec, idx) => {
    const newId = createId('sec');
    secIdMap.set(sec.id, newId);
    return {
      ...sec,
      id: newId,
      runbookId,
      sortOrder: idx,
      tracks: sec.tracks.map((tr) => ({ ...tr })),
    };
  });

  const nextSlots = slots
    .filter((s) => secIdMap.has(s.sectionId))
    .map((s, idx) => {
      const newId = createId('slot');
      slotIdMap.set(s.id, newId);
      return {
        ...s,
        id: newId,
        runbookId,
        sectionId: secIdMap.get(s.sectionId)!,
        sortOrder: idx,
        mergeTrackIds: [...s.mergeTrackIds],
        payload: clonePayloadWithFreshIds(s.payload),
        attachments: s.attachments.map((a) => ({ ...a, id: createId('att') })),
      };
    });

  const nextCouplings = couplings
    .filter((c) => slotIdMap.has(c.targetSlotId) && slotIdMap.has(c.dependsOnSlotId))
    .map((c) => ({
      ...c,
      id: createId('cpl'),
      runbookId,
      targetSlotId: slotIdMap.get(c.targetSlotId)!,
      dependsOnSlotId: slotIdMap.get(c.dependsOnSlotId)!,
    }));

  return {
    metaBlocks: nextMeta,
    sections: nextSections,
    slots: nextSlots,
    couplings: nextCouplings,
  };
}

async function loadRunbookRow(
  ctx: LoadAwareCtx & { effectiveRole?: PluginBackendKontext['effectiveRole'] },
  runbookId: string
): Promise<{ row: RunbookDbRow; accessMode: 'owner' | 'shared' } | null> {
  const { scopeType, scopeId } = getScope(ctx);
  const res = await ctx.db.query<RunbookDbRow>(
    `SELECT * FROM runbooks WHERE id = $1`,
    [runbookId]
  );
  const row = res.rows[0];
  if (!row) return null;
  if (row.scope_type === scopeType && row.scope_id === scopeId) {
    return { row, accessMode: 'owner' };
  }
  // Persönlicher Eigentümer oder direkt delegierter Verantwortlicher darf immer voll zugreifen
  if (
    (row.scope_type === 'user' && row.scope_id === ctx.user.uuid) ||
    (row.delegated_to_user_uuid && row.delegated_to_user_uuid === ctx.user.uuid)
  ) {
    return { row, accessMode: 'owner' };
  }
  // Kontrollierter Zugriff auf Sub-Runbooks, die per runbook_links in den aktiven Space eingebettet sind (bis 3 Ebenen)
  if (scopeType === 'space') {
    let frontier = [row.id];
    const visited = new Set<string>(frontier);
    let linkModeToSpace: SubRunbookLinkMode | null = null;
    for (let hop = 0; hop < 3 && frontier.length > 0; hop += 1) {
      const linkRes = await ctx.db.query<RunbookLinkDbRow>(
        `SELECT * FROM runbook_links WHERE child_runbook_id = ANY($1::text[])`,
        [frontier]
      );
      if (linkRes.rows.length === 0) break;
      const parentIds = Array.from(new Set(linkRes.rows.map((l) => l.parent_runbook_id)));
      const parentRes = await ctx.db.query<RunbookDbRow>(
        `SELECT * FROM runbooks WHERE id = ANY($1::text[])`,
        [parentIds]
      );
      for (const pRow of parentRes.rows) {
        if (pRow.scope_type === 'space' && pRow.scope_id === scopeId) {
          const matchingLink = linkRes.rows.find((l) => l.parent_runbook_id === pRow.id);
          linkModeToSpace = matchingLink?.link_mode ?? 'instance';
          const canAdminEditInstance =
            linkModeToSpace === 'instance' &&
            (ctx.effectiveRole === 'SPACE_ADMIN' || ctx.effectiveRole === 'STAFF');
          return { row, accessMode: canAdminEditInstance ? 'owner' : 'shared' };
        }
      }
      frontier = parentIds.filter((pid) => !visited.has(pid));
      for (const pid of frontier) visited.add(pid);
    }
  }
  if (ctx.grants) {
    const ok = await ctx.grants.canCurrentUserAccess('plan', row.id, 'read');
    if (ok) return { row, accessMode: 'shared' };
  }
  return null;
}

async function getAncestorInfo(
  ctx: Pick<PluginBackendKontext, 'db'>,
  runbookId: string
): Promise<{ maxAncestorDepth: number; ancestorIds: Set<string> }> {
  const ancestorIds = new Set<string>([runbookId]);
  let maxDepth = 0;
  let frontier: Array<{ id: string; depth: number }> = [{ id: runbookId, depth: 0 }];

  while (frontier.length > 0) {
    const ids = frontier.map((f) => f.id);
    const linkRes = await ctx.db.query<RunbookLinkDbRow>(
      `SELECT * FROM runbook_links WHERE child_runbook_id = ANY($1::text[])`,
      [ids]
    );
    if (linkRes.rows.length === 0) break;
    const depthByChild = new Map<string, number>();
    for (const f of frontier) depthByChild.set(f.id, Math.max(depthByChild.get(f.id) ?? 0, f.depth));

    const nextFrontier: Array<{ id: string; depth: number }> = [];
    for (const link of linkRes.rows) {
      const nextDepth = (depthByChild.get(link.child_runbook_id) ?? 0) + 1;
      if (nextDepth > maxDepth) maxDepth = nextDepth;
      if (!ancestorIds.has(link.parent_runbook_id) && nextDepth <= 5) {
        ancestorIds.add(link.parent_runbook_id);
        nextFrontier.push({ id: link.parent_runbook_id, depth: nextDepth });
      }
    }
    frontier = nextFrontier;
  }

  return { maxAncestorDepth: maxDepth, ancestorIds };
}

async function getMaxSubtreeDepth(
  ctx: Pick<PluginBackendKontext, 'db'>,
  runbookId: string
): Promise<number> {
  const visited = new Set<string>([runbookId]);
  let maxDepth = 0;
  let frontier: Array<{ id: string; depth: number }> = [{ id: runbookId, depth: 0 }];

  while (frontier.length > 0) {
    const ids = frontier.map((f) => f.id);
    const linkRes = await ctx.db.query<RunbookLinkDbRow>(
      `SELECT * FROM runbook_links WHERE parent_runbook_id = ANY($1::text[])`,
      [ids]
    );
    if (linkRes.rows.length === 0) break;
    const depthByParent = new Map<string, number>();
    for (const f of frontier) depthByParent.set(f.id, Math.max(depthByParent.get(f.id) ?? 0, f.depth));

    const nextFrontier: Array<{ id: string; depth: number }> = [];
    for (const link of linkRes.rows) {
      const nextDepth = (depthByParent.get(link.parent_runbook_id) ?? 0) + 1;
      if (nextDepth > maxDepth) maxDepth = nextDepth;
      if (!visited.has(link.child_runbook_id) && nextDepth <= 5) {
        visited.add(link.child_runbook_id);
        nextFrontier.push({ id: link.child_runbook_id, depth: nextDepth });
      }
    }
    frontier = nextFrontier;
  }

  return maxDepth;
}

async function enrichRunbooksWithHierarchyMeta(
  ctx: PluginBackendKontext,
  runbooks: RunbookRecord[],
  actor: ActorContext
): Promise<RunbookRecord[]> {
  if (runbooks.length === 0) return runbooks;
  const ids = runbooks.map((r) => r.id);

  const [outLinksRes, inLinksRes] = await Promise.all([
    ctx.db.query<RunbookLinkDbRow>(
      `SELECT * FROM runbook_links WHERE parent_runbook_id = ANY($1::text[])`,
      [ids]
    ),
    ctx.db.query<RunbookLinkDbRow>(
      `SELECT * FROM runbook_links WHERE child_runbook_id = ANY($1::text[])`,
      [ids]
    ),
  ]);

  const relatedIds = new Set<string>();
  for (const l of outLinksRes.rows) relatedIds.add(l.child_runbook_id);
  for (const l of inLinksRes.rows) relatedIds.add(l.parent_runbook_id);

  const relatedById = new Map<string, RunbookRecord>();
  if (relatedIds.size > 0) {
    const relRes = await ctx.db.query<RunbookDbRow>(
      `SELECT * FROM runbooks WHERE id = ANY($1::text[])`,
      [Array.from(relatedIds)]
    );
    for (const row of relRes.rows) {
      relatedById.set(row.id, rowToRunbook(row, 'owner'));
    }
  }

  // Prüfe, ob Kinder selbst Kinder haben (für Anzeige)
  const childIds = Array.from(new Set(outLinksRes.rows.map((l) => l.child_runbook_id)));
  const grandChildParentSet = new Set<string>();
  if (childIds.length > 0) {
    const grandRes = await ctx.db.query<RunbookLinkDbRow>(
      `SELECT * FROM runbook_links WHERE parent_runbook_id = ANY($1::text[])`,
      [childIds]
    );
    for (const gl of grandRes.rows) grandChildParentSet.add(gl.parent_runbook_id);
  }

  const outByParent = new Map<string, RunbookLinkDbRow[]>();
  for (const l of outLinksRes.rows) {
    const arr = outByParent.get(l.parent_runbook_id) ?? [];
    arr.push(l);
    outByParent.set(l.parent_runbook_id, arr);
  }

  const inByChild = new Map<string, RunbookLinkDbRow[]>();
  for (const l of inLinksRes.rows) {
    const arr = inByChild.get(l.child_runbook_id) ?? [];
    arr.push(l);
    inByChild.set(l.child_runbook_id, arr);
  }

  return runbooks.map((rb) => {
    const sched = computeRunbookSchedule(rb);
    const outLinks = outByParent.get(rb.id) ?? [];
    const subRunbookSummaries: Record<string, SubRunbookSlotSummary> = {};

    for (const link of outLinks) {
      const slot = rb.slots.find((s) => s.id === link.parent_slot_id);
      if (!slot) continue;
      const childRaw = relatedById.get(link.child_runbook_id);
      if (!childRaw) continue;
      const childFiltered = filterRunbookForActor(childRaw, actor);
      const childSched = computeRunbookSchedule(childFiltered);
      const slotTiming = sched.bySlotId[slot.id];
      const budgetMinutes = slotTiming?.effectiveDurationMinutes ?? slot.durationMinutes ?? null;
      const plannedMinutes = childSched.totalDurationMinutes;
      const overBudgetMinutes =
        budgetMinutes !== null && plannedMinutes > budgetMinutes ? plannedMinutes - budgetMinutes : 0;
      const chk = computeChecklistCounts(childFiltered);

      subRunbookSummaries[slot.id] = {
        runbookId: childFiltered.id,
        mode: link.link_mode,
        title: childFiltered.title,
        slotCount: childFiltered.slots.length,
        plannedMinutes,
        budgetMinutes,
        overBudgetMinutes,
        checklistDone: chk.done,
        checklistTotal: chk.total,
        delegatedToUserUuid: childFiltered.delegatedToUserUuid ?? null,
        scopeType: childFiltered.scopeType,
        hasNestedChildren: grandChildParentSet.has(childFiltered.id),
      };
    }

    const inLinks = inByChild.get(rb.id) ?? [];
    const usedIn: RunbookUsageLink[] = [];
    for (const link of inLinks) {
      const parent = relatedById.get(link.parent_runbook_id);
      if (!parent) continue;
      const parentSlot = parent.slots.find((s) => s.id === link.parent_slot_id);
      const parentSched = computeRunbookSchedule(parent);
      const parentTiming = parentSlot ? parentSched.bySlotId[parentSlot.id] : undefined;
      usedIn.push({
        parentRunbookId: parent.id,
        parentTitle: parent.title,
        parentScopeType: parent.scopeType,
        parentScopeId: parent.scopeId,
        slotId: link.parent_slot_id,
        slotTitle: parentSlot?.title ?? 'Zeit-Slot',
        linkMode: link.link_mode,
        startTime: parentTiming?.startLabel ?? parent.startTime,
        budgetMinutes: parentTiming?.effectiveDurationMinutes ?? parentSlot?.durationMinutes ?? null,
      });
    }

    return {
      ...rb,
      usedIn,
      subRunbookSummaries,
    };
  });
}

async function buildHierarchyTree(
  ctx: PluginBackendKontext,
  rootRunbook: RunbookRecord,
  actor: ActorContext,
  depth = 0,
  parentSlotId: string | null = null,
  parentSlotTitle: string | null = null,
  linkMode: SubRunbookLinkMode | null = null,
  inheritedStartTime?: string,
  budgetMinutes: number | null = null,
  visited: Set<string> = new Set()
): Promise<RunbookHierarchyNode> {
  const effectiveStart = inheritedStartTime ?? rootRunbook.startTime;
  const filtered = filterRunbookForActor(
    { ...rootRunbook, startTime: effectiveStart },
    actor
  );
  const sched = computeRunbookSchedule(filtered);
  const plannedMinutes = sched.totalDurationMinutes;
  const overBudgetMinutes =
    budgetMinutes !== null && plannedMinutes > budgetMinutes ? plannedMinutes - budgetMinutes : 0;

  const nextVisited = new Set(visited);
  nextVisited.add(filtered.id);

  const children: RunbookHierarchyNode[] = [];
  if (depth < MAX_NESTING_DEPTH) {
    const linkRes = await ctx.db.query<RunbookLinkDbRow>(
      `SELECT * FROM runbook_links WHERE parent_runbook_id = $1`,
      [filtered.id]
    );
    const linkBySlot = new Map<string, RunbookLinkDbRow>();
    for (const l of linkRes.rows) linkBySlot.set(l.parent_slot_id, l);

    const childIds = Array.from(new Set(linkRes.rows.map((l) => l.child_runbook_id))).filter(
      (id) => !nextVisited.has(id)
    );
    const childById = new Map<string, RunbookRecord>();
    if (childIds.length > 0) {
      const childRows = await ctx.db.query<RunbookDbRow>(
        `SELECT * FROM runbooks WHERE id = ANY($1::text[])`,
        [childIds]
      );
      for (const r of childRows.rows) childById.set(r.id, rowToRunbook(r, 'owner'));
    }

    // Strikte Zero-Leak-Reihenfolge: Nur sichtbare Slots von `filtered` durchlaufen!
    const orderedSections = [...filtered.sections].sort((a, b) => a.sortOrder - b.sortOrder);
    for (const sec of orderedSections) {
      const secSlots = filtered.slots
        .filter((s) => s.sectionId === sec.id)
        .sort((a, b) => a.sortOrder - b.sortOrder);
      for (const slot of secSlots) {
        const link = linkBySlot.get(slot.id);
        if (!link) continue;
        const child = childById.get(link.child_runbook_id);
        if (!child || nextVisited.has(child.id)) continue;
        const slotTiming = sched.bySlotId[slot.id];
        const childStart = slotTiming?.startLabel ?? effectiveStart;
        const childBudget = slotTiming?.effectiveDurationMinutes ?? slot.durationMinutes ?? null;
        const childNode = await buildHierarchyTree(
          ctx,
          child,
          actor,
          depth + 1,
          slot.id,
          slot.title,
          link.link_mode,
          childStart,
          childBudget,
          nextVisited
        );
        children.push(childNode);
      }
    }
  }

  return {
    runbook: filtered,
    depth,
    parentSlotId,
    parentSlotTitle,
    linkMode,
    inheritedStartTime: effectiveStart,
    budgetMinutes,
    plannedMinutes,
    overBudgetMinutes,
    children,
  };
}

/** Lädt ein privates Runbook streng exklusiv für dessen Ersteller (`scope_type='user' AND scope_id=ctx.user.uuid`). */
async function loadPersonalRunbookRow(
  ctx: Pick<PluginBackendKontext, 'db' | 'user'>,
  runbookId: string
): Promise<RunbookDbRow | null> {
  const res = await ctx.db.query<RunbookDbRow>(
    `SELECT * FROM runbooks WHERE id = $1`,
    [runbookId]
  );
  const row = res.rows[0];
  if (!row) return null;
  if (row.scope_type === 'user' && row.scope_id === ctx.user.uuid) {
    return row;
  }
  return null;
}

async function upsertBlockDefRow(
  ctx: Pick<PluginBackendKontext, 'db'>,
  def: BlockDefinition
): Promise<void> {
  await ctx.db.query(
    `INSERT INTO block_definitions (
      id, scope_type, scope_id, slug, name, description, placement,
      visual_json, fields_json, default_duration_mode, default_duration_minutes,
      default_rules_json, default_payload_json, created_by, created_at, updated_at
    ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)
    ON CONFLICT (scope_type, scope_id, slug) DO UPDATE SET
      name = EXCLUDED.name,
      description = EXCLUDED.description,
      placement = EXCLUDED.placement,
      visual_json = EXCLUDED.visual_json,
      fields_json = EXCLUDED.fields_json,
      default_duration_mode = EXCLUDED.default_duration_mode,
      default_duration_minutes = EXCLUDED.default_duration_minutes,
      default_rules_json = EXCLUDED.default_rules_json,
      default_payload_json = EXCLUDED.default_payload_json,
      updated_at = EXCLUDED.updated_at`,
    [
      def.id,
      def.scopeType,
      def.scopeId,
      def.slug,
      def.name,
      def.description,
      def.placement,
      JSON.stringify(def.visual),
      JSON.stringify(def.fields),
      def.defaultDurationMode,
      def.defaultDurationMinutes,
      JSON.stringify(def.defaultRules),
      JSON.stringify(def.defaultPayload),
      def.createdBy,
      def.createdAt,
      def.updatedAt,
    ]
  );
}

/**
 * Kopiert referenzierte Custom-Block-Definitionen aus dem Quell-Scope in den Ziel-Scope,
 * sofern der Slug dort noch nicht vorhanden ist (verhindert defekte Blöcke im Team-Space).
 */
async function ensureReferencedBlockDefsInScope(
  ctx: Pick<PluginBackendKontext, 'db' | 'user'>,
  sourceScopeType: 'user' | 'space',
  sourceScopeId: string,
  targetScopeType: 'user' | 'space',
  targetScopeId: string,
  runbook: Pick<RunbookRecord, 'metaBlocks' | 'slots'>
): Promise<BlockDefinition[]> {
  if (sourceScopeType === targetScopeType && sourceScopeId === targetScopeId) return [];
  const builtinSlugs = new Set(BUILTIN_BLOCK_DEFINITIONS.map((b) => b.slug));
  const usedSlugs = new Set<string>();
  for (const m of runbook.metaBlocks) {
    if (!builtinSlugs.has(m.blockTypeSlug)) usedSlugs.add(m.blockTypeSlug);
  }
  for (const s of runbook.slots) {
    if (!builtinSlugs.has(s.blockTypeSlug)) usedSlugs.add(s.blockTypeSlug);
  }
  if (usedSlugs.size === 0) return [];

  const [sourceRes, targetRes] = await Promise.all([
    ctx.db.query<BlockDefDbRow>(
      `SELECT * FROM block_definitions WHERE scope_type = $1 AND scope_id = $2 ORDER BY updated_at DESC`,
      [sourceScopeType, sourceScopeId]
    ),
    ctx.db.query<BlockDefDbRow>(
      `SELECT * FROM block_definitions WHERE scope_type = $1 AND scope_id = $2 ORDER BY updated_at DESC`,
      [targetScopeType, targetScopeId]
    ),
  ]);

  const existingTargetSlugs = new Set(targetRes.rows.map((r) => r.slug));
  const copied: BlockDefinition[] = [];
  const now = new Date().toISOString();

  for (const row of sourceRes.rows) {
    if (!usedSlugs.has(row.slug) || existingTargetSlugs.has(row.slug)) continue;
    const srcDef = rowToBlockDef(row);
    const copy: BlockDefinition = {
      ...srcDef,
      id: createId('bdef'),
      scopeType: targetScopeType,
      scopeId: targetScopeId,
      defaultPayload: clonePayloadWithFreshIds(srcDef.defaultPayload),
      createdBy: ctx.user.uuid,
      createdAt: now,
      updatedAt: now,
    };
    await upsertBlockDefRow(ctx, copy);
    existingTargetSlugs.add(copy.slug);
    copied.push(copy);
  }
  return copied;
}

function findTargetSpaceAccess(
  ctx: PluginBackendKontext,
  targetSpaceId: string
): { allowed: true } | { allowed: false; response: PluginBackendAntwort } {
  const fromMemberSpaces = ctx.memberSpaces?.find((ms) => ms.spaceId === targetSpaceId);
  const fromActiveSpace = ctx.space?.id === targetSpaceId ? ctx.space : null;

  const status = fromActiveSpace?.status ?? fromMemberSpaces?.status ?? null;
  const role = fromActiveSpace ? ctx.effectiveRole : (fromMemberSpaces?.effectiveRole ?? null);

  if (!fromMemberSpaces && !fromActiveSpace) {
    return {
      allowed: false,
      response: { status: 403, body: { fehler: 'Kein Zugriff auf den Ziel-Space.' } },
    };
  }
  if (status === 'LOCKED') {
    return {
      allowed: false,
      response: {
        status: 423,
        body: { fehler: 'Der Ziel-Space ist vorübergehend gesperrt (Lesemodus).', code: 'SPACE_LOCKED' },
      },
    };
  }
  if (status === 'ARCHIVED') {
    return {
      allowed: false,
      response: {
        status: 409,
        body: { fehler: 'Der Ziel-Space ist archiviert und schreibgeschützt.', code: 'SPACE_ARCHIVED' },
      },
    };
  }
  if (role !== 'SPACE_ADMIN' && role !== 'STAFF') {
    return {
      allowed: false,
      response: {
        status: 403,
        body: { fehler: 'Nur Space-Admins und Staff dürfen Vorlagen dauerhaft in einen Space kopieren.' },
      },
    };
  }
  return { allowed: true };
}

function findSourceSpaceActor(
  ctx: PluginBackendKontext,
  sourceSpaceId: string
): ActorContext | null {
  if (ctx.space?.id === sourceSpaceId) {
    return buildActor(ctx);
  }
  const ms = ctx.memberSpaces?.find((s) => s.spaceId === sourceSpaceId);
  if (!ms) return null;
  return {
    userUuid: ctx.user.uuid,
    displayName: ctx.user.vollerName,
    effectiveRole: ms.effectiveRole,
    userTags: ms.tags ?? [],
    isReadOnly: ms.status !== 'ACTIVE' || ms.effectiveRole === 'GUEST',
    scopeType: 'space',
    scopeId: ms.spaceId,
  };
}

async function saveRunbookStructure(
  ctx: PluginBackendKontext,
  runbook: RunbookRecord
): Promise<RunbookRecord> {
  const now = new Date().toISOString();
  await ctx.db.query(
    `UPDATE runbooks
     SET title = $2,
         subtitle = $3,
         kind = $4,
         status = $5,
         template_category = $6,
         event_uri = $7,
         event_snapshot_json = $8,
         start_time = $9,
         end_time = $10,
         meta_blocks_json = $11,
         sections_json = $12,
         slots_json = $13,
         couplings_json = $14,
         updated_at = $15
     WHERE id = $1`,
    [
      runbook.id,
      runbook.title,
      runbook.subtitle,
      runbook.kind,
      runbook.status,
      runbook.templateCategory,
      runbook.eventUri,
      runbook.eventSnapshot ? JSON.stringify(runbook.eventSnapshot) : null,
      runbook.startTime,
      runbook.endTime,
      JSON.stringify(runbook.metaBlocks),
      JSON.stringify(runbook.sections),
      JSON.stringify(runbook.slots),
      JSON.stringify(runbook.couplings),
      now,
    ]
  );
  return { ...runbook, updatedAt: now };
}

async function insertRunbook(
  ctx: PluginBackendKontext,
  runbook: RunbookRecord
): Promise<RunbookRecord> {
  await ctx.db.query(
    `INSERT INTO runbooks (
      id, scope_type, scope_id, kind, status, title, subtitle, template_category,
      event_uri, event_snapshot_json, start_time, end_time,
      meta_blocks_json, sections_json, slots_json, couplings_json,
      created_by, created_at, updated_at,
      parent_runbook_id, parent_slot_id, delegated_to_user_uuid
    ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22)`,
    [
      runbook.id,
      runbook.scopeType,
      runbook.scopeId,
      runbook.kind,
      runbook.status,
      runbook.title,
      runbook.subtitle,
      runbook.templateCategory,
      runbook.eventUri,
      runbook.eventSnapshot ? JSON.stringify(runbook.eventSnapshot) : null,
      runbook.startTime,
      runbook.endTime,
      JSON.stringify(runbook.metaBlocks),
      JSON.stringify(runbook.sections),
      JSON.stringify(runbook.slots),
      JSON.stringify(runbook.couplings),
      runbook.createdBy,
      runbook.createdAt,
      runbook.updatedAt,
      runbook.parentRunbookId ?? null,
      runbook.parentSlotId ?? null,
      runbook.delegatedToUserUuid ?? null,
    ]
  );
  return runbook;
}

async function listAccessibleRunbooks(ctx: PluginBackendKontext): Promise<RunbookRecord[]> {
  const { scopeType, scopeId } = getScope(ctx);
  const actor = buildActor(ctx);
  const ownRes = await ctx.db.query<RunbookDbRow>(
    `SELECT * FROM runbooks WHERE scope_type = $1 AND scope_id = $2 ORDER BY updated_at DESC`,
    [scopeType, scopeId]
  );
  const byId = new Map<string, RunbookRecord>();
  for (const row of ownRes.rows) {
    byId.set(row.id, filterRunbookForActor(rowToRunbook(row, 'owner'), actor));
  }

  // Delegierte Sub-Runbooks für den angemeldeten Nutzer immer mit einbeziehen (sowohl in /me als auch im Space!)
  const delRes = await ctx.db.query<RunbookDbRow>(
    `SELECT * FROM runbooks WHERE delegated_to_user_uuid = $1 ORDER BY updated_at DESC`,
    [ctx.user.uuid]
  );
  for (const row of delRes.rows) {
    if (!byId.has(row.id)) {
      byId.set(row.id, filterRunbookForActor(rowToRunbook(row, 'owner'), actor));
    }
  }

  if (ctx.grants) {
    const grants = await ctx.grants.listAccessibleForCurrentUser('plan');
    const sharedIds = grants.map((g) => g.resourceId).filter((id) => !byId.has(id));
    if (sharedIds.length > 0) {
      const sharedRes = await ctx.db.query<RunbookDbRow>(
        `SELECT * FROM runbooks WHERE id = ANY($1::text[])`,
        [sharedIds]
      );
      for (const row of sharedRes.rows) {
        byId.set(row.id, filterRunbookForActor(rowToRunbook(row, 'shared'), actor));
      }
    }
  }

  return enrichRunbooksWithHierarchyMeta(ctx, Array.from(byId.values()), actor);
}

async function listCustomBlockDefs(ctx: PluginBackendKontext): Promise<BlockDefinition[]> {
  const { scopeType, scopeId } = getScope(ctx);
  const res = await ctx.db.query<BlockDefDbRow>(
    `SELECT * FROM block_definitions WHERE scope_type = $1 AND scope_id = $2 ORDER BY updated_at DESC`,
    [scopeType, scopeId]
  );
  return res.rows.map(rowToBlockDef);
}

/**
 * Lädt im Space-Kontext die persönlichen Vorlagen, unverknüpften Entwürfe und Custom-Bausteine
 * des angemeldeten Nutzers (`scope_type='user' AND scope_id=ctx.user.uuid`).
 * Niemals sichtbar für andere Mitglieder.
 */
async function listPersonalLibrary(ctx: PluginBackendKontext): Promise<PersonalLibraryData> {
  const { scopeType } = getScope(ctx);
  if (scopeType !== 'space') {
    return { templates: [], drafts: [], blockDefinitions: [] };
  }
  const [rbRes, bdRes] = await Promise.all([
    ctx.db.query<RunbookDbRow>(
      `SELECT * FROM runbooks WHERE scope_type = $1 AND scope_id = $2 ORDER BY updated_at DESC`,
      ['user', ctx.user.uuid]
    ),
    ctx.db.query<BlockDefDbRow>(
      `SELECT * FROM block_definitions WHERE scope_type = $1 AND scope_id = $2 ORDER BY updated_at DESC`,
      ['user', ctx.user.uuid]
    ),
  ]);

  const templates: RunbookRecord[] = [];
  const drafts: RunbookRecord[] = [];
  for (const row of rbRes.rows) {
    if (row.kind === 'template') {
      templates.push(rowToRunbook(row, 'owner'));
    } else if (row.kind === 'draft' && !row.event_uri) {
      drafts.push(rowToRunbook(row, 'owner'));
    }
  }

  const enrichedDrafts = await enrichRunbooksWithHierarchyMeta(ctx, drafts, buildActor(ctx));

  return {
    templates,
    drafts: enrichedDrafts,
    blockDefinitions: bdRes.rows.map(rowToBlockDef),
  };
}

function normalizePath(rawPath: string): string {
  const trimmed = rawPath.split('?')[0].replace(/\/+$/, '');
  return trimmed || '/';
}

function createStarterBlankRunbook(params: {
  scopeType: 'user' | 'space';
  scopeId: string;
  kind: RunbookKind;
  title: string;
  subtitle?: string;
  templateCategory?: string;
  startTime?: string;
  endTime?: string | null;
  eventUri?: string | null;
  eventSnapshot?: EventSnapshot | null;
  createdBy: string;
}): RunbookRecord {
  const id = `rb_${globalThis.crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
  const now = new Date().toISOString();
  const metaBlocks: RunbookMetaBlock[] = params.eventSnapshot?.location
    ? [
        {
          id: createId('meta'),
          runbookId: id,
          blockTypeSlug: 'location_meta',
          title: 'Treffpunkt & Ort',
          sortOrder: 0,
          payload: {
            metaEntries: [{ key: 'Ort', value: params.eventSnapshot.location }],
            richtext: '',
          },
          rules: createDefaultRules(),
          attachments: [],
        },
      ]
    : [];

  return {
    id,
    uri: buildRunbookUri(id),
    scopeType: params.scopeType,
    scopeId: params.scopeId,
    kind: params.kind,
    status: params.kind === 'template' ? 'published' : 'draft',
    title: sanitizeText(params.title, 120) || 'Neues Event-Runbook',
    subtitle: sanitizeText(params.subtitle ?? '', 200),
    templateCategory: sanitizeText(params.templateCategory ?? 'Training', 60) || 'Training',
    eventUri: params.eventUri ?? null,
    eventSnapshot: params.eventSnapshot ?? null,
    startTime: parseTimeToMinutes(params.startTime) !== null ? params.startTime! : '18:30',
    endTime: parseTimeToMinutes(params.endTime) !== null ? params.endTime! : null,
    metaBlocks,
    sections: [],
    slots: [],
    couplings: [],
    createdBy: params.createdBy,
    createdAt: now,
    updatedAt: now,
    accessMode: 'owner',
  };
}

export const backendPlugin: SidelineBackendPlugin = {
  manifest: manifestJson as unknown as PluginManifest,
  migrations: RUNBOOK_MIGRATIONS,

  async handleRequest(
    req: PluginBackendAnfrage,
    ctx: PluginBackendKontext
  ): Promise<PluginBackendAntwort> {
    const method = req.method.toUpperCase();
    const route = normalizePath(req.path);
    const { scopeType, scopeId } = getScope(ctx);
    const actor = buildActor(ctx);
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;

    // 1. Bootstrap (Runbooks, Vorlagen, Custom-Block-Definitionen + eigene private Bibliothek im Space)
    if (method === 'GET' && (route === '/bootstrap' || route === '/status')) {
      const [runbooks, blockDefinitions, personalLibrary] = await Promise.all([
        listAccessibleRunbooks(ctx),
        listCustomBlockDefs(ctx),
        listPersonalLibrary(ctx),
      ]);
      return {
        status: 200,
        body: {
          scopeType,
          scopeId,
          effectiveRole: ctx.effectiveRole,
          userTags: ctx.userTags,
          isReadOnly: ctx.isReadOnly,
          runbooks,
          blockDefinitions,
          personalLibrary,
        },
      };
    }

    // 2. Runbooks auflisten / neu anlegen
    if (method === 'GET' && route === '/runbooks') {
      const runbooks = await listAccessibleRunbooks(ctx);
      return { status: 200, body: { runbooks } };
    }

    if (method === 'POST' && route === '/runbooks') {
      if (ctx.isReadOnly) return readOnlyAntwort(ctx);
      if (scopeType === 'space' && ctx.effectiveRole === 'GUEST') {
        return { status: 403, body: { fehler: 'Gäste können keine Runbooks anlegen.' } };
      }

      const templateId = typeof body.templateId === 'string' ? body.templateId : null;
      const draftId = typeof body.draftId === 'string' ? body.draftId : null;
      const kind: RunbookKind =
        body.kind === 'event' || body.kind === 'template' ? body.kind : 'draft';
      const eventUriRaw = typeof body.eventUri === 'string' && SIDELINE_URI_REGEX.test(body.eventUri)
        ? body.eventUri
        : null;
      const rawSnap = body.eventSnapshot && typeof body.eventSnapshot === 'object'
        ? (body.eventSnapshot as Record<string, unknown>)
        : null;
      const eventSnapshot: EventSnapshot | null =
        eventUriRaw && rawSnap
          ? {
              eventUri: eventUriRaw,
              eventId: parseEventIdFromUri(eventUriRaw) ?? sanitizeText(rawSnap.eventId, 64),
              title: sanitizeText(rawSnap.title, 120) || 'Kalender-Termin',
              category: sanitizeText(rawSnap.category, 60) || undefined,
              location: sanitizeText(rawSnap.location, 120) || undefined,
              startsAt: sanitizeText(rawSnap.startsAt, 40) || undefined,
              endsAt: sanitizeText(rawSnap.endsAt, 40) || undefined,
            }
          : null;

      // Option A: Bestehenden Entwurf (aus aktivem Scope ODER privatem Bereich des Erstellers) übernehmen
      if (draftId) {
        const activeLoaded = await loadRunbookRow(ctx, draftId);
        const personalRow = !activeLoaded ? await loadPersonalRunbookRow(ctx, draftId) : null;

        if (activeLoaded && activeLoaded.accessMode === 'owner' && eventUriRaw) {
          const existing = rowToRunbook(activeLoaded.row, 'owner');
          if (!isRunbookManager(existing, actor)) {
            return { status: 403, body: { fehler: 'Keine Berechtigung zum Verknüpfen dieses Entwurfs.' } };
          }
          const linked: RunbookRecord = {
            ...existing,
            kind: 'event',
            eventUri: eventUriRaw,
            eventSnapshot,
            startTime:
              parseTimeToMinutes(body.startTime as string) !== null
                ? String(body.startTime)
                : existing.startTime,
            endTime:
              parseTimeToMinutes(body.endTime as string) !== null
                ? String(body.endTime)
                : existing.endTime,
          };
          const saved = await saveRunbookStructure(ctx, linked);
          emitMetric(ctx, 'runbook.event_attached');
          return { status: 200, body: { runbook: filterRunbookForActor(saved, actor) } };
        }

        const sourceRow =
          activeLoaded?.row ??
          (personalRow && personalRow.kind === 'draft' && !personalRow.event_uri ? personalRow : null);
        if (!sourceRow) {
          return { status: 404, body: { fehler: 'Entwurf nicht gefunden.' } };
        }
        const sourceDraft = rowToRunbook(sourceRow, 'owner');
        const newId = `rb_${globalThis.crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
        const now = new Date().toISOString();
        const remapped = remapStructureIds(
          newId,
          sourceDraft.metaBlocks,
          sourceDraft.sections,
          sourceDraft.slots,
          sourceDraft.couplings
        );
        const copiedBlocks = await ensureReferencedBlockDefsInScope(
          ctx,
          sourceDraft.scopeType,
          sourceDraft.scopeId,
          scopeType,
          scopeId,
          sourceDraft
        );
        const created: RunbookRecord = {
          id: newId,
          uri: buildRunbookUri(newId),
          scopeType,
          scopeId,
          kind: eventUriRaw ? 'event' : 'draft',
          status: 'draft',
          title: sanitizeText(body.title, 120) || eventSnapshot?.title || sourceDraft.title,
          subtitle: sanitizeText(body.subtitle, 200) || sourceDraft.subtitle,
          templateCategory: sanitizeText(body.templateCategory, 60) || sourceDraft.templateCategory,
          eventUri: eventUriRaw,
          eventSnapshot,
          startTime:
            parseTimeToMinutes(body.startTime as string) !== null
              ? String(body.startTime)
              : sourceDraft.startTime,
          endTime:
            parseTimeToMinutes(body.endTime as string) !== null
              ? String(body.endTime)
              : sourceDraft.endTime,
          ...remapped,
          createdBy: ctx.user.uuid,
          createdAt: now,
          updatedAt: now,
          accessMode: 'owner',
        };
        await insertRunbook(ctx, created);
        emitMetric(ctx, 'runbook.created_from_draft');
        return {
          status: 201,
          body: { runbook: filterRunbookForActor(created, actor), copiedBlockDefinitions: copiedBlocks },
        };
      }

      // Option B: Aus bestehender Vorlage erstellen (aktiver Scope ODER private Vorlage des Erstellers)
      if (templateId) {
        const activeLoaded = await loadRunbookRow(ctx, templateId);
        const personalRow = !activeLoaded ? await loadPersonalRunbookRow(ctx, templateId) : null;
        const tplRow =
          activeLoaded?.row ?? (personalRow && personalRow.kind === 'template' ? personalRow : null);
        if (!tplRow) {
          return { status: 404, body: { fehler: 'Vorlage nicht gefunden.' } };
        }
        const tpl = rowToRunbook(tplRow, activeLoaded?.accessMode ?? 'owner');
        const newId = `rb_${globalThis.crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
        const now = new Date().toISOString();
        const remapped = remapStructureIds(
          newId,
          tpl.metaBlocks,
          tpl.sections,
          tpl.slots,
          tpl.couplings
        );
        const copiedBlocks = await ensureReferencedBlockDefsInScope(
          ctx,
          tpl.scopeType,
          tpl.scopeId,
          scopeType,
          scopeId,
          tpl
        );
        const created: RunbookRecord = {
          id: newId,
          uri: buildRunbookUri(newId),
          scopeType,
          scopeId,
          kind: eventUriRaw ? 'event' : kind,
          status: 'draft',
          title: sanitizeText(body.title, 120) || eventSnapshot?.title || `${tpl.title}`,
          subtitle: sanitizeText(body.subtitle, 200) || tpl.subtitle,
          templateCategory: sanitizeText(body.templateCategory, 60) || tpl.templateCategory,
          eventUri: eventUriRaw,
          eventSnapshot,
          startTime:
            parseTimeToMinutes(body.startTime as string) !== null
              ? String(body.startTime)
              : tpl.startTime,
          endTime:
            parseTimeToMinutes(body.endTime as string) !== null
              ? String(body.endTime)
              : tpl.endTime,
          ...remapped,
          createdBy: ctx.user.uuid,
          createdAt: now,
          updatedAt: now,
          accessMode: 'owner',
        };
        await insertRunbook(ctx, created);
        emitMetric(ctx, 'runbook.created_from_template');
        return {
          status: 201,
          body: { runbook: filterRunbookForActor(created, actor), copiedBlockDefinitions: copiedBlocks },
        };
      }

      // Option C: Neues Blanko-Runbook anlegen
      const created = createStarterBlankRunbook({
        scopeType,
        scopeId,
        kind: eventUriRaw ? 'event' : kind,
        title: sanitizeText(body.title, 120) || eventSnapshot?.title || 'Neues Event-Runbook',
        subtitle: sanitizeText(body.subtitle, 200),
        templateCategory: sanitizeText(body.templateCategory, 60) || eventSnapshot?.category || 'Training',
        startTime: typeof body.startTime === 'string' ? body.startTime : '18:30',
        endTime: typeof body.endTime === 'string' ? body.endTime : null,
        eventUri: eventUriRaw,
        eventSnapshot,
        createdBy: ctx.user.uuid,
      });
      await insertRunbook(ctx, created);
      emitMetric(ctx, 'runbook.created');
      return { status: 201, body: { runbook: filterRunbookForActor(created, actor) } };
    }

    // 4b. Rekursiver Hierarchie-Baum für Detail-Ansicht & Ebenen-Export (Zero-Leak je Ebene)
    const treeMatch = /^\/runbooks\/([a-zA-Z0-9._-]+)\/tree$/.exec(route);
    if (method === 'GET' && treeMatch) {
      const rbId = treeMatch[1];
      let loaded = await loadRunbookRow(ctx, rbId);
      if (!loaded) {
        const personal = await loadPersonalRunbookRow(ctx, rbId);
        if (personal) loaded = { row: personal, accessMode: 'owner' };
      }
      if (!loaded) return { status: 404, body: { fehler: 'Runbook nicht gefunden.' } };
      const root = rowToRunbook(loaded.row, loaded.accessMode);
      const tree = await buildHierarchyTree(ctx, root, actor, 0);
      return { status: 200, body: { tree } };
    }

    // 4c. Sub-Runbook an einen Slot anhängen (Instanz aus Vorlage/Neu oder Live-Verknüpfung eines Entwurfs)
    const subRunbookMatch = /^\/runbooks\/([a-zA-Z0-9._-]+)\/slots\/([a-zA-Z0-9._-]+)\/sub-runbook$/.exec(route);
    if (subRunbookMatch) {
      if (ctx.isReadOnly) return readOnlyAntwort(ctx);
      const [, parentId, slotId] = subRunbookMatch;
      const loaded = await loadRunbookRow(ctx, parentId);
      if (!loaded || loaded.accessMode !== 'owner') {
        return { status: 404, body: { fehler: 'Eltern-Runbook nicht gefunden oder schreibgeschützt.' } };
      }
      const parentRunbook = rowToRunbook(loaded.row, 'owner');
      const targetSlot = parentRunbook.slots.find((s) => s.id === slotId);
      if (!targetSlot) {
        return { status: 404, body: { fehler: 'Zeitslot nicht gefunden.' } };
      }
      if (!isRunbookManager(parentRunbook, actor) && !canEditBlock(targetSlot.rules, parentRunbook, actor)) {
        return { status: 403, body: { fehler: 'Keine Berechtigung zum Einbetten eines Sub-Runbooks in diesen Slot.' } };
      }

      if (method === 'DELETE') {
        await ctx.db.query(
          `DELETE FROM runbook_links WHERE parent_runbook_id = $1 AND parent_slot_id = $2`,
          [parentId, slotId]
        );
        const nextSlots = parentRunbook.slots.map((s) =>
          s.id === slotId ? { ...s, subRunbook: null } : s
        );
        const saved = await saveRunbookStructure(ctx, { ...parentRunbook, slots: nextSlots });
        const [enriched] = await enrichRunbooksWithHierarchyMeta(ctx, [filterRunbookForActor(saved, actor)], actor);
        return { status: 200, body: { runbook: enriched } };
      }

      if (method === 'POST') {
        const source =
          body.source === 'template' || body.source === 'draft' ? body.source : 'blank';
        const delegatedToUserUuid =
          typeof body.delegatedToUserUuid === 'string' && body.delegatedToUserUuid.trim()
            ? sanitizeText(body.delegatedToUserUuid, 80)
            : null;
        const parentSchedule = computeRunbookSchedule(parentRunbook);
        const slotTiming = parentSchedule.bySlotId[slotId];
        const inheritedStart = slotTiming?.startLabel ?? parentRunbook.startTime;
        const inheritedEnd =
          slotTiming?.endLabel && parseTimeToMinutes(slotTiming.endLabel) !== null
            ? slotTiming.endLabel
            : null;

        const { maxAncestorDepth, ancestorIds } = await getAncestorInfo(ctx, parentId);
        if (maxAncestorDepth >= MAX_NESTING_DEPTH) {
          return {
            status: 400,
            body: {
              fehler: 'Maximale Verschachtelungstiefe von 3 Ebenen (Hauptplan → Gruppe → Station) erreicht.',
              code: 'MAX_NESTING_DEPTH',
            },
          };
        }

        const now = new Date().toISOString();
        let childRunbook: RunbookRecord;
        let linkMode: SubRunbookLinkMode;

        if (source === 'draft') {
          const draftId = typeof body.draftId === 'string' ? body.draftId : '';
          if (!draftId) {
            return { status: 400, body: { fehler: 'Entwurfs-ID erforderlich.' } };
          }
          if (draftId === parentId || ancestorIds.has(draftId)) {
            return {
              status: 400,
              body: {
                fehler: 'Zyklische Sub-Runbook-Verknüpfung erkannt und abgewiesen.',
                code: 'SUB_RUNBOOK_CYCLE',
              },
            };
          }
          const activeDraft = await loadRunbookRow(ctx, draftId);
          const personalDraft = !activeDraft ? await loadPersonalRunbookRow(ctx, draftId) : null;
          const draftRow =
            activeDraft?.row ??
            (personalDraft && personalDraft.kind !== 'template' ? personalDraft : null);
          if (!draftRow || draftRow.kind === 'template') {
            return { status: 404, body: { fehler: 'Entwurf nicht gefunden.' } };
          }
          const childSubtreeDepth = await getMaxSubtreeDepth(ctx, draftRow.id);
          if (maxAncestorDepth + 1 + childSubtreeDepth > MAX_NESTING_DEPTH) {
            return {
              status: 400,
              body: {
                fehler: 'Verknüpfung würde die maximale Tiefe von 3 Ebenen überschreiten.',
                code: 'MAX_NESTING_DEPTH',
              },
            };
          }
          childRunbook = rowToRunbook(draftRow, 'owner');
          linkMode = 'linked_draft';
        } else {
          // Vorlage oder leer delegiert -> neue eigenständige Sub-Runbook-Instanz!
          // Ist eine zuständige Person gesetzt, erscheint die Instanz direkt in deren persönlichem Bereich.
          const targetChildScopeType: 'user' | 'space' = delegatedToUserUuid ? 'user' : scopeType;
          const targetChildScopeId = delegatedToUserUuid ?? scopeId;
          const newId = `rb_${globalThis.crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
          const customTitle = sanitizeText(body.title, 120) || targetSlot.title;

          if (source === 'template') {
            const templateId = typeof body.templateId === 'string' ? body.templateId : '';
            const activeTpl = templateId ? await loadRunbookRow(ctx, templateId) : null;
            const personalTpl = !activeTpl && templateId ? await loadPersonalRunbookRow(ctx, templateId) : null;
            const tplRow =
              activeTpl?.row ?? (personalTpl && personalTpl.kind === 'template' ? personalTpl : null);
            if (!tplRow) {
              return { status: 404, body: { fehler: 'Vorlage nicht gefunden.' } };
            }
            const tpl = rowToRunbook(tplRow, 'owner');
            const remapped = remapStructureIds(
              newId,
              tpl.metaBlocks,
              tpl.sections,
              tpl.slots,
              tpl.couplings
            );
            await ensureReferencedBlockDefsInScope(
              ctx,
              tpl.scopeType,
              tpl.scopeId,
              targetChildScopeType,
              targetChildScopeId,
              tpl
            );
            childRunbook = {
              id: newId,
              uri: buildRunbookUri(newId),
              scopeType: targetChildScopeType,
              scopeId: targetChildScopeId,
              kind: 'draft',
              status: 'draft',
              title: customTitle || tpl.title,
              subtitle: tpl.subtitle || `Unter-Runbook aus ${parentRunbook.title}`,
              templateCategory: tpl.templateCategory,
              eventUri: null,
              eventSnapshot: null,
              startTime: inheritedStart,
              endTime: inheritedEnd,
              ...remapped,
              createdBy: ctx.user.uuid,
              createdAt: now,
              updatedAt: now,
              accessMode: 'owner',
              parentRunbookId: parentId,
              parentSlotId: slotId,
              delegatedToUserUuid,
            };
          } else {
            const starterSecId = createId('sec');
            childRunbook = {
              id: newId,
              uri: buildRunbookUri(newId),
              scopeType: targetChildScopeType,
              scopeId: targetChildScopeId,
              kind: 'draft',
              status: 'draft',
              title: customTitle,
              subtitle: `Delegierter Bereich aus ${parentRunbook.title}`,
              templateCategory: parentRunbook.templateCategory,
              eventUri: null,
              eventSnapshot: null,
              startTime: inheritedStart,
              endTime: inheritedEnd,
              metaBlocks: [],
              sections: [
                {
                  id: starterSecId,
                  runbookId: newId,
                  title: 'Ablauf',
                  layout: 'full',
                  sortOrder: 0,
                  tracks: [],
                },
              ],
              slots: [
                {
                  id: createId('slot'),
                  runbookId: newId,
                  sectionId: starterSecId,
                  trackId: 'shared',
                  mergeTrackIds: [],
                  blockTypeSlug: 'standard_slot',
                  title: 'Erste Einheit',
                  sortOrder: 0,
                  durationMode: 'fixed_duration',
                  durationMinutes: Math.min(15, slotTiming?.effectiveDurationMinutes ?? 15),
                  fixedStartTime: null,
                  payload: { richtext: '' },
                  rules: createDefaultRules(),
                  attachments: [],
                },
              ],
              couplings: [],
              createdBy: ctx.user.uuid,
              createdAt: now,
              updatedAt: now,
              accessMode: 'owner',
              parentRunbookId: parentId,
              parentSlotId: slotId,
              delegatedToUserUuid,
            };
          }
          await insertRunbook(ctx, childRunbook);
          linkMode = 'instance';
        }

        // Link in runbook_links speichern (UPSERT je parent_runbook_id + parent_slot_id)
        const linkId = createId('rbl');
        await ctx.db.query(
          `INSERT INTO runbook_links (
            id, parent_runbook_id, parent_slot_id, child_runbook_id, link_mode, created_by, created_at
          ) VALUES ($1,$2,$3,$4,$5,$6,$7)
          ON CONFLICT (parent_runbook_id, parent_slot_id) DO UPDATE SET
            child_runbook_id = EXCLUDED.child_runbook_id,
            link_mode = EXCLUDED.link_mode,
            created_by = EXCLUDED.created_by,
            created_at = EXCLUDED.created_at`,
          [linkId, parentId, slotId, childRunbook.id, linkMode, ctx.user.uuid, now]
        );

        // Eltern-Slot aktualisieren (inkl. automatischem Verantwortlich/Schreibrecht bei Delegation)
        const effectiveDelegate =
          delegatedToUserUuid ??
          (linkMode === 'linked_draft' && childRunbook.scopeType === 'user'
            ? childRunbook.scopeId
            : null);

        const nextSlots = parentRunbook.slots.map((s) => {
          if (s.id !== slotId) return s;
          const nextRules = structuredClone(s.rules);
          if (effectiveDelegate) {
            if (!nextRules.responsibleFor.userUuids.includes(effectiveDelegate)) {
              nextRules.responsibleFor.userUuids.push(effectiveDelegate);
            }
            if (!nextRules.editableBy.userUuids.includes(effectiveDelegate)) {
              nextRules.editableBy.userUuids.push(effectiveDelegate);
            }
          }
          return {
            ...s,
            rules: nextRules,
            subRunbook: {
              runbookId: childRunbook.id,
              mode: linkMode,
              delegatedToUserUuid: effectiveDelegate,
              titleSnapshot: childRunbook.title,
            },
          };
        });

        const savedParent = await saveRunbookStructure(ctx, { ...parentRunbook, slots: nextSlots });
        const [enrichedParent] = await enrichRunbooksWithHierarchyMeta(
          ctx,
          [filterRunbookForActor(savedParent, actor)],
          actor
        );
        emitMetric(ctx, linkMode === 'linked_draft' ? 'runbook.sub_draft_linked' : 'runbook.sub_instance_created');
        return {
          status: 201,
          body: {
            runbook: enrichedParent,
            subRunbook: filterRunbookForActor(childRunbook, actor),
            linkMode,
          },
        };
      }
    }

    // 5. Einzelnes Runbook lesen / aktualisieren / löschen
    const singleRunbookMatch = /^\/runbooks\/([a-zA-Z0-9._-]+)$/.exec(route);
    if (singleRunbookMatch) {
      const rbId = singleRunbookMatch[1];
      let loaded = await loadRunbookRow(ctx, rbId);
      if (!loaded && method === 'GET') {
        const personal = await loadPersonalRunbookRow(ctx, rbId);
        if (personal) loaded = { row: personal, accessMode: 'owner' };
      }
      if (!loaded) return { status: 404, body: { fehler: 'Runbook nicht gefunden.' } };
      const fullRunbook = rowToRunbook(loaded.row, loaded.accessMode);

      if (method === 'GET') {
        const [enriched] = await enrichRunbooksWithHierarchyMeta(
          ctx,
          [filterRunbookForActor(fullRunbook, actor)],
          actor
        );
        return { status: 200, body: { runbook: enriched } };
      }

      if (ctx.isReadOnly) return readOnlyAntwort(ctx);
      if (loaded.accessMode !== 'owner') {
        return { status: 403, body: { fehler: 'Geteilte Runbooks sind schreibgeschützt.' } };
      }

      if (method === 'DELETE') {
        if (!isRunbookManager(fullRunbook, actor)) {
          return { status: 403, body: { fehler: 'Nur Planungsverantwortliche dürfen Runbooks löschen.' } };
        }
        await ctx.db.query(
          `DELETE FROM runbook_links WHERE parent_runbook_id = $1 OR child_runbook_id = $1`,
          [rbId]
        );
        await ctx.db.query(`DELETE FROM runbooks WHERE id = $1`, [rbId]);
        emitMetric(ctx, 'runbook.deleted');
        return { status: 200, body: { deleted: true, id: rbId } };
      }

      if (method === 'PATCH') {
        if (!isRunbookManager(fullRunbook, actor)) {
          return {
            status: 403,
            body: { fehler: 'Für Gesamtänderungen fehlen Planungsrechte. Nutze die block-spezifischen Endpunkte.' },
          };
        }

        const nextSections = Array.isArray(body.sections)
          ? (body.sections as TimelineSection[])
          : fullRunbook.sections;
        const nextSlots = Array.isArray(body.slots)
          ? (body.slots as TimelineSlot[])
          : fullRunbook.slots;
        const nextCouplings = Array.isArray(body.couplings)
          ? (body.couplings as SlotCoupling[])
          : fullRunbook.couplings;

        const cycle = detectCouplingCycle(nextSections, nextSlots, nextCouplings);
        if (cycle.hasCycle) {
          return {
            status: 400,
            body: {
              fehler: 'Zyklische Koppelung zwischen Zeitslots erkannt und abgewiesen.',
              code: 'COUPLING_CYCLE',
              cycleSlotIds: cycle.cycleSlotIds,
            },
          };
        }

        let nextEventUri = fullRunbook.eventUri;
        let nextEventSnapshot = fullRunbook.eventSnapshot;
        let nextKind = fullRunbook.kind;

        if (body.eventUri === null) {
          nextEventUri = null;
          nextEventSnapshot = null;
          if (fullRunbook.kind === 'event') nextKind = 'draft';
        } else if (typeof body.eventUri === 'string' && SIDELINE_URI_REGEX.test(body.eventUri)) {
          nextEventUri = body.eventUri;
          const rawSnap =
            body.eventSnapshot && typeof body.eventSnapshot === 'object'
              ? (body.eventSnapshot as Record<string, unknown>)
              : null;
          nextEventSnapshot = {
            eventUri: nextEventUri,
            eventId: parseEventIdFromUri(nextEventUri) ?? sanitizeText(rawSnap?.eventId, 64),
            title: sanitizeText(rawSnap?.title, 120) || 'Kalender-Termin',
            category: sanitizeText(rawSnap?.category, 60) || undefined,
            location: sanitizeText(rawSnap?.location, 120) || undefined,
            startsAt: sanitizeText(rawSnap?.startsAt, 40) || undefined,
            endsAt: sanitizeText(rawSnap?.endsAt, 40) || undefined,
          };
          if (fullRunbook.kind === 'draft') nextKind = 'event';
        }

        const nextMetaBlocks = Array.isArray(body.metaBlocks)
          ? (body.metaBlocks as RunbookMetaBlock[])
          : fullRunbook.metaBlocks;

        const updated: RunbookRecord = {
          ...fullRunbook,
          kind: nextKind,
          eventUri: nextEventUri,
          eventSnapshot: nextEventSnapshot,
          title: typeof body.title === 'string' ? sanitizeText(body.title, 120) || fullRunbook.title : fullRunbook.title,
          subtitle: typeof body.subtitle === 'string' ? sanitizeText(body.subtitle, 200) : fullRunbook.subtitle,
          status:
            body.status === 'draft' || body.status === 'published' || body.status === 'archived'
              ? body.status
              : fullRunbook.status,
          templateCategory:
            typeof body.templateCategory === 'string'
              ? sanitizeText(body.templateCategory, 60) || fullRunbook.templateCategory
              : fullRunbook.templateCategory,
          startTime:
            typeof body.startTime === 'string' && parseTimeToMinutes(body.startTime) !== null
              ? body.startTime
              : fullRunbook.startTime,
          endTime:
            body.endTime === null
              ? null
              : typeof body.endTime === 'string' && parseTimeToMinutes(body.endTime) !== null
                ? body.endTime
                : fullRunbook.endTime,
          metaBlocks: nextMetaBlocks,
          sections: nextSections,
          slots: nextSlots,
          couplings: nextCouplings,
        };

        if (scopeType === 'space' && (ctx.effectiveRole === 'SPACE_ADMIN' || ctx.effectiveRole === 'STAFF')) {
          await ensureReferencedBlockDefsInScope(ctx, 'user', ctx.user.uuid, scopeType, scopeId, updated);
        }

        const saved = await saveRunbookStructure(ctx, updated);
        const [enriched] = await enrichRunbooksWithHierarchyMeta(
          ctx,
          [filterRunbookForActor(saved, actor)],
          actor
        );
        return { status: 200, body: { runbook: enriched } };
      }
    }

    // 6. Granulares Block-Update (erlaubt delegierten Co-Trainern via `editableBy`!)
    const slotPatchMatch = /^\/runbooks\/([a-zA-Z0-9._-]+)\/slots\/([a-zA-Z0-9._-]+)$/.exec(route);
    if (method === 'PATCH' && slotPatchMatch) {
      if (ctx.isReadOnly) return readOnlyAntwort(ctx);
      const [, rbId, slotId] = slotPatchMatch;
      const loaded = await loadRunbookRow(ctx, rbId);
      if (!loaded || loaded.accessMode !== 'owner') {
        return { status: 404, body: { fehler: 'Runbook nicht gefunden.' } };
      }
      const fullRunbook = rowToRunbook(loaded.row, 'owner');
      const targetSlot = fullRunbook.slots.find((s) => s.id === slotId);
      if (!targetSlot) return { status: 404, body: { fehler: 'Zeitslot nicht gefunden.' } };

      if (!canEditBlock(targetSlot.rules, fullRunbook, actor)) {
        return { status: 403, body: { fehler: 'Kein Schreibrecht für diesen Zeitslot.' } };
      }

      const manager = isRunbookManager(fullRunbook, actor);
      const nextDurationMode =
        body.durationMode !== undefined ? sanitizeDurationMode(body.durationMode) : targetSlot.durationMode;
      const nextDurationMinutes =
        nextDurationMode === 'until_next_anchor'
          ? null
          : typeof body.durationMinutes === 'number'
            ? Math.max(1, Math.min(480, Math.round(body.durationMinutes)))
            : targetSlot.durationMinutes ?? 15;
      const nextFixedStart =
        body.fixedStartTime === null
          ? null
          : typeof body.fixedStartTime === 'string' && parseTimeToMinutes(body.fixedStartTime) !== null
            ? body.fixedStartTime
            : targetSlot.fixedStartTime;

      const updatedSlot: TimelineSlot = {
        ...targetSlot,
        title: typeof body.title === 'string' ? sanitizeText(body.title, 120) || targetSlot.title : targetSlot.title,
        durationMode: nextDurationMode,
        durationMinutes: nextDurationMinutes,
        fixedStartTime: nextFixedStart,
        payload: body.payload !== undefined ? sanitizeBlockPayload(body.payload) : targetSlot.payload,
        rules: manager && body.rules !== undefined ? sanitizeBlockRules(body.rules) : targetSlot.rules,
        mergeTrackIds:
          manager && Array.isArray(body.mergeTrackIds)
            ? body.mergeTrackIds.map((m) => sanitizeText(m, 48)).filter(Boolean)
            : targetSlot.mergeTrackIds,
        attachments: Array.isArray(body.attachments)
          ? (body.attachments as BlockAttachment[]).filter((a) => SIDELINE_URI_REGEX.test(a.uri))
          : targetSlot.attachments,
      };

      const nextSlots = fullRunbook.slots.map((s) => (s.id === slotId ? updatedSlot : s));
      const saved = await saveRunbookStructure(ctx, { ...fullRunbook, slots: nextSlots });
      const [enriched] = await enrichRunbooksWithHierarchyMeta(
        ctx,
        [filterRunbookForActor(saved, actor)],
        actor
      );
      return { status: 200, body: { runbook: enriched } };
    }

    // 7. Granulares Meta-Block-Update (inkl. Checklisten-Toggle für delegierte Betreuer!)
    const metaPatchMatch = /^\/runbooks\/([a-zA-Z0-9._-]+)\/meta-blocks\/([a-zA-Z0-9._-]+)$/.exec(route);
    if (method === 'PATCH' && metaPatchMatch) {
      if (ctx.isReadOnly) return readOnlyAntwort(ctx);
      const [, rbId, blockId] = metaPatchMatch;
      const loaded = await loadRunbookRow(ctx, rbId);
      if (!loaded || loaded.accessMode !== 'owner') {
        return { status: 404, body: { fehler: 'Runbook nicht gefunden.' } };
      }
      const fullRunbook = rowToRunbook(loaded.row, 'owner');
      const targetBlock = fullRunbook.metaBlocks.find((m) => m.id === blockId);
      if (!targetBlock) return { status: 404, body: { fehler: 'Meta-Block nicht gefunden.' } };

      if (!canEditBlock(targetBlock.rules, fullRunbook, actor)) {
        return { status: 403, body: { fehler: 'Kein Schreibrecht für diesen Meta-Block.' } };
      }

      const manager = isRunbookManager(fullRunbook, actor);
      const updatedBlock: RunbookMetaBlock = {
        ...targetBlock,
        title: typeof body.title === 'string' ? sanitizeText(body.title, 120) || targetBlock.title : targetBlock.title,
        payload: body.payload !== undefined ? sanitizeBlockPayload(body.payload) : targetBlock.payload,
        rules: manager && body.rules !== undefined ? sanitizeBlockRules(body.rules) : targetBlock.rules,
        attachments: Array.isArray(body.attachments)
          ? (body.attachments as BlockAttachment[]).filter((a) => SIDELINE_URI_REGEX.test(a.uri))
          : targetBlock.attachments,
      };

      const nextMeta = fullRunbook.metaBlocks.map((m) => (m.id === blockId ? updatedBlock : m));
      const saved = await saveRunbookStructure(ctx, { ...fullRunbook, metaBlocks: nextMeta });
      return { status: 200, body: { runbook: filterRunbookForActor(saved, actor) } };
    }

    // 8. Koppelung erstellen / entfernen (erlaubt auch delegierten Personen mit Schreibrecht auf Ziel-Slot!)
    const couplingsMatch = /^\/runbooks\/([a-zA-Z0-9._-]+)\/couplings(?:\/([a-zA-Z0-9._-]+))?$/.exec(route);
    if (couplingsMatch) {
      if (ctx.isReadOnly) return readOnlyAntwort(ctx);
      const [, rbId, couplingId] = couplingsMatch;
      const loaded = await loadRunbookRow(ctx, rbId);
      if (!loaded || loaded.accessMode !== 'owner') {
        return { status: 404, body: { fehler: 'Runbook nicht gefunden.' } };
      }
      const fullRunbook = rowToRunbook(loaded.row, 'owner');

      if (method === 'POST' && !couplingId) {
        const targetSlotId = sanitizeText(body.targetSlotId, 64);
        const dependsOnSlotId = sanitizeText(body.dependsOnSlotId, 64);
        const mode = body.mode === 'sync_start' ? ('sync_start' as const) : ('after_end' as const);
        const label = typeof body.label === 'string' ? sanitizeText(body.label, 80) : undefined;

        const targetSlot = fullRunbook.slots.find((s) => s.id === targetSlotId);
        const depSlot = fullRunbook.slots.find((s) => s.id === dependsOnSlotId);
        if (!targetSlot || !depSlot) {
          return { status: 404, body: { fehler: 'Ziel- oder Vorgänger-Slot nicht gefunden.' } };
        }
        if (!canCoupleSlots(depSlot, targetSlot, fullRunbook, actor)) {
          return {
            status: 403,
            body: { fehler: 'Keine Berechtigung, diese beiden Zeitslots zu koppeln.' },
          };
        }

        const cycle = detectCouplingCycle(
          fullRunbook.sections,
          fullRunbook.slots,
          fullRunbook.couplings,
          { targetSlotId, dependsOnSlotId, mode, label }
        );
        if (cycle.hasCycle) {
          return {
            status: 400,
            body: {
              fehler: 'Koppelung würde einen zeitlichen Zirkelbezug erzeugen.',
              code: 'COUPLING_CYCLE',
              cycleSlotIds: cycle.cycleSlotIds,
            },
          };
        }

        const alreadyExists = fullRunbook.couplings.some(
          (c) =>
            c.targetSlotId === targetSlotId &&
            c.dependsOnSlotId === dependsOnSlotId &&
            c.mode === mode
        );
        if (alreadyExists) {
          return { status: 200, body: { runbook: filterRunbookForActor(fullRunbook, actor) } };
        }

        const newCoupling: SlotCoupling = {
          id: createId('cpl'),
          runbookId: fullRunbook.id,
          targetSlotId,
          dependsOnSlotId,
          mode,
          label,
          createdBy: ctx.user.uuid,
        };
        const saved = await saveRunbookStructure(ctx, {
          ...fullRunbook,
          couplings: [...fullRunbook.couplings, newCoupling],
        });
        emitMetric(ctx, 'runbook.slot_coupled');
        return { status: 201, body: { runbook: filterRunbookForActor(saved, actor), coupling: newCoupling } };
      }

      if (method === 'DELETE' && couplingId) {
        const existing = fullRunbook.couplings.find((c) => c.id === couplingId);
        if (!existing) return { status: 404, body: { fehler: 'Koppelung nicht gefunden.' } };
        const targetSlot = fullRunbook.slots.find((s) => s.id === existing.targetSlotId);
        const canRemove =
          isRunbookManager(fullRunbook, actor) ||
          existing.createdBy === ctx.user.uuid ||
          (targetSlot ? canEditBlock(targetSlot.rules, fullRunbook, actor) : false);
        if (!canRemove) {
          return { status: 403, body: { fehler: 'Keine Berechtigung zum Entfernen dieser Koppelung.' } };
        }
        const saved = await saveRunbookStructure(ctx, {
          ...fullRunbook,
          couplings: fullRunbook.couplings.filter((c) => c.id !== couplingId),
        });
        return { status: 200, body: { runbook: filterRunbookForActor(saved, actor) } };
      }
    }

    // 9. Als Vorlage speichern
    const saveTplMatch = /^\/runbooks\/([a-zA-Z0-9._-]+)\/save-as-template$/.exec(route);
    if (method === 'POST' && saveTplMatch) {
      if (ctx.isReadOnly) return readOnlyAntwort(ctx);
      const rbId = saveTplMatch[1];
      const loaded = await loadRunbookRow(ctx, rbId);
      if (!loaded) return { status: 404, body: { fehler: 'Runbook nicht gefunden.' } };
      const source = rowToRunbook(loaded.row, loaded.accessMode);
      const newId = `tpl_${globalThis.crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
      const now = new Date().toISOString();
      const remapped = remapStructureIds(
        newId,
        source.metaBlocks,
        source.sections,
        source.slots,
        source.couplings
      );
      const tpl: RunbookRecord = {
        ...source,
        id: newId,
        uri: buildRunbookUri(newId),
        scopeType,
        scopeId,
        kind: 'template',
        status: 'published',
        title: sanitizeText(body.title, 120) || `${source.title} (Vorlage)`,
        templateCategory: sanitizeText(body.templateCategory, 60) || source.templateCategory,
        eventUri: null,
        eventSnapshot: null,
        ...remapped,
        createdBy: ctx.user.uuid,
        createdAt: now,
        updatedAt: now,
        accessMode: 'owner',
      };
      await insertRunbook(ctx, tpl);
      emitMetric(ctx, 'runbook.template_saved');
      return { status: 201, body: { runbook: tpl } };
    }

    // 10. Principal-Freigaben (`ctx.grants`)
    const grantsMatch = /^\/runbooks\/([a-zA-Z0-9._-]+)\/grants$/.exec(route);
    if (grantsMatch) {
      const rbId = grantsMatch[1];
      const loaded = await loadRunbookRow(ctx, rbId);
      if (!loaded) return { status: 404, body: { fehler: 'Runbook nicht gefunden.' } };
      const fullRunbook = rowToRunbook(loaded.row, loaded.accessMode);

      if (method === 'GET') {
        const grants = ctx.grants ? await ctx.grants.listForResource('plan', rbId) : [];
        return { status: 200, body: { grants } };
      }
      if (ctx.isReadOnly) return readOnlyAntwort(ctx);
      if (!isRunbookManager(fullRunbook, actor)) {
        return { status: 403, body: { fehler: 'Keine Berechtigung zum Verwalten von Freigaben.' } };
      }
      const grantee = typeof body.grantee === 'string' ? body.grantee.trim() : '';
      if (!PRINCIPAL_REGEX.test(grantee)) {
        return { status: 400, body: { fehler: 'Ungültige Principal-Referenz.' } };
      }
      if (method === 'POST' && ctx.grants) {
        const permission: GrantPermission = VALID_GRANT_PERMISSIONS.has(body.permission as GrantPermission)
          ? (body.permission as GrantPermission)
          : 'read';
        const record = await ctx.grants.grant({
          resourceType: 'plan',
          resourceId: rbId,
          grantee: grantee as PrincipalRef,
          permission,
        });
        return { status: 201, body: { grant: record } };
      }
      if (method === 'DELETE' && ctx.grants) {
        await ctx.grants.revoke({
          resourceType: 'plan',
          resourceId: rbId,
          grantee: grantee as PrincipalRef,
        });
        return { status: 200, body: { revoked: true } };
      }
    }

    // 11. Block-Baukasten (Custom Block Definitions CRUD)
    if (method === 'GET' && route === '/block-definitions') {
      const custom = await listCustomBlockDefs(ctx);
      return { status: 200, body: { blockDefinitions: custom, builtins: BUILTIN_BLOCK_DEFINITIONS } };
    }

    if (method === 'POST' && route === '/block-definitions') {
      if (ctx.isReadOnly) return readOnlyAntwort(ctx);
      if (scopeType === 'space' && ctx.effectiveRole !== 'SPACE_ADMIN' && ctx.effectiveRole !== 'STAFF') {
        return { status: 403, body: { fehler: 'Nur Staff oder Admins können neue Blocktypen anlegen.' } };
      }
      const name = sanitizeText(body.name, 80);
      if (!name) return { status: 400, body: { fehler: 'Blocktyp benötigt einen Namen.' } };
      const slug = slugifyBlockKey(typeof body.slug === 'string' && body.slug ? body.slug : name);
      const id = createId('bdef');
      const now = new Date().toISOString();
      const durationMode = sanitizeDurationMode(body.defaultDurationMode);
      const durMin =
        durationMode === 'fixed_duration' && typeof body.defaultDurationMinutes === 'number'
          ? Math.max(1, Math.min(480, Math.round(body.defaultDurationMinutes)))
          : durationMode === 'fixed_duration'
            ? 15
            : null;
      const def: BlockDefinition = {
        id,
        slug,
        name,
        description: sanitizeText(body.description, 300),
        placement: sanitizePlacement(body.placement),
        isBuiltin: false,
        scopeType,
        scopeId,
        visual: sanitizeVisualConfig(body.visual),
        fields: sanitizeFieldSpecs(body.fields),
        defaultDurationMode: durationMode,
        defaultDurationMinutes: durMin,
        defaultRules: sanitizeBlockRules(body.defaultRules),
        defaultPayload: sanitizeBlockPayload(body.defaultPayload),
        createdBy: ctx.user.uuid,
        createdAt: now,
        updatedAt: now,
      };

      await ctx.db.query(
        `INSERT INTO block_definitions (
          id, scope_type, scope_id, slug, name, description, placement,
          visual_json, fields_json, default_duration_mode, default_duration_minutes,
          default_rules_json, default_payload_json, created_by, created_at, updated_at
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)
        ON CONFLICT (scope_type, scope_id, slug) DO UPDATE SET
          name = EXCLUDED.name,
          description = EXCLUDED.description,
          placement = EXCLUDED.placement,
          visual_json = EXCLUDED.visual_json,
          fields_json = EXCLUDED.fields_json,
          default_duration_mode = EXCLUDED.default_duration_mode,
          default_duration_minutes = EXCLUDED.default_duration_minutes,
          default_rules_json = EXCLUDED.default_rules_json,
          default_payload_json = EXCLUDED.default_payload_json,
          updated_at = EXCLUDED.updated_at`,
        [
          def.id,
          def.scopeType,
          def.scopeId,
          def.slug,
          def.name,
          def.description,
          def.placement,
          JSON.stringify(def.visual),
          JSON.stringify(def.fields),
          def.defaultDurationMode,
          def.defaultDurationMinutes,
          JSON.stringify(def.defaultRules),
          JSON.stringify(def.defaultPayload),
          def.createdBy,
          def.createdAt,
          def.updatedAt,
        ]
      );
      emitMetric(ctx, 'runbook.block_definition_saved');
      return { status: 201, body: { blockDefinition: def } };
    }

    const blockDefMatch = /^\/block-definitions\/([a-zA-Z0-9._-]+)$/.exec(route);
    if (method === 'DELETE' && blockDefMatch) {
      if (ctx.isReadOnly) return readOnlyAntwort(ctx);
      if (scopeType === 'space' && ctx.effectiveRole !== 'SPACE_ADMIN' && ctx.effectiveRole !== 'STAFF') {
        return { status: 403, body: { fehler: 'Nur Staff oder Admins können Blocktypen löschen.' } };
      }
      await ctx.db.query(
        `DELETE FROM block_definitions WHERE id = $1 AND scope_type = $2 AND scope_id = $3`,
        [blockDefMatch[1], scopeType, scopeId]
      );
      return { status: 200, body: { deleted: true } };
    }

    // 12. Einheitlicher JSON-Import (.runbook.json, .runbook-block.json, .runbook-pack.json)
    if (method === 'POST' && route === '/import') {
      if (ctx.isReadOnly) return readOnlyAntwort(ctx);
      if (scopeType === 'space' && ctx.effectiveRole === 'GUEST') {
        return { status: 403, body: { fehler: 'Gäste können keine Inhalte importieren.' } };
      }
      const rawJson = typeof body.json === 'string' ? body.json : JSON.stringify(body.payload ?? {});
      const conflictMode = body.conflictMode === 'update' ? 'update' : 'create';
      let parsed;
      try {
        parsed = parseImportJson(rawJson);
      } catch (err) {
        return {
          status: 400,
          body: { fehler: err instanceof Error ? err.message : 'Ungültige Import-Datei.' },
        };
      }

      const importedBlocks: BlockDefinition[] = [];
      const importedRunbooks: RunbookRecord[] = [];
      const now = new Date().toISOString();

      const persistBlockDraft = async (
        draft: Omit<BlockDefinition, 'id' | 'scopeType' | 'scopeId' | 'createdBy' | 'createdAt' | 'updatedAt'>
      ) => {
        const slug =
          conflictMode === 'create'
            ? `${draft.slug}`
            : draft.slug;
        const id = createId('bdef');
        const def: BlockDefinition = {
          ...draft,
          id,
          slug,
          scopeType,
          scopeId,
          createdBy: ctx.user.uuid,
          createdAt: now,
          updatedAt: now,
        };
        await ctx.db.query(
          `INSERT INTO block_definitions (
            id, scope_type, scope_id, slug, name, description, placement,
            visual_json, fields_json, default_duration_mode, default_duration_minutes,
            default_rules_json, default_payload_json, created_by, created_at, updated_at
          ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)
          ON CONFLICT (scope_type, scope_id, slug) DO UPDATE SET
            name = EXCLUDED.name,
            description = EXCLUDED.description,
            placement = EXCLUDED.placement,
            visual_json = EXCLUDED.visual_json,
            fields_json = EXCLUDED.fields_json,
            default_duration_mode = EXCLUDED.default_duration_mode,
            default_duration_minutes = EXCLUDED.default_duration_minutes,
            default_rules_json = EXCLUDED.default_rules_json,
            default_payload_json = EXCLUDED.default_payload_json,
            updated_at = EXCLUDED.updated_at`,
          [
            def.id,
            def.scopeType,
            def.scopeId,
            def.slug,
            def.name,
            def.description,
            def.placement,
            JSON.stringify(def.visual),
            JSON.stringify(def.fields),
            def.defaultDurationMode,
            def.defaultDurationMinutes,
            JSON.stringify(def.defaultRules),
            JSON.stringify(def.defaultPayload),
            def.createdBy,
            def.createdAt,
            def.updatedAt,
          ]
        );
        importedBlocks.push(def);
      };

      const persistRunbookDraft = async (
        draft: Omit<RunbookRecord, 'id' | 'uri' | 'scopeType' | 'scopeId' | 'createdBy' | 'createdAt' | 'updatedAt'>
      ) => {
        const newId = `rb_${globalThis.crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
        const remapped = remapStructureIds(
          newId,
          draft.metaBlocks,
          draft.sections,
          draft.slots,
          draft.couplings
        );
        const rec: RunbookRecord = {
          ...draft,
          ...remapped,
          id: newId,
          uri: buildRunbookUri(newId),
          scopeType,
          scopeId,
          createdBy: ctx.user.uuid,
          createdAt: now,
          updatedAt: now,
          accessMode: 'owner',
        };
        await insertRunbook(ctx, rec);
        importedRunbooks.push(rec);
      };

      if (parsed.kind === 'block') {
        await persistBlockDraft(parsed.data.blockDefinition);
      } else if (parsed.kind === 'runbook') {
        for (const bd of parsed.data.blockDefinitions) await persistBlockDraft(bd);
        await persistRunbookDraft(parsed.data.runbook);
      } else if (parsed.kind === 'pack') {
        for (const bd of parsed.data.blockDefinitions) await persistBlockDraft(bd);
        for (const rb of parsed.data.runbooks) await persistRunbookDraft(rb);
      }

      emitMetric(ctx, 'runbook.imported');
      return {
        status: 201,
        body: {
          kind: parsed.kind,
          importedBlocks,
          importedRunbooks,
        },
      };
    }

    // 13. Dauerhafte unabhängige Kopie zwischen privatem Bereich und Space (`POST /transfer`)
    if (method === 'POST' && route === '/transfer') {
      const itemType: TransferItemType | null =
        body.itemType === 'runbook' || body.itemType === 'block_definition'
          ? body.itemType
          : null;
      const sourceId = sanitizeText(body.sourceId, 96);
      const targetScopeType =
        body.targetScopeType === 'user' || body.targetScopeType === 'space'
          ? body.targetScopeType
          : null;

      if (!itemType || !sourceId || !targetScopeType) {
        return {
          status: 400,
          body: { fehler: 'Ungültige Übertragungsanfrage (itemType, sourceId und targetScopeType erforderlich).' },
        };
      }

      let targetScopeId: string;
      if (targetScopeType === 'user') {
        // Immer streng in den eigenen privaten Bereich des aktuellen Nutzers
        targetScopeId = ctx.user.uuid;
      } else {
        const requestedSpaceId = sanitizeText(body.targetScopeId, 128) || (ctx.space?.id ?? '');
        if (!requestedSpaceId) {
          return { status: 400, body: { fehler: 'Ziel-Space fehlt.' } };
        }
        const accessCheck = findTargetSpaceAccess(ctx, requestedSpaceId);
        if (!accessCheck.allowed) return accessCheck.response;
        targetScopeId = requestedSpaceId;
      }

      const now = new Date().toISOString();

      if (itemType === 'runbook') {
        const res = await ctx.db.query<RunbookDbRow>(
          `SELECT * FROM runbooks WHERE id = $1`,
          [sourceId]
        );
        const row = res.rows[0];
        if (!row) {
          return { status: 404, body: { fehler: 'Quell-Eintrag nicht gefunden.' } };
        }

        let sourceRecord: RunbookRecord;
        if (row.scope_type === 'user') {
          if (row.scope_id !== ctx.user.uuid) {
            return { status: 404, body: { fehler: 'Quell-Eintrag nicht gefunden.' } };
          }
          sourceRecord = rowToRunbook(row, 'owner');
        } else {
          const sourceActor = findSourceSpaceActor(ctx, row.scope_id);
          if (!sourceActor) {
            return { status: 404, body: { fehler: 'Quell-Eintrag nicht gefunden.' } };
          }
          // Beim Kopieren aus einem Space strikt auf sichtbare Blöcke des Nutzers filtern (Zero-Leak)
          sourceRecord = filterRunbookForActor(rowToRunbook(row, 'owner'), sourceActor);
        }

        if (sourceRecord.scopeType === targetScopeType && sourceRecord.scopeId === targetScopeId) {
          return {
            status: 400,
            body: { fehler: 'Eintrag liegt bereits in diesem Zielbereich.' },
          };
        }

        if (sourceRecord.kind !== 'template' && !(sourceRecord.kind === 'draft' && !sourceRecord.eventUri)) {
          return {
            status: 400,
            body: { fehler: 'Nur Vorlagen und unverknüpfte Entwürfe können zwischen Bereichen kopiert werden.' },
          };
        }

        const idPrefix = sourceRecord.kind === 'template' ? 'tpl' : 'rb';
        const newId = `${idPrefix}_${globalThis.crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
        const remapped = remapStructureIds(
          newId,
          sourceRecord.metaBlocks,
          sourceRecord.sections,
          sourceRecord.slots,
          sourceRecord.couplings
        );
        const copiedBlocks = await ensureReferencedBlockDefsInScope(
          ctx,
          sourceRecord.scopeType,
          sourceRecord.scopeId,
          targetScopeType,
          targetScopeId,
          sourceRecord
        );

        const copied: RunbookRecord = {
          ...sourceRecord,
          ...remapped,
          id: newId,
          uri: buildRunbookUri(newId),
          scopeType: targetScopeType,
          scopeId: targetScopeId,
          kind: sourceRecord.kind,
          status: sourceRecord.kind === 'template' ? 'published' : 'draft',
          eventUri: null,
          eventSnapshot: null,
          createdBy: ctx.user.uuid,
          createdAt: now,
          updatedAt: now,
          accessMode: 'owner',
        };
        await insertRunbook(ctx, copied);
        emitMetric(ctx, 'runbook.transferred');
        return {
          status: 201,
          body: {
            itemType: 'runbook',
            runbook: copied,
            copiedBlockDefinitions: copiedBlocks,
          },
        };
      }

      // itemType === 'block_definition'
      const bdRes = await ctx.db.query<BlockDefDbRow>(
        `SELECT * FROM block_definitions WHERE id = $1`,
        [sourceId]
      );
      const bdRow = bdRes.rows[0];
      if (!bdRow) {
        return { status: 404, body: { fehler: 'Baustein nicht gefunden.' } };
      }

      if (bdRow.scope_type === 'user') {
        if (bdRow.scope_id !== ctx.user.uuid) {
          return { status: 404, body: { fehler: 'Baustein nicht gefunden.' } };
        }
      } else if (!findSourceSpaceActor(ctx, bdRow.scope_id)) {
        return { status: 404, body: { fehler: 'Baustein nicht gefunden.' } };
      }

      if (bdRow.scope_type === targetScopeType && bdRow.scope_id === targetScopeId) {
        return {
          status: 400,
          body: { fehler: 'Baustein liegt bereits in diesem Zielbereich.' },
        };
      }

      const srcDef = rowToBlockDef(bdRow);
      const copiedDef: BlockDefinition = {
        ...srcDef,
        id: createId('bdef'),
        scopeType: targetScopeType,
        scopeId: targetScopeId,
        defaultPayload: clonePayloadWithFreshIds(srcDef.defaultPayload),
        createdBy: ctx.user.uuid,
        createdAt: now,
        updatedAt: now,
      };
      await upsertBlockDefRow(ctx, copiedDef);
      emitMetric(ctx, 'runbook.block_transferred');
      return {
        status: 201,
        body: {
          itemType: 'block_definition',
          blockDefinition: copiedDef,
        },
      };
    }

    // 14. pdfme-Export Metrik-Meldung
    if (method === 'POST' && route === '/metrics/pdfme-export') {
      emitMetric(ctx, 'runbook.pdfme_exported');
      return { status: 200, body: { ok: true } };
    }

    return { status: 404, body: { fehler: `Route nicht gefunden: ${method} ${route}` } };
  },

  /** Globale Core-Suche (⌘K, max. 10 Treffer, 800 ms Budget) */
  async searchEntities(query, ctx): Promise<PluginSearchResultItem[]> {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    const scopeIds = [
      ctx.user.uuid,
      ...(ctx.memberSpaces?.map((s) => s.spaceId) ?? []),
      ...(ctx.space?.id ? [ctx.space.id] : []),
    ];
    const uniqueScopeIds = Array.from(new Set(scopeIds));
    const res = await ctx.db.query<RunbookDbRow>(
      `SELECT * FROM runbooks WHERE scope_id = ANY($1::text[]) ORDER BY updated_at DESC`,
      [uniqueScopeIds]
    );
    const hits: PluginSearchResultItem[] = [];
    for (const row of res.rows) {
      if (hits.length >= 10) break;
      const hay = `${row.title} ${row.subtitle} ${row.template_category}`.toLowerCase();
      if (!hay.includes(q)) continue;
      hits.push({
        id: row.id,
        entityType: 'plan',
        title: row.title,
        subtitle: `${row.template_category} · Start ${row.start_time}`,
        uri: buildRunbookUri(row.id),
        spaceId: row.scope_type === 'space' ? row.scope_id : null,
        badge: row.kind === 'template' ? 'Vorlage' : row.kind === 'event' ? 'Termin-Runbook' : 'Entwurf',
      });
    }
    return hits;
  },

  /** Core-Entity-Picker (`GET /api/v3/entities/pick`) */
  async listPickableEntities(params, ctx: EntityHookKontext): Promise<PickableEntityItem[]> {
    const items: PickableEntityItem[] = [];
    const q = (params.query ?? '').trim().toLowerCase();
    const limit = Math.min(50, Math.max(1, params.limit ?? 20));

    if (!params.entityType || params.entityType === 'preset' || params.entityType === 'next-runbook') {
      items.push({
        uri: 'sideline://runbook/preset/next-runbook',
        kind: 'preset',
        pluginId: 'runbook',
        entityType: 'preset',
        id: 'next-runbook',
        title: 'Nächstes Event-Runbook',
        subtitle: 'Automatische Vorschau des nächsten anstehenden Ablaufplans',
        badge: 'Preset',
        icon: 'clipboard-check',
      });
    }

    if (!params.entityType || params.entityType === 'plan') {
      const { scopeType, scopeId } = getScope(ctx);
      const res = await ctx.db.query<RunbookDbRow>(
        `SELECT * FROM runbooks WHERE scope_type = $1 AND scope_id = $2 ORDER BY updated_at DESC`,
        [scopeType, scopeId]
      );
      for (const row of res.rows) {
        if (items.length >= limit) break;
        if (q && !row.title.toLowerCase().includes(q) && !row.template_category.toLowerCase().includes(q)) {
          continue;
        }
        items.push({
          uri: buildRunbookUri(row.id),
          kind: 'item',
          pluginId: 'runbook',
          entityType: 'plan',
          id: row.id,
          title: row.title,
          subtitle: `${row.template_category} · ${row.start_time}`,
          badge: row.kind === 'template' ? 'Vorlage' : row.kind === 'event' ? 'Termin' : 'Entwurf',
          icon: 'clipboard-check',
          updatedAt: row.updated_at,
          spaceId: row.scope_type === 'space' ? row.scope_id : null,
        });
      }
    }

    return items.slice(0, limit);
  },

  /** Batch-Auflösung für Entity-Embeds & Home-Pins (strikter Zero-Leak bei FORBIDDEN) */
  async resolveEntities(
    params: { requests: readonly ResolveEntityRequestItem[] },
    ctx: EntityHookKontext
  ): Promise<ResolvedEntitySummary[]> {
    const actor = buildActor(ctx);
    const results: ResolvedEntitySummary[] = [];

    for (const reqItem of params.requests.slice(0, 50)) {
      if (reqItem.uri === 'sideline://runbook/preset/next-runbook') {
        const { scopeType, scopeId } = getScope(ctx);
        const res = await ctx.db.query<RunbookDbRow>(
          `SELECT * FROM runbooks WHERE scope_type = $1 AND scope_id = $2 AND kind IN ('event', 'draft') ORDER BY updated_at DESC`,
          [scopeType, scopeId]
        );
        const row = res.rows[0];
        if (!row) {
          results.push({
            uri: reqItem.uri,
            kind: 'preset',
            pluginId: 'runbook',
            entityType: 'preset',
            id: 'next-runbook',
            accessible: true,
            title: 'Nächstes Event-Runbook',
            subtitle: 'Noch kein aktives Runbook im Bereich angelegt.',
            summaryFields: [{ label: 'Status', value: 'Kein Ablaufplan' }],
          });
          continue;
        }
        const rb = filterRunbookForActor(rowToRunbook(row, 'owner'), actor);
        const sched = computeRunbookSchedule(rb);
        const checks = computeChecklistCounts(rb);
        results.push({
          uri: reqItem.uri,
          kind: 'preset',
          pluginId: 'runbook',
          entityType: 'preset',
          id: 'next-runbook',
          accessible: true,
          title: rb.title,
          subtitle: `${rb.startTime} · ${sched.totalDurationMinutes} Min · ${rb.slots.length} Slots`,
          routeSegment: `plan/${rb.id}`,
          supportedModes: ['card', 'embed'],
          summaryFields: [
            { label: 'Start', value: rb.startTime },
            { label: 'Dauer', value: `${sched.totalDurationMinutes} Min` },
            { label: 'Slots', value: String(rb.slots.length) },
            { label: 'Checkliste', value: `${checks.done}/${checks.total}` },
          ],
          updatedAt: rb.updatedAt,
        });
        continue;
      }

      const match = /^sideline:\/\/runbook\/plan\/([a-zA-Z0-9._-]+)$/.exec(reqItem.uri);
      if (!match) {
        results.push({
          uri: reqItem.uri,
          kind: 'item',
          pluginId: 'runbook',
          entityType: 'plan',
          id: reqItem.id || reqItem.uri,
          accessible: false,
          title: 'Nicht gefunden',
          unavailableReason: 'NOT_FOUND',
        });
        continue;
      }

      let loaded = await loadRunbookRow(ctx, match[1]);
      if (!loaded) {
        const personal = await loadPersonalRunbookRow(ctx, match[1]);
        if (personal) loaded = { row: personal, accessMode: 'owner' };
      }
      if (!loaded) {
        results.push({
          uri: reqItem.uri,
          kind: 'item',
          pluginId: 'runbook',
          entityType: 'plan',
          id: match[1],
          accessible: false,
          title: 'Geschützter Inhalt',
          unavailableReason: 'FORBIDDEN',
        });
        continue;
      }

      const rb = filterRunbookForActor(rowToRunbook(loaded.row, loaded.accessMode), actor);
      const sched = computeRunbookSchedule(rb);
      const checks = computeChecklistCounts(rb);
      results.push({
        uri: reqItem.uri,
        kind: 'item',
        pluginId: 'runbook',
        entityType: 'plan',
        id: rb.id,
        accessible: true,
        title: rb.title,
        subtitle: `${rb.templateCategory} · Start ${rb.startTime} (${sched.totalDurationMinutes} Min)`,
        routeSegment: `plan/${rb.id}`,
        supportedModes: ['chip', 'card', 'embed'],
        summaryFields: [
          { label: 'Kategorie', value: rb.templateCategory },
          { label: 'Start', value: rb.startTime },
          { label: 'Dauer', value: `${sched.totalDurationMinutes} Min` },
          ...(checks.total > 0
            ? [{ label: 'Checkliste', value: `${checks.done}/${checks.total}` }]
            : [{ label: 'Slots', value: String(rb.slots.length) }]),
        ],
        updatedAt: rb.updatedAt,
      });
    }

    return results;
  },
};

export default backendPlugin;

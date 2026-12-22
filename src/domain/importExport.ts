import {
  BUILTIN_BLOCK_DEFINITIONS,
  createId,
  formatPayloadPlainText,
  sanitizeBlockPayload,
  sanitizeBlockRules,
  sanitizeDurationMode,
  sanitizeFieldSpecs,
  sanitizePlacement,
  sanitizeText,
  sanitizeVisualConfig,
  slugifyBlockKey,
} from './blocks';
import { formatRuleTargetSummary } from './rules';
import { computeRunbookSchedule, parseTimeToMinutes } from './timing';
import type {
  BlockDefinition,
  ExportLevelSelection,
  RunbookHierarchyNode,
  RunbookPdfmeProfile,
  RunbookRecord,
  SubRunbookLinkMode,
  TimelineSection,
  TimelineSlot,
} from './types';

export const RUNBOOK_EXPORT_SCHEMA = 'sidelineos-runbook/v1';
export const BLOCK_EXPORT_SCHEMA = 'sidelineos-runbook-block/v1';
export const PACK_EXPORT_SCHEMA = 'sidelineos-runbook-pack/v1';

export type RunbookExportScopeMode = 'runbook' | 'block' | 'pack';

export interface RunbookExportEnvelope {
  schema: typeof RUNBOOK_EXPORT_SCHEMA;
  exportedAt: string;
  runbook: Omit<RunbookRecord, 'id' | 'uri' | 'scopeType' | 'scopeId' | 'createdBy' | 'createdAt' | 'updatedAt'>;
  /** Eingebettete Custom-Block-Definitionen für verlustfreien Import in andere Spaces */
  blockDefinitions: Array<Omit<BlockDefinition, 'id' | 'scopeType' | 'scopeId' | 'createdBy' | 'createdAt' | 'updatedAt'>>;
  /** Optionale ausgewählte Unter-Runbooks bei mehrstufigem Ebenen-Export */
  subRunbooks?: Array<{
    parentSlotId: string | null;
    parentSlotTitle: string | null;
    depth: number;
    linkMode: SubRunbookLinkMode | null;
    runbook: Omit<
      RunbookRecord,
      'id' | 'uri' | 'scopeType' | 'scopeId' | 'createdBy' | 'createdAt' | 'updatedAt'
    >;
  }>;
}

export interface BlockExportEnvelope {
  schema: typeof BLOCK_EXPORT_SCHEMA;
  exportedAt: string;
  blockDefinition: Omit<BlockDefinition, 'id' | 'scopeType' | 'scopeId' | 'createdBy' | 'createdAt' | 'updatedAt'>;
}

export interface PackExportEnvelope {
  schema: typeof PACK_EXPORT_SCHEMA;
  exportedAt: string;
  packName: string;
  description?: string;
  blockDefinitions: Array<Omit<BlockDefinition, 'id' | 'scopeType' | 'scopeId' | 'createdBy' | 'createdAt' | 'updatedAt'>>;
  runbooks: Array<Omit<RunbookRecord, 'id' | 'uri' | 'scopeType' | 'scopeId' | 'createdBy' | 'createdAt' | 'updatedAt'>>;
}

export type ParsedImportPayload =
  | { kind: 'runbook'; data: RunbookExportEnvelope }
  | { kind: 'block'; data: BlockExportEnvelope }
  | { kind: 'pack'; data: PackExportEnvelope };

export interface RunbookExportRuntimeInfo {
  scopeType: 'user' | 'space';
  scopeId: string;
  spaceId?: string | null;
  isArchived?: boolean;
  isLocked?: boolean;
}

export interface RunbookExportContext {
  mode: RunbookExportScopeMode;
  runbook: RunbookRecord | null;
  blockDefinitions: BlockDefinition[];
  spaceName: string;
  runtime: RunbookExportRuntimeInfo;
}

/**
 * Offenes Export-Provider-Interface (exakt analog zu SidelineOS-playbook):
 * Ermöglicht externen SidelineOS-Plugins die Registrierung weiterer Export-Ziele.
 */
export interface RunbookExportProvider {
  id: string;
  label: string;
  description?: string;
  scopes: RunbookExportScopeMode[];
  category?: 'builtin' | 'plugin';
  isAvailable?: (runtime: RunbookExportRuntimeInfo) => Promise<boolean> | boolean;
  execute: (ctx: RunbookExportContext) => Promise<void | { message?: string }>;
}

const GLOBAL_EXPORTER_KEY = '__SIDELINEOS_RUNBOOK_EXPORTERS__';
const localProviders = new Map<string, RunbookExportProvider>();

function readGlobalExporters(): RunbookExportProvider[] {
  const host = globalThis as Record<string, unknown>;
  const raw = host[GLOBAL_EXPORTER_KEY];
  if (!Array.isArray(raw)) return [];
  return raw.filter(
    (item): item is RunbookExportProvider =>
      Boolean(item) &&
      typeof item === 'object' &&
      typeof (item as RunbookExportProvider).id === 'string' &&
      typeof (item as RunbookExportProvider).label === 'string' &&
      Array.isArray((item as RunbookExportProvider).scopes) &&
      typeof (item as RunbookExportProvider).execute === 'function'
  );
}

export function registerRunbookExportProvider(provider: RunbookExportProvider): () => void {
  localProviders.set(provider.id, provider);
  return () => {
    if (localProviders.get(provider.id) === provider) {
      localProviders.delete(provider.id);
    }
  };
}

export function listRegisteredRunbookExportProviders(
  mode?: RunbookExportScopeMode
): RunbookExportProvider[] {
  const merged = new Map<string, RunbookExportProvider>();
  for (const p of readGlobalExporters()) merged.set(p.id, p);
  for (const [id, p] of localProviders.entries()) merged.set(id, p);
  const all = Array.from(merged.values());
  return mode ? all.filter((p) => p.scopes.includes(mode)) : all;
}

export function slugifyFilename(input: string, fallback = 'runbook'): string {
  const cleaned = input
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  return cleaned || fallback;
}

function stripBlockDefMetadata(
  def: BlockDefinition
): Omit<BlockDefinition, 'id' | 'scopeType' | 'scopeId' | 'createdBy' | 'createdAt' | 'updatedAt'> {
  return {
    slug: def.slug,
    name: def.name,
    description: def.description,
    placement: def.placement,
    isBuiltin: false,
    visual: def.visual,
    fields: def.fields,
    defaultDurationMode: def.defaultDurationMode,
    defaultDurationMinutes: def.defaultDurationMinutes,
    defaultRules: def.defaultRules,
    defaultPayload: def.defaultPayload,
  };
}

function stripRunbookMetadata(
  rb: RunbookRecord
): Omit<RunbookRecord, 'id' | 'uri' | 'scopeType' | 'scopeId' | 'createdBy' | 'createdAt' | 'updatedAt'> {
  return {
    kind: rb.kind,
    status: rb.status,
    title: rb.title,
    subtitle: rb.subtitle,
    templateCategory: rb.templateCategory,
    eventUri: rb.eventUri,
    eventSnapshot: rb.eventSnapshot,
    startTime: rb.startTime,
    endTime: rb.endTime,
    metaBlocks: rb.metaBlocks,
    sections: rb.sections,
    slots: rb.slots,
    couplings: rb.couplings,
  };
}

/** Exportiert ein Runbook self-contained inkl. aller verwendeten benutzerdefinierten Blocktypen. */
export function buildRunbookExportEnvelope(
  runbook: RunbookRecord,
  customDefs: readonly BlockDefinition[]
): RunbookExportEnvelope {
  const usedSlugs = new Set<string>();
  for (const m of runbook.metaBlocks) usedSlugs.add(m.blockTypeSlug);
  for (const s of runbook.slots) usedSlugs.add(s.blockTypeSlug);

  const builtinSlugs = new Set(BUILTIN_BLOCK_DEFINITIONS.map((b) => b.slug));
  const embeddedDefs = customDefs
    .filter((d) => usedSlugs.has(d.slug) && !builtinSlugs.has(d.slug))
    .map(stripBlockDefMetadata);

  return {
    schema: RUNBOOK_EXPORT_SCHEMA,
    exportedAt: new Date().toISOString(),
    runbook: stripRunbookMetadata(runbook),
    blockDefinitions: embeddedDefs,
  };
}

/** Exportiert eine einzelne gestaltete Block-Definition als `.runbook-block.json`. */
export function buildBlockExportEnvelope(def: BlockDefinition): BlockExportEnvelope {
  return {
    schema: BLOCK_EXPORT_SCHEMA,
    exportedAt: new Date().toISOString(),
    blockDefinition: stripBlockDefMetadata(def),
  };
}

/** Exportiert ein Paket aus Blocktypen und optionalen Vorlagen als `.runbook-pack.json`. */
export function buildPackExportEnvelope(
  packName: string,
  description: string,
  defs: readonly BlockDefinition[],
  runbooks: readonly RunbookRecord[] = []
): PackExportEnvelope {
  return {
    schema: PACK_EXPORT_SCHEMA,
    exportedAt: new Date().toISOString(),
    packName: sanitizeText(packName, 120) || 'Runbook-Paket',
    description: sanitizeText(description, 300),
    blockDefinitions: defs.map(stripBlockDefMetadata),
    runbooks: runbooks.map(stripRunbookMetadata),
  };
}

function validateBlockDefDraft(
  raw: unknown
): Omit<BlockDefinition, 'id' | 'scopeType' | 'scopeId' | 'createdBy' | 'createdAt' | 'updatedAt'> {
  if (!raw || typeof raw !== 'object') {
    throw new Error('Ungültige Block-Definition im Import.');
  }
  const obj = raw as Record<string, unknown>;
  const name = sanitizeText(obj.name, 80);
  if (!name) throw new Error('Block-Definition benötigt einen Namen.');
  const slug = slugifyBlockKey(typeof obj.slug === 'string' && obj.slug ? obj.slug : name);
  const durationMode = sanitizeDurationMode(obj.defaultDurationMode);
  const durRaw = typeof obj.defaultDurationMinutes === 'number' ? Math.round(obj.defaultDurationMinutes) : null;
  return {
    slug,
    name,
    description: sanitizeText(obj.description, 300),
    placement: sanitizePlacement(obj.placement),
    isBuiltin: false,
    visual: sanitizeVisualConfig(obj.visual),
    fields: sanitizeFieldSpecs(obj.fields),
    defaultDurationMode: durationMode,
    defaultDurationMinutes:
      durationMode === 'fixed_duration' && durRaw !== null ? Math.max(1, Math.min(480, durRaw)) : null,
    defaultRules: sanitizeBlockRules(obj.defaultRules),
    defaultPayload: sanitizeBlockPayload(obj.defaultPayload),
  };
}

function sanitizeSidelineUri(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!/^sideline:\/\/[a-z0-9-]+\/[a-z0-9-]+\/[a-zA-Z0-9._-]+$/.test(trimmed)) return null;
  return trimmed;
}

function validateRunbookDraft(
  raw: unknown
): Omit<RunbookRecord, 'id' | 'uri' | 'scopeType' | 'scopeId' | 'createdBy' | 'createdAt' | 'updatedAt'> {
  if (!raw || typeof raw !== 'object') {
    throw new Error('Ungültige Runbook-Struktur im Import.');
  }
  const obj = raw as Record<string, unknown>;
  const title = sanitizeText(obj.title, 120);
  if (!title) throw new Error('Runbook benötigt einen Titel.');

  const startTime = parseTimeToMinutes(obj.startTime as string) !== null ? String(obj.startTime) : '18:30';
  const endTime = parseTimeToMinutes(obj.endTime as string) !== null ? String(obj.endTime) : null;

  const metaBlocks = Array.isArray(obj.metaBlocks)
    ? obj.metaBlocks.slice(0, 30).map((m, idx) => {
        const mb = (m && typeof m === 'object' ? m : {}) as Record<string, unknown>;
        return {
          id: sanitizeText(mb.id, 64) || createId('meta'),
          runbookId: '',
          blockTypeSlug: slugifyBlockKey(String(mb.blockTypeSlug ?? 'focus_scouting')),
          title: sanitizeText(mb.title, 120) || 'Info-Block',
          sortOrder: typeof mb.sortOrder === 'number' ? mb.sortOrder : idx,
          payload: sanitizeBlockPayload(mb.payload),
          rules: sanitizeBlockRules(mb.rules),
          attachments: Array.isArray(mb.attachments)
            ? mb.attachments
                .map((a) => {
                  const att = (a && typeof a === 'object' ? a : {}) as Record<string, unknown>;
                  const uri = sanitizeSidelineUri(att.uri);
                  if (!uri) return null;
                  return {
                    id: sanitizeText(att.id, 64) || createId('att'),
                    uri,
                    entityType: sanitizeText(att.entityType, 40) || 'item',
                    pluginId: sanitizeText(att.pluginId, 40) || 'core',
                    titleSnapshot: sanitizeText(att.titleSnapshot, 120) || uri,
                    displayMode: att.displayMode === 'card' ? ('card' as const) : ('chip' as const),
                  };
                })
                .filter((x): x is NonNullable<typeof x> => x !== null)
            : [],
        };
      })
    : [];

  const sections: TimelineSection[] = Array.isArray(obj.sections)
    ? obj.sections.slice(0, 40).map((s, idx) => {
        const sec = (s && typeof s === 'object' ? s : {}) as Record<string, unknown>;
        const layout = sec.layout === 'parallel' ? 'parallel' : 'full';
        const tracks = Array.isArray(sec.tracks)
          ? sec.tracks.slice(0, 6).map((t, tidx) => {
              const tr = (t && typeof t === 'object' ? t : {}) as Record<string, unknown>;
              return {
                id: sanitizeText(tr.id, 48) || `track_${tidx + 1}`,
                label: sanitizeText(tr.label, 48) || `Gruppe ${tidx + 1}`,
                tag: typeof tr.tag === 'string' ? sanitizeText(tr.tag, 48) : null,
              };
            })
          : [];
        return {
          id: sanitizeText(sec.id, 64) || createId('sec'),
          runbookId: '',
          title: sanitizeText(sec.title, 100) || (layout === 'parallel' ? 'Parallele Tracks' : 'Gemeinsame Phase'),
          layout,
          sortOrder: typeof sec.sortOrder === 'number' ? sec.sortOrder : idx,
          tracks,
        };
      })
    : [];

  const sectionIds = new Set(sections.map((s) => s.id));

  const slots: TimelineSlot[] = Array.isArray(obj.slots)
    ? obj.slots
        .slice(0, 120)
        .map((s, idx) => {
          const sl = (s && typeof s === 'object' ? s : {}) as Record<string, unknown>;
          const secId = sanitizeText(sl.sectionId, 64);
          if (!sectionIds.has(secId)) return null;
          const durationMode = sanitizeDurationMode(sl.durationMode);
          const durRaw = typeof sl.durationMinutes === 'number' ? Math.round(sl.durationMinutes) : 15;
          const fixedStart =
            parseTimeToMinutes(sl.fixedStartTime as string) !== null ? String(sl.fixedStartTime) : null;
          return {
            id: sanitizeText(sl.id, 64) || createId('slot'),
            runbookId: '',
            sectionId: secId,
            trackId: sanitizeText(sl.trackId, 48) || 'shared',
            mergeTrackIds: Array.isArray(sl.mergeTrackIds)
              ? sl.mergeTrackIds.map((m) => sanitizeText(m, 48)).filter(Boolean).slice(0, 6)
              : [],
            blockTypeSlug: slugifyBlockKey(String(sl.blockTypeSlug ?? 'standard_slot')),
            title: sanitizeText(sl.title, 120) || 'Zeit-Slot',
            sortOrder: typeof sl.sortOrder === 'number' ? sl.sortOrder : idx,
            durationMode,
            durationMinutes: durationMode === 'fixed_duration' ? Math.max(1, Math.min(480, durRaw)) : null,
            fixedStartTime: fixedStart,
            payload: sanitizeBlockPayload(sl.payload),
            rules: sanitizeBlockRules(sl.rules),
            attachments: Array.isArray(sl.attachments)
              ? sl.attachments
                  .map((a) => {
                    const att = (a && typeof a === 'object' ? a : {}) as Record<string, unknown>;
                    const uri = sanitizeSidelineUri(att.uri);
                    if (!uri) return null;
                    return {
                      id: sanitizeText(att.id, 64) || createId('att'),
                      uri,
                      entityType: sanitizeText(att.entityType, 40) || 'item',
                      pluginId: sanitizeText(att.pluginId, 40) || 'core',
                      titleSnapshot: sanitizeText(att.titleSnapshot, 120) || uri,
                      displayMode: att.displayMode === 'card' ? ('card' as const) : ('chip' as const),
                    };
                  })
                  .filter((x): x is NonNullable<typeof x> => x !== null)
              : [],
          };
        })
        .filter((x): x is TimelineSlot => x !== null)
    : [];

  const slotIds = new Set(slots.map((s) => s.id));
  const couplings = Array.isArray(obj.couplings)
    ? obj.couplings
        .slice(0, 120)
        .map((c) => {
          const cp = (c && typeof c === 'object' ? c : {}) as Record<string, unknown>;
          const targetSlotId = sanitizeText(cp.targetSlotId, 64);
          const dependsOnSlotId = sanitizeText(cp.dependsOnSlotId, 64);
          if (!slotIds.has(targetSlotId) || !slotIds.has(dependsOnSlotId) || targetSlotId === dependsOnSlotId) {
            return null;
          }
          return {
            id: sanitizeText(cp.id, 64) || createId('cpl'),
            runbookId: '',
            targetSlotId,
            dependsOnSlotId,
            mode: cp.mode === 'sync_start' ? ('sync_start' as const) : ('after_end' as const),
            label: typeof cp.label === 'string' ? sanitizeText(cp.label, 80) : undefined,
            createdBy: sanitizeText(cp.createdBy, 80) || 'import',
          };
        })
        .filter((x): x is NonNullable<typeof x> => x !== null)
    : [];

  const kind = obj.kind === 'template' ? 'template' : 'draft';

  return {
    kind,
    status: 'draft',
    title,
    subtitle: sanitizeText(obj.subtitle, 200),
    templateCategory: sanitizeText(obj.templateCategory, 60) || 'Training',
    eventUri: null,
    eventSnapshot: null,
    startTime,
    endTime,
    metaBlocks,
    sections,
    slots,
    couplings,
  };
}

/** Validiert und parst `.runbook.json`, `.runbook-block.json` oder `.runbook-pack.json`. */
export function parseImportJson(rawJson: string): ParsedImportPayload {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    throw new Error('Datei enthält kein gültiges JSON.');
  }
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Import-Payload muss ein JSON-Objekt sein.');
  }
  const obj = parsed as Record<string, unknown>;

  if (obj.schema === RUNBOOK_EXPORT_SCHEMA) {
    const blockDefinitions = Array.isArray(obj.blockDefinitions)
      ? obj.blockDefinitions.slice(0, 30).map(validateBlockDefDraft)
      : [];
    return {
      kind: 'runbook',
      data: {
        schema: RUNBOOK_EXPORT_SCHEMA,
        exportedAt: typeof obj.exportedAt === 'string' ? obj.exportedAt : new Date().toISOString(),
        runbook: validateRunbookDraft(obj.runbook),
        blockDefinitions,
      },
    };
  }

  if (obj.schema === BLOCK_EXPORT_SCHEMA) {
    return {
      kind: 'block',
      data: {
        schema: BLOCK_EXPORT_SCHEMA,
        exportedAt: typeof obj.exportedAt === 'string' ? obj.exportedAt : new Date().toISOString(),
        blockDefinition: validateBlockDefDraft(obj.blockDefinition),
      },
    };
  }

  if (obj.schema === PACK_EXPORT_SCHEMA) {
    const blockDefinitions = Array.isArray(obj.blockDefinitions)
      ? obj.blockDefinitions.slice(0, 50).map(validateBlockDefDraft)
      : [];
    const runbooks = Array.isArray(obj.runbooks)
      ? obj.runbooks.slice(0, 20).map(validateRunbookDraft)
      : [];
    if (blockDefinitions.length === 0 && runbooks.length === 0) {
      throw new Error('Das Paket enthält weder Blocktypen noch Runbooks.');
    }
    return {
      kind: 'pack',
      data: {
        schema: PACK_EXPORT_SCHEMA,
        exportedAt: typeof obj.exportedAt === 'string' ? obj.exportedAt : new Date().toISOString(),
        packName: sanitizeText(obj.packName, 120) || 'Importiertes Paket',
        description: sanitizeText(obj.description, 300),
        blockDefinitions,
        runbooks,
      },
    };
  }

  throw new Error(
    `Unbekanntes Schema "${String(obj.schema ?? 'fehlt')}". Erwartet: ${RUNBOOK_EXPORT_SCHEMA}, ${BLOCK_EXPORT_SCHEMA} oder ${PACK_EXPORT_SCHEMA}.`
  );
}

/** Erzeugt einen sauberen Markdown-Ablaufplan (`.runbook.md`). */
export function exportRunbookToMarkdown(runbook: RunbookRecord): string {
  const schedule = computeRunbookSchedule(runbook);
  const lines: string[] = [
    `# ${runbook.title}`,
    runbook.subtitle ? `> ${runbook.subtitle}` : '',
    '',
    `- **Startzeit:** ${runbook.startTime}${runbook.endTime ? ` – ${runbook.endTime}` : ''}`,
    `- **Kategorie:** ${runbook.templateCategory}`,
    runbook.eventSnapshot?.location ? `- **Ort:** ${runbook.eventSnapshot.location}` : '',
    '',
  ].filter((l) => l !== '');

  if (runbook.metaBlocks.length > 0) {
    lines.push('## Kontext & Meta-Blöcke', '');
    for (const block of [...runbook.metaBlocks].sort((a, b) => a.sortOrder - b.sortOrder)) {
      lines.push(`### ${block.title}`);
      const txt = formatPayloadPlainText(block.payload);
      if (txt) lines.push(txt);
      lines.push(
        `*Sichtbar: ${formatRuleTargetSummary(block.rules.visibleFor)} · Leitung: ${formatRuleTargetSummary(block.rules.responsibleFor)}*`,
        ''
      );
    }
  }

  lines.push('## Ablaufplan (Timeline)', '');
  const orderedSections = [...runbook.sections].sort((a, b) => a.sortOrder - b.sortOrder);
  for (const sec of orderedSections) {
    lines.push(`### ${sec.title}`, '');
    const secSlots = runbook.slots
      .filter((s) => s.sectionId === sec.id)
      .sort((a, b) => a.sortOrder - b.sortOrder);
    for (const slot of secSlots) {
      const t = schedule.bySlotId[slot.id];
      const trackName =
        slot.mergeTrackIds.length > 1
          ? sec.tracks
              .filter((tr) => slot.mergeTrackIds.includes(tr.id))
              .map((tr) => tr.label)
              .join(' + ')
          : sec.tracks.find((tr) => tr.id === slot.trackId)?.label ?? 'Gesamt';
      const durLabel =
        t?.effectiveDurationMinutes !== null && t?.effectiveDurationMinutes !== undefined
          ? `${t.isUntilNextAnchor ? '~' : ''}${t.effectiveDurationMinutes} Min`
          : 'Offen';
      lines.push(
        `- **${t?.startLabel ?? '??:??'} – ${t?.endLabel ?? 'Offen'}** (${durLabel}) · [${trackName}] **${slot.title}**`
      );
      if (t?.negotiatedReason) lines.push(`  - *${t.negotiatedReason}*`);
      const txt = formatPayloadPlainText(slot.payload);
      if (txt) {
        for (const sub of txt.split('\n')) lines.push(`  - ${sub}`);
      }
      if (slot.attachments.length > 0) {
        lines.push(`  - Anhänge: ${slot.attachments.map((a) => a.titleSnapshot).join(', ')}`);
      }
    }
    lines.push('');
  }

  return lines.join('\n');
}

/**
 * Erzeugt standardisierte 1:1-Felder für die offizielle `SidelineOS-pdfme` Export-API
 * (analog `attendance` / `playbook` mit den 3 Ansichtsprofilen: Master, Gruppe/Spieler, Aushang).
 */
export function buildPdfmeInputs(
  runbook: RunbookRecord,
  profile: RunbookPdfmeProfile,
  options?: { spaceName?: string; groupTag?: string }
): Record<string, unknown> {
  const schedule = computeRunbookSchedule(runbook);
  const groupLower = options?.groupTag?.trim().toLowerCase() ?? '';

  const matchesProfile = (
    rules: RunbookRecord['metaBlocks'][number]['rules'],
    trackLabel?: string,
    trackTag?: string | null
  ): boolean => {
    if (profile === 'master') return true;
    if (profile === 'notice') {
      // Aushang enthält nur öffentlich für alle Mitglieder sichtbare Blöcke
      return Boolean(rules.visibleFor.allMembers);
    }
    // Gruppen-/Spieler-Plan
    if (!groupLower) return Boolean(rules.visibleFor.allMembers);
    if (rules.visibleFor.allMembers) return true;
    if (rules.visibleFor.tags.some((t) => t.toLowerCase() === groupLower)) return true;
    if (trackTag && trackTag.toLowerCase() === groupLower) return true;
    if (trackLabel && trackLabel.toLowerCase() === groupLower) return true;
    return false;
  };

  const filteredMeta = [...runbook.metaBlocks]
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .filter((b) => matchesProfile(b.rules));

  const checklistTable: string[][] = [];
  const metaSummaryParts: string[] = [];

  for (const block of filteredMeta) {
    const plain = formatPayloadPlainText(block.payload);
    if (plain) metaSummaryParts.push(`${block.title}: ${plain}`);
    if (block.payload.checklist) {
      for (const item of block.payload.checklist) {
        checklistTable.push([block.title, item.text, item.checked ? 'Erledigt' : 'Offen']);
      }
    }
  }

  const timelineTable: string[][] = [];
  const orderedSections = [...runbook.sections].sort((a, b) => a.sortOrder - b.sortOrder);

  for (const sec of orderedSections) {
    const secSlots = runbook.slots
      .filter((s) => s.sectionId === sec.id)
      .sort((a, b) => a.sortOrder - b.sortOrder);

    for (const slot of secSlots) {
      const track = sec.tracks.find((tr) => tr.id === slot.trackId);
      const trackLabel =
        slot.mergeTrackIds.length > 1
          ? sec.tracks
              .filter((tr) => slot.mergeTrackIds.includes(tr.id))
              .map((tr) => tr.label)
              .join(' + ')
          : track?.label ?? 'Alle';

      if (!matchesProfile(slot.rules, trackLabel, track?.tag)) continue;

      const t = schedule.bySlotId[slot.id];
      const timeRange = `${t?.startLabel ?? runbook.startTime} – ${t?.endLabel ?? 'Offen'}`;
      const dur =
        t?.effectiveDurationMinutes !== null && t?.effectiveDurationMinutes !== undefined
          ? `${t.isUntilNextAnchor ? '~' : ''}${t.effectiveDurationMinutes} Min`
          : 'Offen';
      const detailParts = [
        formatPayloadPlainText(slot.payload),
        t?.negotiatedReason ? `(${t.negotiatedReason})` : '',
        slot.attachments.length > 0
          ? `Anhänge: ${slot.attachments.map((a) => a.titleSnapshot).join(', ')}`
          : '',
      ].filter(Boolean);

      timelineTable.push([
        timeRange,
        dur,
        trackLabel,
        slot.title,
        formatRuleTargetSummary(slot.rules.responsibleFor),
        detailParts.join(' · '),
      ]);
    }
  }

  const profileLabels: Record<RunbookPdfmeProfile, string> = {
    master: 'Master-Plan (Trainerstab)',
    group: options?.groupTag ? `Gruppenplan · ${options.groupTag}` : 'Spieler- & Gruppenplan',
    notice: 'Kabinen- & Seitenlinien-Aushang',
  };

  return {
    spaceName: options?.spaceName ?? 'SidelineOS',
    runbookTitle: runbook.title,
    runbookSubtitle: runbook.subtitle,
    eventTitle: runbook.eventSnapshot?.title ?? runbook.title,
    eventDate: runbook.eventSnapshot?.startsAt?.slice(0, 10) ?? new Date().toISOString().slice(0, 10),
    eventTime: `${runbook.startTime}${runbook.endTime ? ` – ${runbook.endTime}` : ''}`,
    eventLocation: runbook.eventSnapshot?.location ?? '—',
    viewProfile: profileLabels[profile],
    metaSummary: metaSummaryParts.join('\n\n'),
    checklistTable,
    timelineTable,
    generatedDate: new Date().toLocaleDateString('de-DE'),
  };
}

// --- Ebenen-gesteuerter Hierarchie-Export (Druck, pdfme, Markdown, JSON) ---

export function isHierarchyNodeSelected(
  node: RunbookHierarchyNode,
  selection: ExportLevelSelection
): boolean {
  if (node.depth === 0) return true;
  if (selection.preset === 'overview') return false;
  if (selection.preset === 'depth1') return node.depth <= 1;
  if (selection.preset === 'all') return true;
  return (selection.includedRunbookIds ?? []).includes(node.runbook.id);
}

/** Sammelt alle ausgewählten Unter-Runbooks (Ebene >= 1) in stabiler Ablaufreihenfolge. */
export function collectSelectedDescendants(
  tree: RunbookHierarchyNode,
  selection: ExportLevelSelection
): RunbookHierarchyNode[] {
  const result: RunbookHierarchyNode[] = [];
  const visit = (node: RunbookHierarchyNode) => {
    for (const child of node.children) {
      const selected = isHierarchyNodeSelected(child, selection);
      if (selected) {
        result.push(child);
      }
      // Im Custom-Modus können auch Ebene-2-Stationen gezielt angewählt sein
      if (selected || selection.preset === 'custom') {
        visit(child);
      }
    }
  };
  visit(tree);
  return result;
}

export function filterHierarchyTree(
  tree: RunbookHierarchyNode,
  selection: ExportLevelSelection
): RunbookHierarchyNode {
  const filterNode = (node: RunbookHierarchyNode): RunbookHierarchyNode => {
    const nextChildren: RunbookHierarchyNode[] = [];
    for (const child of node.children) {
      const filteredChild = filterNode(child);
      if (isHierarchyNodeSelected(child, selection) || filteredChild.children.length > 0) {
        nextChildren.push(filteredChild);
      }
    }
    return {
      ...node,
      children: nextChildren,
    };
  };
  return filterNode(tree);
}

export function describeExportSelection(
  tree: RunbookHierarchyNode,
  selection: ExportLevelSelection
): string {
  if (selection.preset === 'overview') return 'Nur Übersicht (Ebene 0)';
  if (selection.preset === 'depth1') return 'Übersicht + Ebene 1';
  if (selection.preset === 'all') return 'Alle Ebenen komplett';
  const count = collectSelectedDescendants(tree, selection).length;
  return count === 0
    ? 'Individuell (nur Ebene 0)'
    : `Individuell (${count} Unter-Runbook${count === 1 ? '' : 's'})`;
}

/** Erzeugt ein mehrstufiges Markdown-Dokument gemäß gewählter Ebenen-Auswahl. */
export function exportHierarchyToMarkdown(
  tree: RunbookHierarchyNode,
  selection: ExportLevelSelection
): string {
  const parts: string[] = [exportRunbookToMarkdown(tree.runbook)];
  const descendants = collectSelectedDescendants(tree, selection);

  for (const child of descendants) {
    const budgetNote =
      child.budgetMinutes !== null
        ? `Budget: ${child.budgetMinutes} Min · Verplant: ${child.plannedMinutes} Min${
            child.overBudgetMinutes > 0 ? ` (+${child.overBudgetMinutes} Min über Budget)` : ''
          }`
        : `Verplant: ${child.plannedMinutes} Min`;

    const childMd = exportRunbookToMarkdown(child.runbook)
      .replace(/^# /m, `## Detail-Runbook (Ebene ${child.depth}): `);

    parts.push(
      [
        '---',
        '',
        `> **Eingebunden in Slot:** ${child.parentSlotTitle ?? 'Unter-Slot'} · ${budgetNote}`,
        '',
        childMd,
      ].join('\n')
    );
  }

  return parts.join('\n\n');
}

/** Erzeugt standardisierte `pdfme`-Inputs inkl. gezielt ausgewählter Unter-Runbook-Ebenen. */
export function buildHierarchyPdfmeInputs(
  tree: RunbookHierarchyNode,
  profile: RunbookPdfmeProfile,
  selection: ExportLevelSelection,
  options?: { spaceName?: string; groupTag?: string }
): Record<string, unknown> {
  const base = buildPdfmeInputs(tree.runbook, profile, options);
  const timelineTable = Array.isArray(base.timelineTable)
    ? [...(base.timelineTable as string[][])]
    : [];
  const checklistTable = Array.isArray(base.checklistTable)
    ? [...(base.checklistTable as string[][])]
    : [];

  const descendants = collectSelectedDescendants(tree, selection);
  for (const child of descendants) {
    const childInputs = buildPdfmeInputs(child.runbook, profile, options);
    const prefix = `↳ E${child.depth} · ${child.runbook.title}`;
    const childTimeline = Array.isArray(childInputs.timelineTable)
      ? (childInputs.timelineTable as string[][])
      : [];
    const childChecklists = Array.isArray(childInputs.checklistTable)
      ? (childInputs.checklistTable as string[][])
      : [];

    for (const row of childTimeline) {
      timelineTable.push([
        row[0] ?? '',
        row[1] ?? '',
        `${prefix}${row[2] && row[2] !== 'Alle' ? ` (${row[2]})` : ''}`,
        row[3] ?? '',
        row[4] ?? '',
        row[5] ?? '',
      ]);
    }
    for (const chk of childChecklists) {
      checklistTable.push([`${child.runbook.title} · ${chk[0] ?? ''}`, chk[1] ?? '', chk[2] ?? '']);
    }
  }

  return {
    ...base,
    exportLevelsLabel: describeExportSelection(tree, selection),
    timelineTable,
    checklistTable,
  };
}

/** Exportiert ein Runbook inkl. ausgewählter Unter-Runbooks als `.runbook.json`. */
export function buildHierarchyExportEnvelope(
  tree: RunbookHierarchyNode,
  customDefs: readonly BlockDefinition[],
  selection: ExportLevelSelection
): RunbookExportEnvelope {
  const descendants = collectSelectedDescendants(tree, selection);
  const usedSlugs = new Set<string>();
  const collectSlugs = (rb: RunbookRecord) => {
    for (const m of rb.metaBlocks) usedSlugs.add(m.blockTypeSlug);
    for (const s of rb.slots) usedSlugs.add(s.blockTypeSlug);
  };
  collectSlugs(tree.runbook);
  for (const d of descendants) collectSlugs(d.runbook);

  const builtinSlugs = new Set(BUILTIN_BLOCK_DEFINITIONS.map((b) => b.slug));
  const embeddedDefs = customDefs
    .filter((d) => usedSlugs.has(d.slug) && !builtinSlugs.has(d.slug))
    .map(stripBlockDefMetadata);

  return {
    schema: RUNBOOK_EXPORT_SCHEMA,
    exportedAt: new Date().toISOString(),
    runbook: stripRunbookMetadata(tree.runbook),
    blockDefinitions: embeddedDefs,
    ...(descendants.length > 0
      ? {
          subRunbooks: descendants.map((d) => ({
            parentSlotId: d.parentSlotId,
            parentSlotTitle: d.parentSlotTitle ?? null,
            depth: d.depth,
            linkMode: d.linkMode,
            runbook: stripRunbookMetadata(d.runbook),
          })),
        }
      : {}),
  };
}


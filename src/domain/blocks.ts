import type {
  BlockChecklistItem,
  BlockDefinition,
  BlockFieldKind,
  BlockFieldSpec,
  BlockIconName,
  BlockMetaEntry,
  BlockPayload,
  BlockPlacement,
  BlockRuleSet,
  BlockVisualAccent,
  BlockVisualConfig,
  BlockVisualLayout,
  DurationMode,
  RuleTarget,
} from './types';

export const ALLOWED_BLOCK_LAYOUTS: readonly BlockVisualLayout[] = [
  'card',
  'document',
  'checklist',
  'grid',
];

export const ALLOWED_BLOCK_ACCENTS: readonly BlockVisualAccent[] = [
  'neutral',
  'accent',
  'info',
  'success',
  'warning',
];

export const ALLOWED_BLOCK_ICONS: readonly BlockIconName[] = [
  'map-pin',
  'clipboard-check',
  'target',
  'clock',
  'users',
  'table',
  'list-checks',
  'file-text',
  'shield',
  'flag',
  'link-2',
  'layers',
];

export const ALLOWED_FIELD_KINDS: readonly BlockFieldKind[] = [
  'richtext',
  'checklist',
  'table',
  'meta',
];

export const ALLOWED_PLACEMENTS: readonly BlockPlacement[] = ['meta', 'timeline', 'both'];

export const MAX_TITLE_LEN = 120;
export const MAX_DESC_LEN = 300;
export const MAX_RICHTEXT_LEN = 4000;
export const MAX_CHECKLIST_ITEMS = 40;
export const MAX_TABLE_COLS = 8;
export const MAX_TABLE_ROWS = 40;
export const MAX_META_ENTRIES = 20;

export function createId(prefix: string): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return `${prefix}_${globalThis.crypto.randomUUID().replace(/-/g, '').slice(0, 10)}`;
  }
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

export function sanitizeText(raw: unknown, maxLen: number, preserveNewlines = false): string {
  if (typeof raw !== 'string') return '';
  const cleaned = preserveNewlines
    ? raw.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').replace(/\r\n/g, '\n')
    : raw
        .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
        .replace(/[\t\r\n]+/g, ' ');
  return cleaned.trim().slice(0, maxLen);
}

export function slugifyBlockKey(raw: string): string {
  const normalized = raw
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48);
  return normalized || `custom_${Date.now().toString(36)}`;
}

export function createEmptyRuleTarget(allMembers = false): RuleTarget {
  return {
    allMembers,
    roles: [],
    tags: [],
    userUuids: [],
    trackLabels: [],
    freeText: [],
  };
}

export function createDefaultRules(overrides?: Partial<BlockRuleSet>): BlockRuleSet {
  return {
    visibleFor: overrides?.visibleFor ?? createEmptyRuleTarget(true),
    responsibleFor: overrides?.responsibleFor ?? {
      allMembers: false,
      roles: ['STAFF'],
      tags: [],
      userUuids: [],
      trackLabels: [],
      freeText: [],
    },
    editableBy: overrides?.editableBy ?? {
      allMembers: false,
      roles: ['SPACE_ADMIN', 'STAFF'],
      tags: [],
      userUuids: [],
      trackLabels: [],
      freeText: [],
    },
  };
}

/**
 * Mitgelieferte Standard-Blocktypen der deklarativen Block-Engine.
 * Alle Standard- und benutzerdefinierten Blöcke nutzen dasselbe Schema und denselben Renderer.
 */
export const BUILTIN_BLOCK_DEFINITIONS: readonly BlockDefinition[] = [
  {
    id: 'builtin_location_meta',
    slug: 'location_meta',
    name: 'Treffpunkt & Ort',
    description: 'Platzbelegung, Kabine, Treffzeit und Anreise-Hinweise für den gesamten Termin.',
    placement: 'meta',
    isBuiltin: true,
    scopeType: 'space',
    scopeId: '__builtin__',
    visual: { layout: 'grid', accent: 'info', icon: 'map-pin', highlightOnPrint: true },
    fields: [
      { id: 'f_meta', kind: 'meta', label: 'Ortsdaten' },
      { id: 'f_text', kind: 'richtext', label: 'Hinweise', placeholder: 'Anfahrt, Zugang, Parken …' },
    ],
    defaultDurationMode: 'fixed_duration',
    defaultDurationMinutes: null,
    defaultRules: createDefaultRules({
      visibleFor: createEmptyRuleTarget(true),
      responsibleFor: { ...createEmptyRuleTarget(false), roles: ['STAFF'], freeText: ['Team-Orga'] },
    }),
    defaultPayload: {
      metaEntries: [
        { key: 'Ort / Platz', value: 'Hauptplatz 1' },
        { key: 'Kabine', value: 'Kabine 3' },
        { key: 'Treffpunkt', value: '15 Min vor Start' },
      ],
      richtext: '',
    },
    createdBy: 'system',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'builtin_equipment_checklist',
    slug: 'equipment_checklist',
    name: 'Equipment & Packliste',
    description: 'Interaktive Checkliste für Hütchen, Bälle, Trikots, Tape oder Aufbau-Aufgaben.',
    placement: 'both',
    isBuiltin: true,
    scopeType: 'space',
    scopeId: '__builtin__',
    visual: { layout: 'checklist', accent: 'success', icon: 'list-checks', highlightOnPrint: false },
    fields: [
      { id: 'f_check', kind: 'checklist', label: 'Checkpunkte' },
      { id: 'f_text', kind: 'richtext', label: 'Zusatzhinweis', placeholder: 'Optionaler Hinweis …' },
    ],
    defaultDurationMode: 'fixed_duration',
    defaultDurationMinutes: 10,
    defaultRules: createDefaultRules({
      visibleFor: { ...createEmptyRuleTarget(false), roles: ['SPACE_ADMIN', 'STAFF'] },
      responsibleFor: { ...createEmptyRuleTarget(false), roles: ['STAFF'], freeText: ['Betreuer'] },
    }),
    defaultPayload: {
      checklist: [
        { id: 'chk_1', text: 'Spiel- & Trainingsbälle prüfen', checked: false },
        { id: 'chk_2', text: 'Hütchen, Leibchen & Markierungsscheiben', checked: false },
        { id: 'chk_3', text: 'Medizinkoffer & Tape bereitstellen', checked: false },
      ],
      richtext: '',
    },
    createdBy: 'system',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'builtin_focus_scouting',
    slug: 'focus_scouting',
    name: 'Fokus & Scouting',
    description: 'Trainingsschwerpunkte, Coaching-Keys oder taktische Gegneranalyse.',
    placement: 'meta',
    isBuiltin: true,
    scopeType: 'space',
    scopeId: '__builtin__',
    visual: { layout: 'document', accent: 'accent', icon: 'target', highlightOnPrint: true },
    fields: [
      { id: 'f_text', kind: 'richtext', label: 'Schwerpunkte', placeholder: 'Taktische Schwerpunkte & Ziele …' },
      { id: 'f_meta', kind: 'meta', label: 'Kennzahlen' },
    ],
    defaultDurationMode: 'fixed_duration',
    defaultDurationMinutes: null,
    defaultRules: createDefaultRules(),
    defaultPayload: {
      richtext: 'Tempo zwischen den Reps hochhalten. Fokus auf saubere Kommunikation vor dem Snap.',
      metaEntries: [
        { key: 'Intensität', value: 'Hoch (Full Pads)' },
        { key: 'Schwerpunkt', value: 'Redzone & 3rd Down' },
      ],
    },
    createdBy: 'system',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'builtin_standard_slot',
    slug: 'standard_slot',
    name: 'Standard-Zeitslot',
    description: 'Schlanker Ablauf-Block für Phasen, Drills, Meetings oder Spieltags-Abschnitte.',
    placement: 'timeline',
    isBuiltin: true,
    scopeType: 'space',
    scopeId: '__builtin__',
    visual: { layout: 'card', accent: 'neutral', icon: 'clock', highlightOnPrint: false },
    fields: [
      { id: 'f_text', kind: 'richtext', label: 'Ablauf & Coaching-Notizen', placeholder: 'Ablauf, Aufbau, Fokus …' },
    ],
    defaultDurationMode: 'fixed_duration',
    defaultDurationMinutes: 15,
    defaultRules: createDefaultRules(),
    defaultPayload: {
      richtext: '',
    },
    createdBy: 'system',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'builtin_task_table',
    slug: 'task_table',
    name: 'Stationen- & Aufgaben-Tabelle',
    description: 'Strukturierte Tabelle für Rotationen, Stationen, Reads oder Ablauf-Skripte.',
    placement: 'both',
    isBuiltin: true,
    scopeType: 'space',
    scopeId: '__builtin__',
    visual: { layout: 'document', accent: 'info', icon: 'table', highlightOnPrint: true },
    fields: [
      { id: 'f_table', kind: 'table', label: 'Tabelle' },
      { id: 'f_text', kind: 'richtext', label: 'Notizen', placeholder: 'Hinweise zur Rotation …' },
    ],
    defaultDurationMode: 'fixed_duration',
    defaultDurationMinutes: 20,
    defaultRules: createDefaultRules(),
    defaultPayload: {
      table: {
        columns: ['Station', 'Übung / Ziel', 'Verantwortlich'],
        rows: [
          ['Station 1', 'Footwork & Release', 'WR Coach'],
          ['Station 2', 'Ball Security', 'RB Coach'],
        ],
      },
      richtext: '',
    },
    createdBy: 'system',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'builtin_key_metrics',
    slug: 'key_metrics',
    name: 'Steckbrief & Rahmenwerte',
    description: 'Kompakter Kennzahlen-Block (z. B. Bekleidung, Verpflegung, Abfahrt, Kontakt).',
    placement: 'both',
    isBuiltin: true,
    scopeType: 'space',
    scopeId: '__builtin__',
    visual: { layout: 'grid', accent: 'warning', icon: 'flag', highlightOnPrint: true },
    fields: [
      { id: 'f_meta', kind: 'meta', label: 'Einträge' },
    ],
    defaultDurationMode: 'until_next_anchor',
    defaultDurationMinutes: null,
    defaultRules: createDefaultRules(),
    defaultPayload: {
      metaEntries: [
        { key: 'Dresscode', value: 'Heimtrikot + Helm' },
        { key: 'Ansprechpartner', value: 'Teammanager' },
      ],
    },
    createdBy: 'system',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
];

export function resolveBlockDefinition(
  slug: string,
  customDefs?: readonly BlockDefinition[] | null
): BlockDefinition {
  const custom = Array.isArray(customDefs) ? customDefs.find((d) => d.slug === slug) : undefined;
  if (custom) return custom;
  const builtin = BUILTIN_BLOCK_DEFINITIONS.find((d) => d.slug === slug);
  if (builtin) return builtin;
  return BUILTIN_BLOCK_DEFINITIONS[3]; // standard_slot fallback
}

export function listAllBlockDefinitions(
  customDefs?: readonly BlockDefinition[] | null
): BlockDefinition[] {
  const merged = new Map<string, BlockDefinition>();
  for (const def of BUILTIN_BLOCK_DEFINITIONS) {
    merged.set(def.slug, def);
  }
  if (Array.isArray(customDefs)) {
    for (const def of customDefs) {
      merged.set(def.slug, def);
    }
  }
  return Array.from(merged.values());
}

export function sanitizeRuleTarget(raw: unknown, defaultAllMembers = false): RuleTarget {
  if (!raw || typeof raw !== 'object') {
    return createEmptyRuleTarget(defaultAllMembers);
  }
  const obj = raw as Record<string, unknown>;
  const validRoles = new Set(['SPACE_ADMIN', 'STAFF', 'MEMBER', 'GUEST']);
  const roles = Array.isArray(obj.roles)
    ? Array.from(
        new Set(
          obj.roles.filter((r): r is 'SPACE_ADMIN' | 'STAFF' | 'MEMBER' | 'GUEST' =>
            typeof r === 'string' && validRoles.has(r)
          )
        )
      )
    : [];
  const tags = Array.isArray(obj.tags)
    ? Array.from(new Set(obj.tags.map((t) => sanitizeText(t, 48)).filter(Boolean))).slice(0, 20)
    : [];
  const userUuids = Array.isArray(obj.userUuids)
    ? Array.from(new Set(obj.userUuids.map((u) => sanitizeText(u, 80)).filter(Boolean))).slice(0, 40)
    : [];
  const trackLabels = Array.isArray(obj.trackLabels)
    ? Array.from(new Set(obj.trackLabels.map((t) => sanitizeText(t, 48)).filter(Boolean))).slice(0, 20)
    : [];
  const freeText = Array.isArray(obj.freeText)
    ? Array.from(new Set(obj.freeText.map((t) => sanitizeText(t, 64)).filter(Boolean))).slice(0, 10)
    : [];
  return {
    allMembers: typeof obj.allMembers === 'boolean' ? obj.allMembers : defaultAllMembers,
    roles,
    tags,
    userUuids,
    trackLabels,
    freeText,
  };
}

export function sanitizeBlockRules(raw: unknown): BlockRuleSet {
  if (!raw || typeof raw !== 'object') return createDefaultRules();
  const obj = raw as Record<string, unknown>;
  return {
    visibleFor: sanitizeRuleTarget(obj.visibleFor, true),
    responsibleFor: sanitizeRuleTarget(obj.responsibleFor, false),
    editableBy: sanitizeRuleTarget(obj.editableBy, false),
  };
}

export function sanitizeBlockPayload(raw: unknown): BlockPayload {
  if (!raw || typeof raw !== 'object') return {};
  const obj = raw as Record<string, unknown>;
  const payload: BlockPayload = {};

  if (typeof obj.richtext === 'string') {
    payload.richtext = sanitizeText(obj.richtext, MAX_RICHTEXT_LEN, true);
  }

  if (Array.isArray(obj.checklist)) {
    const items: BlockChecklistItem[] = [];
    for (const entry of obj.checklist.slice(0, MAX_CHECKLIST_ITEMS)) {
      if (!entry || typeof entry !== 'object') continue;
      const e = entry as Record<string, unknown>;
      const text = sanitizeText(e.text, 200);
      if (!text) continue;
      items.push({
        id: sanitizeText(e.id, 64) || createId('chk'),
        text,
        checked: Boolean(e.checked),
        checkedBy: typeof e.checkedBy === 'string' ? sanitizeText(e.checkedBy, 80) : null,
        checkedAt: typeof e.checkedAt === 'string' ? sanitizeText(e.checkedAt, 40) : null,
      });
    }
    payload.checklist = items;
  }

  if (obj.table && typeof obj.table === 'object') {
    const t = obj.table as Record<string, unknown>;
    const columns = Array.isArray(t.columns)
      ? t.columns.slice(0, MAX_TABLE_COLS).map((c) => sanitizeText(c, 60) || 'Spalte')
      : [];
    const colCount = Math.max(1, columns.length);
    const rows = Array.isArray(t.rows)
      ? t.rows.slice(0, MAX_TABLE_ROWS).map((r) => {
          const arr = Array.isArray(r) ? r : [];
          return Array.from({ length: colCount }, (_, i) => sanitizeText(arr[i], 200));
        })
      : [];
    if (columns.length > 0) {
      payload.table = { columns, rows };
    }
  }

  if (Array.isArray(obj.metaEntries)) {
    const entries: BlockMetaEntry[] = [];
    for (const entry of obj.metaEntries.slice(0, MAX_META_ENTRIES)) {
      if (!entry || typeof entry !== 'object') continue;
      const e = entry as Record<string, unknown>;
      const key = sanitizeText(e.key, 60);
      const value = sanitizeText(e.value, 200);
      if (!key && !value) continue;
      entries.push({ key: key || 'Feld', value });
    }
    payload.metaEntries = entries;
  }

  return payload;
}

export function sanitizeVisualConfig(raw: unknown): BlockVisualConfig {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const layout = ALLOWED_BLOCK_LAYOUTS.includes(obj.layout as BlockVisualLayout)
    ? (obj.layout as BlockVisualLayout)
    : 'card';
  const accent = ALLOWED_BLOCK_ACCENTS.includes(obj.accent as BlockVisualAccent)
    ? (obj.accent as BlockVisualAccent)
    : 'neutral';
  const icon = ALLOWED_BLOCK_ICONS.includes(obj.icon as BlockIconName)
    ? (obj.icon as BlockIconName)
    : 'file-text';
  return {
    layout,
    accent,
    icon,
    highlightOnPrint: Boolean(obj.highlightOnPrint),
  };
}

export function sanitizeFieldSpecs(raw: unknown): BlockFieldSpec[] {
  if (!Array.isArray(raw)) {
    return [{ id: 'f_text', kind: 'richtext', label: 'Inhalt' }];
  }
  const fields: BlockFieldSpec[] = [];
  for (const item of raw.slice(0, 8)) {
    if (!item || typeof item !== 'object') continue;
    const f = item as Record<string, unknown>;
    const kind = f.kind as BlockFieldKind;
    if (!ALLOWED_FIELD_KINDS.includes(kind)) continue;
    fields.push({
      id: sanitizeText(f.id, 48) || createId('fld'),
      kind,
      label: sanitizeText(f.label, 60) || kind,
      placeholder: typeof f.placeholder === 'string' ? sanitizeText(f.placeholder, 100) : undefined,
    });
  }
  return fields.length > 0 ? fields : [{ id: 'f_text', kind: 'richtext', label: 'Inhalt' }];
}

export function clonePayloadWithFreshIds(payload: BlockPayload): BlockPayload {
  return {
    ...(payload.richtext !== undefined ? { richtext: payload.richtext } : {}),
    ...(payload.checklist
      ? {
          checklist: payload.checklist.map((item) => ({
            ...item,
            id: createId('chk'),
            checked: false,
            checkedBy: null,
            checkedAt: null,
          })),
        }
      : {}),
    ...(payload.table
      ? {
          table: {
            columns: [...payload.table.columns],
            rows: payload.table.rows.map((r) => [...r]),
          },
        }
      : {}),
    ...(payload.metaEntries
      ? { metaEntries: payload.metaEntries.map((e) => ({ ...e })) }
      : {}),
  };
}

export function sanitizeDurationMode(raw: unknown): DurationMode {
  return raw === 'until_next_anchor' ? 'until_next_anchor' : 'fixed_duration';
}

export function sanitizePlacement(raw: unknown): BlockPlacement {
  return ALLOWED_PLACEMENTS.includes(raw as BlockPlacement) ? (raw as BlockPlacement) : 'both';
}

/** Formatiert beliebige Block-Inhalte als sauberen Klartext (für Markdown & pdfme). */
export function formatPayloadPlainText(payload: BlockPayload): string {
  const parts: string[] = [];
  if (payload.metaEntries && payload.metaEntries.length > 0) {
    parts.push(payload.metaEntries.map((e) => `${e.key}: ${e.value}`).join(' · '));
  }
  if (payload.richtext?.trim()) {
    parts.push(payload.richtext.trim());
  }
  if (payload.checklist && payload.checklist.length > 0) {
    parts.push(
      payload.checklist
        .map((c) => `${c.checked ? '[x]' : '[ ]'} ${c.text}`)
        .join('\n')
    );
  }
  if (payload.table && payload.table.columns.length > 0) {
    const header = payload.table.columns.join(' | ');
    const rows = payload.table.rows.map((r) => r.join(' | '));
    parts.push([header, ...rows].join('\n'));
  }
  return parts.join('\n\n');
}

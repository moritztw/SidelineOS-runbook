import type { ScopeTyp, SpaceRolle } from '@sidelineos/plugin-sdk';

export type RunbookKind = 'event' | 'draft' | 'template';
export type RunbookStatus = 'draft' | 'published' | 'archived';
export type DurationMode = 'fixed_duration' | 'until_next_anchor';
export type CouplingMode = 'after_end' | 'sync_start';
export type BlockPlacement = 'meta' | 'timeline' | 'both';
export type BlockFieldKind = 'richtext' | 'checklist' | 'table' | 'meta';
export type BlockVisualLayout = 'card' | 'document' | 'checklist' | 'grid';
export type BlockVisualAccent = 'neutral' | 'accent' | 'info' | 'success' | 'warning';
export type BlockIconName =
  | 'map-pin'
  | 'clipboard-check'
  | 'target'
  | 'clock'
  | 'users'
  | 'table'
  | 'list-checks'
  | 'file-text'
  | 'shield'
  | 'flag'
  | 'link-2'
  | 'layers';

export interface RuleTarget {
  allMembers?: boolean;
  roles: SpaceRolle[];
  tags: string[];
  userUuids: string[];
  trackLabels: string[];
  freeText: string[];
}

export interface BlockRuleSet {
  visibleFor: RuleTarget;
  responsibleFor: RuleTarget;
  editableBy: RuleTarget;
}

export interface BlockChecklistItem {
  id: string;
  text: string;
  checked: boolean;
  checkedBy?: string | null;
  checkedAt?: string | null;
}

export interface BlockTableData {
  columns: string[];
  rows: string[][];
}

export interface BlockMetaEntry {
  key: string;
  value: string;
}

export interface BlockFieldSpec {
  id: string;
  kind: BlockFieldKind;
  label: string;
  placeholder?: string;
}

export interface BlockPayload {
  richtext?: string;
  checklist?: BlockChecklistItem[];
  table?: BlockTableData;
  metaEntries?: BlockMetaEntry[];
}

export interface BlockVisualConfig {
  layout: BlockVisualLayout;
  accent: BlockVisualAccent;
  icon: BlockIconName;
  highlightOnPrint?: boolean;
}

export interface BlockDefinition {
  id: string;
  slug: string;
  name: string;
  description: string;
  placement: BlockPlacement;
  isBuiltin: boolean;
  scopeType: ScopeTyp;
  scopeId: string;
  visual: BlockVisualConfig;
  fields: BlockFieldSpec[];
  defaultDurationMode: DurationMode;
  defaultDurationMinutes: number | null;
  defaultRules: BlockRuleSet;
  defaultPayload: BlockPayload;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface BlockAttachment {
  id: string;
  uri: string;
  entityType: string;
  pluginId: string;
  titleSnapshot: string;
  displayMode: 'chip' | 'card';
}

export interface RunbookMetaBlock {
  id: string;
  runbookId: string;
  blockTypeSlug: string;
  title: string;
  sortOrder: number;
  payload: BlockPayload;
  rules: BlockRuleSet;
  attachments: BlockAttachment[];
}

export interface TimelineTrack {
  id: string;
  label: string;
  tag?: string | null;
}

export interface TimelineSection {
  id: string;
  runbookId: string;
  title: string;
  layout: 'full' | 'parallel';
  sortOrder: number;
  tracks: TimelineTrack[];
}

export type SubRunbookLinkMode = 'instance' | 'linked_draft';

export interface SlotSubRunbookRef {
  runbookId: string;
  mode: SubRunbookLinkMode;
  delegatedToUserUuid?: string | null;
  titleSnapshot: string;
}

export interface TimelineSlot {
  id: string;
  runbookId: string;
  sectionId: string;
  /** 'shared' bei gemeinsamer Phase oder konkrete track.id im Parallel-Abschnitt */
  trackId: string;
  /** Optionale Zusammenführung mehrerer Tracks zu einem gemeinsamen Treffpunkt */
  mergeTrackIds: string[];
  blockTypeSlug: string;
  title: string;
  sortOrder: number;
  durationMode: DurationMode;
  durationMinutes: number | null;
  /** Manuell gesetzte Uhrzeit ("HH:mm") als fester Zeit-Anker */
  fixedStartTime: string | null;
  payload: BlockPayload;
  rules: BlockRuleSet;
  attachments: BlockAttachment[];
  /** Optionales eingebettetes Sub-Runbook (delegierte Instanz oder live verknüpfter Entwurf) */
  subRunbook?: SlotSubRunbookRef | null;
}

export interface SlotCoupling {
  id: string;
  runbookId: string;
  targetSlotId: string;
  dependsOnSlotId: string;
  mode: CouplingMode;
  label?: string;
  createdBy: string;
}

export interface EventSnapshot {
  eventUri: string;
  eventId: string;
  title: string;
  category?: string;
  location?: string;
  startsAt?: string;
  endsAt?: string;
}

export interface RunbookUsageLink {
  parentRunbookId: string;
  parentTitle: string;
  parentScopeType: ScopeTyp;
  parentScopeId: string;
  slotId: string;
  slotTitle: string;
  linkMode: SubRunbookLinkMode;
  startTime: string;
  budgetMinutes: number | null;
}

export interface SubRunbookSlotSummary {
  runbookId: string;
  mode: SubRunbookLinkMode;
  title: string;
  slotCount: number;
  plannedMinutes: number;
  budgetMinutes: number | null;
  overBudgetMinutes: number;
  checklistDone: number;
  checklistTotal: number;
  delegatedToUserUuid?: string | null;
  scopeType: ScopeTyp;
  hasNestedChildren?: boolean;
}

export interface RunbookRecord {
  id: string;
  uri: string;
  scopeType: ScopeTyp;
  scopeId: string;
  kind: RunbookKind;
  status: RunbookStatus;
  title: string;
  subtitle: string;
  templateCategory: string;
  eventUri: string | null;
  eventSnapshot: EventSnapshot | null;
  /** Startzeit des Runbooks als "HH:mm" (z. B. "18:30") */
  startTime: string;
  /** Optionale Ziel-Endzeit als "HH:mm" (Anker für abschließende offene Blöcke) */
  endTime: string | null;
  metaBlocks: RunbookMetaBlock[];
  sections: TimelineSection[];
  slots: TimelineSlot[];
  couplings: SlotCoupling[];
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  accessMode?: 'owner' | 'shared';
  /** Optionale Eltern-Verknüpfung bei delegierten / aus Vorlage erzeugten Sub-Runbook-Instanzen */
  parentRunbookId?: string | null;
  parentSlotId?: string | null;
  delegatedToUserUuid?: string | null;
  /** Berechnet vom Server: In welchen übergeordneten Plänen dieses Runbook / dieser Entwurf genutzt wird */
  usedIn?: RunbookUsageLink[];
  /** Berechnet vom Server: Kompakte Live-Zusammenfassung je Slot mit Sub-Runbook */
  subRunbookSummaries?: Record<string, SubRunbookSlotSummary>;
}

export interface RunbookHierarchyNode {
  runbook: RunbookRecord;
  depth: number;
  parentSlotId: string | null;
  parentSlotTitle?: string | null;
  linkMode: SubRunbookLinkMode | null;
  inheritedStartTime: string;
  budgetMinutes: number | null;
  plannedMinutes: number;
  overBudgetMinutes: number;
  children: RunbookHierarchyNode[];
}

export type ExportLevelPreset = 'overview' | 'depth1' | 'all' | 'custom';

export interface ExportLevelSelection {
  preset: ExportLevelPreset;
  includedRunbookIds?: string[];
}

export interface CalculatedSlotTiming {
  slotId: string;
  startMinutes: number;
  endMinutes: number | null;
  startLabel: string;
  endLabel: string;
  effectiveDurationMinutes: number | null;
  isFixedAnchor: boolean;
  isNegotiated: boolean;
  negotiatedFromSlotIds: string[];
  negotiatedReason: string | null;
  isUntilNextAnchor: boolean;
  anchorTargetLabel: string | null;
  openEnd: boolean;
  overlapMinutes: number;
  overlapWarning: string | null;
}

export interface ScheduleCalculationResult {
  runbookStartMinutes: number;
  runbookEndMinutes: number | null;
  totalDurationMinutes: number;
  bySlotId: Record<string, CalculatedSlotTiming>;
  hasOverlap: boolean;
  hasCycle: boolean;
  cycleSlotIds: string[];
}

export interface ActorContext {
  userUuid: string;
  displayName?: string;
  effectiveRole: SpaceRolle | null;
  userTags: string[];
  isReadOnly: boolean;
  scopeType: ScopeTyp;
  scopeId: string;
}

export interface PersonalLibraryData {
  templates: RunbookRecord[];
  drafts: RunbookRecord[];
  blockDefinitions: BlockDefinition[];
}

export type TransferItemType = 'runbook' | 'block_definition';

export interface AttendanceSummaryData {
  available: boolean;
  eventUri?: string;
  acceptedCount: number;
  maybeCount: number;
  declinedCount: number;
  openCount: number;
  byTag: Record<string, { accepted: number; total: number }>;
}

export type RunbookPdfmeProfile = 'master' | 'group' | 'notice';

export function buildRunbookUri(runbookId: string): string {
  return `sideline://runbook/plan/${runbookId}`;
}

export function buildEventUri(eventId: string): string {
  return `sideline://calendar/event/${eventId}`;
}

export function parseEventIdFromUri(eventUri: string | null | undefined): string | null {
  if (!eventUri) return null;
  const match = /^sideline:\/\/calendar\/event\/([a-zA-Z0-9._-]+)$/.exec(eventUri.trim());
  return match ? match[1] : null;
}

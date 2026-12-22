import type { PluginDbScope } from '@sidelineos/plugin-sdk';
import { createDefaultRules, createId } from '../domain/blocks';
import { buildEventUri, buildRunbookUri, type BlockDefinition, type RunbookRecord } from '../domain/types';

interface StoredRunbookRow {
  id: string;
  scope_type: 'user' | 'space';
  scope_id: string;
  kind: 'event' | 'draft' | 'template';
  status: 'draft' | 'published' | 'archived';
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
  parent_runbook_id: string | null;
  parent_slot_id: string | null;
  delegated_to_user_uuid: string | null;
}

interface StoredRunbookLinkRow {
  id: string;
  parent_runbook_id: string;
  parent_slot_id: string;
  child_runbook_id: string;
  link_mode: 'instance' | 'linked_draft';
  created_by: string;
  created_at: string;
}

interface StoredBlockDefRow {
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

function toStoredRunbookRow(rb: RunbookRecord): StoredRunbookRow {
  return {
    id: rb.id,
    scope_type: rb.scopeType,
    scope_id: rb.scopeId,
    kind: rb.kind,
    status: rb.status,
    title: rb.title,
    subtitle: rb.subtitle,
    template_category: rb.templateCategory,
    event_uri: rb.eventUri,
    event_snapshot_json: rb.eventSnapshot ? JSON.stringify(rb.eventSnapshot) : null,
    start_time: rb.startTime,
    end_time: rb.endTime,
    meta_blocks_json: JSON.stringify(rb.metaBlocks),
    sections_json: JSON.stringify(rb.sections),
    slots_json: JSON.stringify(rb.slots),
    couplings_json: JSON.stringify(rb.couplings),
    created_by: rb.createdBy,
    created_at: rb.createdAt,
    updated_at: rb.updatedAt,
    parent_runbook_id: rb.parentRunbookId ?? null,
    parent_slot_id: rb.parentSlotId ?? null,
    delegated_to_user_uuid: rb.delegatedToUserUuid ?? null,
  };
}

function toStoredBlockDefRow(def: BlockDefinition): StoredBlockDefRow {
  return {
    id: def.id,
    scope_type: def.scopeType,
    scope_id: def.scopeId,
    slug: def.slug,
    name: def.name,
    description: def.description,
    placement: def.placement,
    visual_json: JSON.stringify(def.visual),
    fields_json: JSON.stringify(def.fields),
    default_duration_mode: def.defaultDurationMode,
    default_duration_minutes: def.defaultDurationMinutes,
    default_rules_json: JSON.stringify(def.defaultRules),
    default_payload_json: JSON.stringify(def.defaultPayload),
    created_by: def.createdBy,
    created_at: def.createdAt,
    updated_at: def.updatedAt,
  };
}

function buildSeedData(): {
  runbooks: StoredRunbookRow[];
  blockDefs: StoredBlockDefRow[];
  links: StoredRunbookLinkRow[];
} {
  const now = new Date().toISOString();

  // 1. Eigener Custom-Baustein im Block-Baukasten
  const customFieldSetup: BlockDefinition = {
    id: 'bdef_field_setup',
    slug: 'feldaufbau_check',
    name: 'Feldaufbau & Kreiden',
    description: 'Wiederkehrender Betreuer-Baustein für Platzvorbereitung und Aufbau vor Trainingsstart.',
    placement: 'both',
    isBuiltin: false,
    scopeType: 'space',
    scopeId: 'space-herren',
    visual: { layout: 'checklist', accent: 'info', icon: 'flag', highlightOnPrint: true },
    fields: [
      { id: 'f_meta', kind: 'meta', label: 'Zuständigkeit' },
      { id: 'f_chk', kind: 'checklist', label: 'Aufbauschritte' },
    ],
    defaultDurationMode: 'fixed_duration',
    defaultDurationMinutes: 15,
    defaultRules: createDefaultRules({
      visibleFor: { allMembers: false, roles: ['SPACE_ADMIN', 'STAFF'], tags: ['Betreuer'], userUuids: [], trackLabels: [], freeText: [] },
      responsibleFor: { allMembers: false, roles: ['STAFF'], tags: ['Betreuer'], userUuids: [], trackLabels: [], freeText: ['Platzwart'] },
      editableBy: { allMembers: false, roles: ['SPACE_ADMIN', 'STAFF'], tags: ['Betreuer'], userUuids: [], trackLabels: [], freeText: [] },
    }),
    defaultPayload: {
      metaEntries: [
        { key: 'Schlüssel', value: 'Geräteraum Nord' },
        { key: 'Flutlicht', value: 'Ab 18:15 Uhr aktivieren' },
      ],
      checklist: [
        { id: 'chk_fs_1', text: 'Pylone an 10-Yard-Linien stellen', checked: true },
        { id: 'chk_fs_2', text: 'Tackling-Dummies & Shields bereitstellen', checked: false },
        { id: 'chk_fs_3', text: 'Wasserstation an der Sideline aufbauen', checked: false },
      ],
    },
    createdBy: 'user-hc',
    createdAt: now,
    updatedAt: now,
  };

  // 2. Aktives Event-Runbook (demonstriert Split-Periods, verhandelten Treffpunkt & until_next_anchor!)
  const rb1Id = 'rb_training_w12';
  const rb1: RunbookRecord = {
    id: rb1Id,
    uri: buildRunbookUri(rb1Id),
    scopeType: 'space',
    scopeId: 'space-herren',
    kind: 'event',
    status: 'published',
    title: 'Dienstagstraining · Woche 12 (Redzone)',
    subtitle: 'Installation Redzone-Paket inkl. verhandeltem Offense+Defense 7-on-7 Treffpunkt',
    templateCategory: 'Training',
    eventUri: buildEventUri('evt-training-di'),
    eventSnapshot: {
      eventUri: buildEventUri('evt-training-di'),
      eventId: 'evt-training-di',
      title: 'Mannschaftstraining · Redzone Fokus',
      category: 'Training',
      location: 'Stadion Nebenplatz 1 · Kabine 3',
      startsAt: '2026-12-22T18:30:00',
      endsAt: '2026-12-22T20:15:00',
    },
    startTime: '18:30',
    endTime: '20:15',
    metaBlocks: [
      {
        id: 'meta_loc_1',
        runbookId: rb1Id,
        blockTypeSlug: 'location_meta',
        title: 'Treffpunkt & Platzbelegung',
        sortOrder: 0,
        payload: {
          metaEntries: [
            { key: 'Platz', value: 'Nebenplatz 1 (Kunstrasen)' },
            { key: 'Kabine', value: 'Kabine 3 · offen ab 17:55' },
            { key: 'Ausrüstung', value: 'Full Pads · Heim-Jersey' },
          ],
          richtext: 'Bitte pünktlich um 18:20 getaped am Mittelkreis einfinden.',
        },
        rules: createDefaultRules({
          visibleFor: { allMembers: true, roles: [], tags: [], userUuids: [], trackLabels: [], freeText: [] },
          responsibleFor: { allMembers: false, roles: [], tags: [], userUuids: ['user-hc'], trackLabels: [], freeText: [] },
        }),
        attachments: [],
      },
      {
        id: 'meta_eq_1',
        runbookId: rb1Id,
        blockTypeSlug: 'equipment_checklist',
        title: 'Equipment & Aufbau (Staff)',
        sortOrder: 1,
        payload: {
          checklist: [
            { id: 'chk_eq_1', text: '12 Spielbälle (aufgepumpt prüfen)', checked: true },
            { id: 'chk_eq_2', text: '40 Hütchen & Redzone-Pylone', checked: true },
            { id: 'chk_eq_3', text: 'Medizinkoffer, Eis & Tape', checked: false },
            { id: 'chk_eq_4', text: 'Stativ & Endzone-Kamera', checked: false },
          ],
          richtext: '',
        },
        rules: createDefaultRules({
          visibleFor: { allMembers: false, roles: ['SPACE_ADMIN', 'STAFF'], tags: ['Betreuer'], userUuids: [], trackLabels: [], freeText: [] },
          responsibleFor: { allMembers: false, roles: ['STAFF'], tags: ['Betreuer'], userUuids: [], trackLabels: [], freeText: ['Equipment-Team'] },
          editableBy: { allMembers: false, roles: ['SPACE_ADMIN', 'STAFF'], tags: ['Betreuer'], userUuids: [], trackLabels: [], freeText: [] },
        }),
        attachments: [],
      },
      {
        id: 'meta_focus_1',
        runbookId: rb1Id,
        blockTypeSlug: 'focus_scouting',
        title: 'Fokus & Coaching-Keys',
        sortOrder: 2,
        payload: {
          richtext: 'Schneller Huddle-Break (< 12 Sek.). Fokus auf saubere Spacing-Disziplin in der Redzone gegen Cover 2/4.',
          metaEntries: [
            { key: 'Schwerpunkt', value: 'Redzone 1st–3rd Down' },
            { key: 'Tempo', value: 'Game Speed · No Tackling to Ground' },
          ],
        },
        rules: createDefaultRules({
          visibleFor: { allMembers: true, roles: [], tags: [], userUuids: [], trackLabels: [], freeText: [] },
          responsibleFor: { allMembers: false, roles: ['STAFF'], tags: [], userUuids: ['user-hc'], trackLabels: [], freeText: [] },
        }),
        attachments: [
          {
            id: 'att_vid_1',
            uri: 'sideline://video/reel/reel-redzone-12',
            entityType: 'reel',
            pluginId: 'video',
            titleSnapshot: 'Video: Falcons Redzone Scouting (14 Clips)',
            displayMode: 'chip',
          },
        ],
      },
    ],
    sections: [
      { id: 'sec_warm', runbookId: rb1Id, title: 'Warmup & Aktivierung', layout: 'full', sortOrder: 0, tracks: [] },
      {
        id: 'sec_indy',
        runbookId: rb1Id,
        title: 'Indy-Perioden & Verhandelter 7-on-7 Treffpunkt',
        layout: 'parallel',
        sortOrder: 1,
        tracks: [
          { id: 'trk_off', label: 'Offense', tag: 'Offense' },
          { id: 'trk_def', label: 'Defense', tag: 'Defense' },
          { id: 'trk_line', label: 'Linemen', tag: 'Linemen' },
        ],
      },
      { id: 'sec_team', runbookId: rb1Id, title: 'Team-Period & Abschluss', layout: 'full', sortOrder: 2, tracks: [] },
    ],
    slots: [
      {
        id: 'slot_warm',
        runbookId: rb1Id,
        sectionId: 'sec_warm',
        trackId: 'shared',
        mergeTrackIds: [],
        blockTypeSlug: 'standard_slot',
        title: 'Dynamisches Warmup & Agilität',
        sortOrder: 0,
        durationMode: 'fixed_duration',
        durationMinutes: 15,
        fixedStartTime: null,
        payload: { richtext: 'Mobilität, Sprint-Steigerungen und Ball-Handling-Aktivierung.' },
        rules: createDefaultRules({
          visibleFor: { allMembers: true, roles: [], tags: [], userUuids: [], trackLabels: [], freeText: [] },
          responsibleFor: { allMembers: false, roles: [], tags: ['Athletik'], userUuids: [], trackLabels: [], freeText: ['Athletik-Coach'] },
          editableBy: { allMembers: false, roles: ['SPACE_ADMIN'], tags: ['Athletik'], userUuids: [], trackLabels: [], freeText: [] },
        }),
        attachments: [],
      },
      // Offense: 10 Min + 15 Min = Ende 19:10
      {
        id: 'slot_off_1',
        runbookId: rb1Id,
        sectionId: 'sec_indy',
        trackId: 'trk_off',
        mergeTrackIds: [],
        blockTypeSlug: 'standard_slot',
        title: 'QB/WR Timing & Release',
        sortOrder: 1,
        durationMode: 'fixed_duration',
        durationMinutes: 10,
        fixedStartTime: null,
        payload: { richtext: 'Quick-Game Footwork, Slant/Flat-Timing gegen Press.' },
        rules: createDefaultRules({
          visibleFor: { allMembers: false, roles: ['SPACE_ADMIN', 'STAFF'], tags: ['Offense'], userUuids: [], trackLabels: ['Offense'], freeText: [] },
          responsibleFor: { allMembers: false, roles: [], tags: [], userUuids: ['user-oc'], trackLabels: [], freeText: [] },
          editableBy: { allMembers: false, roles: ['SPACE_ADMIN'], tags: [], userUuids: ['user-oc'], trackLabels: [], freeText: [] },
        }),
        attachments: [
          {
            id: 'att_pb_1',
            uri: 'sideline://playbook/play/play-mesh-1',
            entityType: 'play',
            pluginId: 'playbook',
            titleSnapshot: 'Playbook: Trips Right – Mesh',
            displayMode: 'chip',
          },
        ],
        subRunbook: {
          runbookId: 'rb_sub_offense_indy',
          mode: 'instance',
          delegatedToUserUuid: 'user-oc',
          titleSnapshot: 'Offense Indy · QB/WR Detailplan',
        },
      },
      {
        id: 'slot_off_2',
        runbookId: rb1Id,
        sectionId: 'sec_indy',
        trackId: 'trk_off',
        mergeTrackIds: [],
        blockTypeSlug: 'standard_slot',
        title: 'Redzone Route-Tree (Fade / Smash)',
        sortOrder: 2,
        durationMode: 'fixed_duration',
        durationMinutes: 15,
        fixedStartTime: null,
        payload: { richtext: 'High-Low Reads in der 15-Yard-Zone. QB liest Flat-Defender.' },
        rules: createDefaultRules({
          visibleFor: { allMembers: false, roles: ['SPACE_ADMIN', 'STAFF'], tags: ['Offense'], userUuids: [], trackLabels: ['Offense'], freeText: [] },
          responsibleFor: { allMembers: false, roles: [], tags: [], userUuids: ['user-oc'], trackLabels: [], freeText: [] },
          editableBy: { allMembers: false, roles: ['SPACE_ADMIN'], tags: [], userUuids: ['user-oc'], trackLabels: [], freeText: [] },
        }),
        attachments: [],
      },
      // Defense: 15 Min + flexibler Slot „Bis zum nächsten Anker“ (füllt automatisch bis 19:10!)
      {
        id: 'slot_def_1',
        runbookId: rb1Id,
        sectionId: 'sec_indy',
        trackId: 'trk_def',
        mergeTrackIds: [],
        blockTypeSlug: 'standard_slot',
        title: 'DB / LB Coverage-Drops',
        sortOrder: 3,
        durationMode: 'fixed_duration',
        durationMinutes: 15,
        fixedStartTime: null,
        payload: { richtext: 'Pattern-Match Kommunikation gegen Trips-Formationen.' },
        rules: createDefaultRules({
          visibleFor: { allMembers: false, roles: ['SPACE_ADMIN', 'STAFF'], tags: ['Defense'], userUuids: [], trackLabels: ['Defense'], freeText: [] },
          responsibleFor: { allMembers: false, roles: [], tags: [], userUuids: ['user-dc'], trackLabels: [], freeText: [] },
          editableBy: { allMembers: false, roles: ['SPACE_ADMIN'], tags: [], userUuids: ['user-dc'], trackLabels: [], freeText: [] },
        }),
        attachments: [],
      },
      {
        id: 'slot_def_2',
        runbookId: rb1Id,
        sectionId: 'sec_indy',
        trackId: 'trk_def',
        mergeTrackIds: [],
        blockTypeSlug: 'standard_slot',
        title: 'Turnover-Circuit (flexibel bis Treffpunkt)',
        sortOrder: 4,
        durationMode: 'until_next_anchor',
        durationMinutes: null,
        fixedStartTime: null,
        payload: { richtext: 'Läuft ohne feste Minuten-Vorgabe bis Offense bereit für 7-on-7 ist.' },
        rules: createDefaultRules({
          visibleFor: { allMembers: false, roles: ['SPACE_ADMIN', 'STAFF'], tags: ['Defense'], userUuids: [], trackLabels: ['Defense'], freeText: [] },
          responsibleFor: { allMembers: false, roles: [], tags: [], userUuids: ['user-dc'], trackLabels: [], freeText: [] },
          editableBy: { allMembers: false, roles: ['SPACE_ADMIN'], tags: [], userUuids: ['user-dc'], trackLabels: [], freeText: [] },
        }),
        attachments: [],
      },
      // Linemen: eigenes Programm bis Team-Period
      {
        id: 'slot_line_1',
        runbookId: rb1Id,
        sectionId: 'sec_indy',
        trackId: 'trk_line',
        mergeTrackIds: [],
        blockTypeSlug: 'task_table',
        title: 'OL / DL Pass-Pro & Hand-Placement',
        sortOrder: 5,
        durationMode: 'fixed_duration',
        durationMinutes: 20,
        fixedStartTime: null,
        payload: {
          table: {
            columns: ['Station', 'Fokus', 'Reps'],
            rows: [
              ['1-on-1 Pass Rush', 'Inside Counter & Anchor', '2×6'],
              ['Combo-Blocks', 'Double-Team auf Mike LB', '2×8'],
            ],
          },
          richtext: '',
        },
        rules: createDefaultRules({
          visibleFor: { allMembers: false, roles: ['SPACE_ADMIN', 'STAFF'], tags: ['Linemen'], userUuids: [], trackLabels: ['Linemen'], freeText: [] },
          responsibleFor: { allMembers: false, roles: [], tags: [], userUuids: ['user-ol'], trackLabels: [], freeText: [] },
          editableBy: { allMembers: false, roles: ['SPACE_ADMIN'], tags: [], userUuids: ['user-ol'], trackLabels: [], freeText: [] },
        }),
        attachments: [],
      },
      {
        id: 'slot_line_2',
        runbookId: rb1Id,
        sectionId: 'sec_indy',
        trackId: 'trk_line',
        mergeTrackIds: [],
        blockTypeSlug: 'standard_slot',
        title: 'Inside-Run Pod (bis Team-Period)',
        sortOrder: 6,
        durationMode: 'until_next_anchor',
        durationMinutes: null,
        fixedStartTime: null,
        payload: { richtext: 'Füllt automatisch bis zum Beginn der gemeinsamen Team-Period.' },
        rules: createDefaultRules({
          visibleFor: { allMembers: false, roles: ['SPACE_ADMIN', 'STAFF'], tags: ['Linemen'], userUuids: [], trackLabels: ['Linemen'], freeText: [] },
          responsibleFor: { allMembers: false, roles: [], tags: [], userUuids: ['user-ol'], trackLabels: [], freeText: [] },
          editableBy: { allMembers: false, roles: ['SPACE_ADMIN'], tags: [], userUuids: ['user-ol'], trackLabels: [], freeText: [] },
        }),
        attachments: [],
      },
      // Gekoppelter Treffpunkt: Offense + Defense treffen sich automatisch um 19:10!
      {
        id: 'slot_skelly',
        runbookId: rb1Id,
        sectionId: 'sec_indy',
        trackId: 'trk_off',
        mergeTrackIds: ['trk_off', 'trk_def'],
        blockTypeSlug: 'standard_slot',
        title: '7-on-7 Redzone Skelly (Offense + Defense)',
        sortOrder: 7,
        durationMode: 'fixed_duration',
        durationMinutes: 20,
        fixedStartTime: null,
        payload: {
          richtext: 'Startzeit wird automatisch aus dem Programm verhandelt (sobald Offense & Defense Indy abgeschlossen haben).',
        },
        rules: createDefaultRules({
          visibleFor: { allMembers: false, roles: ['SPACE_ADMIN', 'STAFF'], tags: ['Offense', 'Defense'], userUuids: [], trackLabels: ['Offense', 'Defense'], freeText: [] },
          responsibleFor: { allMembers: false, roles: [], tags: [], userUuids: ['user-oc', 'user-dc'], trackLabels: [], freeText: [] },
          editableBy: { allMembers: false, roles: ['SPACE_ADMIN'], tags: [], userUuids: ['user-oc', 'user-dc'], trackLabels: [], freeText: [] },
        }),
        attachments: [
          {
            id: 'att_pb_2',
            uri: 'sideline://playbook/play/play-smash-rz',
            entityType: 'play',
            pluginId: 'playbook',
            titleSnapshot: 'Playbook: Redzone Smash Concept',
            displayMode: 'chip',
          },
        ],
      },
      // Gemeinsame Team-Period (Fixzeit-Anker 19:30)
      {
        id: 'slot_team',
        runbookId: rb1Id,
        sectionId: 'sec_team',
        trackId: 'shared',
        mergeTrackIds: [],
        blockTypeSlug: 'standard_slot',
        title: '11-on-11 Team-Period (Scripted)',
        sortOrder: 8,
        durationMode: 'fixed_duration',
        durationMinutes: 30,
        fixedStartTime: '19:30',
        payload: { richtext: '12 geskriptete Redzone-Plays + 2-Minute-Situation.' },
        rules: createDefaultRules({
          visibleFor: { allMembers: true, roles: [], tags: [], userUuids: [], trackLabels: [], freeText: [] },
          responsibleFor: { allMembers: false, roles: [], tags: [], userUuids: ['user-hc'], trackLabels: [], freeText: [] },
        }),
        attachments: [],
      },
      {
        id: 'slot_cool',
        runbookId: rb1Id,
        sectionId: 'sec_team',
        trackId: 'shared',
        mergeTrackIds: [],
        blockTypeSlug: 'standard_slot',
        title: 'Cooldown, Huddle & Abbau',
        sortOrder: 9,
        durationMode: 'until_next_anchor',
        durationMinutes: null,
        fixedStartTime: null,
        payload: { richtext: 'Gemeinsames Dehnen, kurze Auswertung und Einsammeln des Equipments bis Trainingsende.' },
        rules: createDefaultRules({
          visibleFor: { allMembers: true, roles: [], tags: [], userUuids: [], trackLabels: [], freeText: [] },
          responsibleFor: { allMembers: false, roles: ['STAFF'], tags: [], userUuids: ['user-hc'], trackLabels: [], freeText: [] },
        }),
        attachments: [],
      },
    ],
    couplings: [
      {
        id: 'cpl_skelly_off',
        runbookId: rb1Id,
        targetSlotId: 'slot_skelly',
        dependsOnSlotId: 'slot_off_2',
        mode: 'after_end',
        label: 'Treffpunkt Offense',
        createdBy: 'user-hc',
      },
      {
        id: 'cpl_skelly_def',
        runbookId: rb1Id,
        targetSlotId: 'slot_skelly',
        dependsOnSlotId: 'slot_def_2',
        mode: 'after_end',
        label: 'Treffpunkt Defense',
        createdBy: 'user-dc',
      },
    ],
    createdBy: 'user-hc',
    createdAt: now,
    updatedAt: now,
  };

  // 3. Unverknüpfter Entwurf (kann im Kalender an einen Termin angedockt werden)
  const draftId = 'rb_draft_gameday';
  const draft: RunbookRecord = {
    id: draftId,
    uri: buildRunbookUri(draftId),
    scopeType: 'space',
    scopeId: 'space-herren',
    kind: 'draft',
    status: 'draft',
    title: 'Auswärtsspiel Lions @ Falcons (Entwurf)',
    subtitle: 'Vorbereitung Spieltags-Ablaufplan – bereit zum Andocken an den Spieltagstermin',
    templateCategory: 'Spieltag',
    eventUri: null,
    eventSnapshot: null,
    startTime: '11:30',
    endTime: '18:00',
    metaBlocks: [
      {
        id: createId('meta'),
        runbookId: draftId,
        blockTypeSlug: 'location_meta',
        title: 'Abfahrt & Stadion',
        sortOrder: 0,
        payload: {
          metaEntries: [
            { key: 'Busabfahrt', value: '11:30 Uhr Vereinsheim' },
            { key: 'Kickoff', value: '15:00 Uhr' },
          ],
          richtext: 'Reiseverpflegung im Bus; Trikotaschen kontrollieren.',
        },
        rules: createDefaultRules(),
        attachments: [],
      },
    ],
    sections: [
      { id: 'sec_gd_1', runbookId: draftId, title: 'Anreise & Pregame', layout: 'full', sortOrder: 0, tracks: [] },
    ],
    slots: [
      {
        id: 'slot_gd_bus',
        runbookId: draftId,
        sectionId: 'sec_gd_1',
        trackId: 'shared',
        mergeTrackIds: [],
        blockTypeSlug: 'standard_slot',
        title: 'Busfahrt & Check-In Stadion',
        sortOrder: 0,
        durationMode: 'fixed_duration',
        durationMinutes: 90,
        fixedStartTime: null,
        payload: { richtext: 'Ankunft Stadion gegen 13:00 Uhr, Kabine beziehen.' },
        rules: createDefaultRules(),
        attachments: [],
      },
      {
        id: 'slot_gd_tape',
        runbookId: draftId,
        sectionId: 'sec_gd_1',
        trackId: 'shared',
        mergeTrackIds: [],
        blockTypeSlug: 'standard_slot',
        title: 'Umziehen & Taping (bis Pregame-Warmup)',
        sortOrder: 1,
        durationMode: 'until_next_anchor',
        durationMinutes: null,
        fixedStartTime: null,
        payload: { richtext: 'Offenes Taping & individuelles Aktivieren.' },
        rules: createDefaultRules(),
        attachments: [],
      },
      {
        id: 'slot_gd_warm',
        runbookId: draftId,
        sectionId: 'sec_gd_1',
        trackId: 'shared',
        mergeTrackIds: [],
        blockTypeSlug: 'standard_slot',
        title: 'Pregame Warmup (Fixzeit)',
        sortOrder: 2,
        durationMode: 'fixed_duration',
        durationMinutes: 45,
        fixedStartTime: '14:00',
        payload: { richtext: 'Offizielles Team-Warmup auf dem Spielfeld.' },
        rules: createDefaultRules(),
        attachments: [],
      },
    ],
    couplings: [],
    createdBy: 'user-hc',
    createdAt: now,
    updatedAt: now,
  };

  // 4. Vorlage (Struktur ohne Beispieldaten)
  const tplId = 'tpl_standard_training';
  const tpl: RunbookRecord = {
    id: tplId,
    uri: buildRunbookUri(tplId),
    scopeType: 'space',
    scopeId: 'space-herren',
    kind: 'template',
    status: 'published',
    title: 'Standard-Ablauf (Vorlage)',
    subtitle: '',
    templateCategory: 'Training',
    eventUri: null,
    eventSnapshot: null,
    startTime: '18:30',
    endTime: null,
    metaBlocks: [],
    sections: [
      { id: 'tpl_sec_1', runbookId: tplId, title: 'Abschnitt 1', layout: 'full', sortOrder: 0, tracks: [] },
      {
        id: 'tpl_sec_2',
        runbookId: tplId,
        title: 'Parallele Gruppenphase',
        layout: 'parallel',
        sortOrder: 1,
        tracks: [
          { id: 'tpl_trk_a', label: 'Gruppe A', tag: null },
          { id: 'tpl_trk_b', label: 'Gruppe B', tag: null },
        ],
      },
      { id: 'tpl_sec_3', runbookId: tplId, title: 'Abschluss', layout: 'full', sortOrder: 2, tracks: [] },
    ],
    slots: [
      {
        id: 'tpl_slot_1',
        runbookId: tplId,
        sectionId: 'tpl_sec_1',
        trackId: 'shared',
        mergeTrackIds: [],
        blockTypeSlug: 'standard_slot',
        title: 'Auftakt',
        sortOrder: 0,
        durationMode: 'fixed_duration',
        durationMinutes: 15,
        fixedStartTime: null,
        payload: { richtext: '' },
        rules: createDefaultRules(),
        attachments: [],
      },
      {
        id: 'tpl_slot_2',
        runbookId: tplId,
        sectionId: 'tpl_sec_2',
        trackId: 'tpl_trk_a',
        mergeTrackIds: [],
        blockTypeSlug: 'standard_slot',
        title: 'Einheit Gruppe A',
        sortOrder: 0,
        durationMode: 'fixed_duration',
        durationMinutes: 30,
        fixedStartTime: null,
        payload: { richtext: '' },
        rules: createDefaultRules(),
        attachments: [],
      },
      {
        id: 'tpl_slot_3',
        runbookId: tplId,
        sectionId: 'tpl_sec_2',
        trackId: 'tpl_trk_b',
        mergeTrackIds: [],
        blockTypeSlug: 'standard_slot',
        title: 'Einheit Gruppe B',
        sortOrder: 0,
        durationMode: 'fixed_duration',
        durationMinutes: 30,
        fixedStartTime: null,
        payload: { richtext: '' },
        rules: createDefaultRules(),
        attachments: [],
      },
      {
        id: 'tpl_slot_4',
        runbookId: tplId,
        sectionId: 'tpl_sec_3',
        trackId: 'shared',
        mergeTrackIds: [],
        blockTypeSlug: 'standard_slot',
        title: 'Gemeinsamer Abschluss',
        sortOrder: 0,
        durationMode: 'fixed_duration',
        durationMinutes: 15,
        fixedStartTime: null,
        payload: { richtext: '' },
        rules: createDefaultRules(),
        attachments: [],
      },
    ],
    couplings: [],
    createdBy: 'user-hc',
    createdAt: now,
    updatedAt: now,
  };

  // 5. Privater Custom-Baustein von Head Coach (nur für user-hc sichtbar)
  const privateVideoStation: BlockDefinition = {
    id: 'bdef_private_video',
    slug: 'private_video_station',
    name: 'Sideline Video-Station',
    description: 'Persönlicher Baustein für Film-Aufbau & Kamera-Check vor dem Training.',
    placement: 'both',
    isBuiltin: false,
    scopeType: 'user',
    scopeId: 'user-hc',
    visual: { layout: 'checklist', accent: 'accent', icon: 'flag', highlightOnPrint: false },
    fields: [
      { id: 'f_pv_meta', kind: 'meta', label: 'Kamera-Setup' },
      { id: 'f_pv_chk', kind: 'checklist', label: 'Kamera-Checkliste' },
    ],
    defaultDurationMode: 'fixed_duration',
    defaultDurationMinutes: 10,
    defaultRules: createDefaultRules(),
    defaultPayload: {
      metaEntries: [{ key: 'Winkel', value: 'Endzone + Pressbox' }],
      checklist: [
        { id: 'chk_pv_1', text: 'SD-Karten & Akkus prüfen', checked: false },
        { id: 'chk_pv_2', text: 'Endzone-Turm ausrichten', checked: false },
      ],
    },
    createdBy: 'user-hc',
    createdAt: now,
    updatedAt: now,
  };

  // 6. Private Vorlage von Head Coach (referenziert privaten Baustein)
  const privateTplHcId = 'tpl_private_hc_walkthrough';
  const privateTplHc: RunbookRecord = {
    id: privateTplHcId,
    uri: buildRunbookUri(privateTplHcId),
    scopeType: 'user',
    scopeId: 'user-hc',
    kind: 'template',
    status: 'published',
    title: 'Walkthrough & Video-Briefing (Privat)',
    subtitle: 'Persönliche Head-Coach-Vorlage für den Abend vor dem Spieltag',
    templateCategory: 'Meeting',
    eventUri: null,
    eventSnapshot: null,
    startTime: '19:00',
    endTime: '20:00',
    metaBlocks: [
      {
        id: 'meta_pv_1',
        runbookId: privateTplHcId,
        blockTypeSlug: 'private_video_station',
        title: 'Sideline Video-Station',
        sortOrder: 0,
        payload: {
          metaEntries: [{ key: 'Winkel', value: 'Endzone + Pressbox' }],
          checklist: [
            { id: 'chk_pv_a', text: 'Beamer & Clicker testen', checked: false },
            { id: 'chk_pv_b', text: 'Redzone-Playlist laden', checked: false },
          ],
        },
        rules: createDefaultRules(),
        attachments: [],
      },
    ],
    sections: [
      { id: 'sec_pv_1', runbookId: privateTplHcId, title: 'Walkthrough', layout: 'full', sortOrder: 0, tracks: [] },
    ],
    slots: [
      {
        id: 'slot_pv_1',
        runbookId: privateTplHcId,
        sectionId: 'sec_pv_1',
        trackId: 'shared',
        mergeTrackIds: [],
        blockTypeSlug: 'standard_slot',
        title: 'Scripted Walkthrough (15 Plays)',
        sortOrder: 0,
        durationMode: 'fixed_duration',
        durationMinutes: 30,
        fixedStartTime: null,
        payload: { richtext: 'Tempo 50 %, Fokus auf Alignment und Motions.' },
        rules: createDefaultRules(),
        attachments: [],
      },
    ],
    couplings: [],
    createdBy: 'user-hc',
    createdAt: now,
    updatedAt: now,
  };

  // 7. Privater unverknüpfter Entwurf von Head Coach
  const privateDraftHcId = 'rb_private_hc_camp';
  const privateDraftHc: RunbookRecord = {
    id: privateDraftHcId,
    uri: buildRunbookUri(privateDraftHcId),
    scopeType: 'user',
    scopeId: 'user-hc',
    kind: 'draft',
    status: 'draft',
    title: 'Trainingslager Tag 1 · Entwurf (Privat)',
    subtitle: 'Vorentwurf aus meinem privaten Bereich',
    templateCategory: 'Camp',
    eventUri: null,
    eventSnapshot: null,
    startTime: '09:30',
    endTime: '12:00',
    metaBlocks: [],
    sections: [
      { id: 'sec_pc_1', runbookId: privateDraftHcId, title: 'Vormittagseinheit', layout: 'full', sortOrder: 0, tracks: [] },
    ],
    slots: [
      {
        id: 'slot_pc_1',
        runbookId: privateDraftHcId,
        sectionId: 'sec_pc_1',
        trackId: 'shared',
        mergeTrackIds: [],
        blockTypeSlug: 'standard_slot',
        title: 'Camp-Auftakt & Gruppen-Einteilung',
        sortOrder: 0,
        durationMode: 'fixed_duration',
        durationMinutes: 20,
        fixedStartTime: null,
        payload: { richtext: '' },
        rules: createDefaultRules(),
        attachments: [],
      },
    ],
    couplings: [],
    createdBy: 'user-hc',
    createdAt: now,
    updatedAt: now,
  };

  // 8. Private Vorlage von Offense Coach (darf für user-hc niemals sichtbar sein!)
  const privateTplOcId = 'tpl_private_oc_qb';
  const privateTplOc: RunbookRecord = {
    id: privateTplOcId,
    uri: buildRunbookUri(privateTplOcId),
    scopeType: 'user',
    scopeId: 'user-oc',
    kind: 'template',
    status: 'published',
    title: 'QB-School Privatvorlage (OC)',
    subtitle: 'Nur für Coach Klein sichtbar',
    templateCategory: 'Training',
    eventUri: null,
    eventSnapshot: null,
    startTime: '18:00',
    endTime: null,
    metaBlocks: [],
    sections: [
      { id: 'sec_oc_1', runbookId: privateTplOcId, title: 'QB Drills', layout: 'full', sortOrder: 0, tracks: [] },
    ],
    slots: [
      {
        id: 'slot_oc_1',
        runbookId: privateTplOcId,
        sectionId: 'sec_oc_1',
        trackId: 'shared',
        mergeTrackIds: [],
        blockTypeSlug: 'standard_slot',
        title: 'Footwork & Pocket-Movement',
        sortOrder: 0,
        durationMode: 'fixed_duration',
        durationMinutes: 25,
        fixedStartTime: null,
        payload: { richtext: '' },
        rules: createDefaultRules(),
        attachments: [],
      },
    ],
    couplings: [],
    createdBy: 'user-oc',
    createdAt: now,
    updatedAt: now,
  };

  // 9. Delegiertes Sub-Runbook (Ebene 1) für Coach Klein (user-oc) im Dienstagstraining W12
  const subOffId = 'rb_sub_offense_indy';
  const subOff: RunbookRecord = {
    id: subOffId,
    uri: buildRunbookUri(subOffId),
    scopeType: 'user',
    scopeId: 'user-oc',
    kind: 'draft',
    status: 'draft',
    title: 'Offense Indy · QB/WR Detailplan',
    subtitle: 'Delegierter Teilbereich aus Dienstagstraining · Woche 12',
    templateCategory: 'Training',
    eventUri: null,
    eventSnapshot: null,
    startTime: '18:45',
    endTime: '18:55',
    metaBlocks: [
      {
        id: 'meta_sub_off_1',
        runbookId: subOffId,
        blockTypeSlug: 'focus_scouting',
        title: 'Coaching-Keys QB/WR',
        sortOrder: 0,
        payload: {
          richtext: 'Schneller 3-Step-Drop, saubere Inside-Releases gegen Press-Coverage.',
          metaEntries: [{ key: 'Stationen', value: '2 Parallel-Drills' }],
        },
        rules: createDefaultRules(),
        attachments: [],
      },
    ],
    sections: [
      { id: 'sec_sub_off_1', runbookId: subOffId, title: 'Indy-Ablauf', layout: 'full', sortOrder: 0, tracks: [] },
    ],
    slots: [
      {
        id: 'slot_sub_off_1',
        runbookId: subOffId,
        sectionId: 'sec_sub_off_1',
        trackId: 'shared',
        mergeTrackIds: [],
        blockTypeSlug: 'standard_slot',
        title: 'Footwork & Release gegen Press',
        sortOrder: 0,
        durationMode: 'fixed_duration',
        durationMinutes: 5,
        fixedStartTime: null,
        payload: { richtext: '3x je Seite · Fokus auf Hand-Swipe und Schulter-Tiefe.' },
        rules: createDefaultRules({
          responsibleFor: { allMembers: false, roles: [], tags: [], userUuids: ['user-oc'], trackLabels: [], freeText: [] },
          editableBy: { allMembers: false, roles: [], tags: [], userUuids: ['user-oc'], trackLabels: [], freeText: [] },
        }),
        attachments: [],
      },
      {
        id: 'slot_sub_off_2',
        runbookId: subOffId,
        sectionId: 'sec_sub_off_1',
        trackId: 'shared',
        mergeTrackIds: [],
        blockTypeSlug: 'standard_slot',
        title: 'Quick-Game Timing (Slant / Flat)',
        sortOrder: 1,
        durationMode: 'fixed_duration',
        durationMinutes: 5,
        fixedStartTime: null,
        payload: { richtext: 'Ball verlässt Hand beim 3. Schritt; WR hält 5-Yard-Tiefe.' },
        rules: createDefaultRules({
          responsibleFor: { allMembers: false, roles: [], tags: [], userUuids: ['user-oc'], trackLabels: [], freeText: [] },
          editableBy: { allMembers: false, roles: [], tags: [], userUuids: ['user-oc'], trackLabels: [], freeText: [] },
        }),
        attachments: [],
      },
    ],
    couplings: [],
    createdBy: 'user-hc',
    createdAt: now,
    updatedAt: now,
    parentRunbookId: rb1Id,
    parentSlotId: 'slot_off_1',
    delegatedToUserUuid: 'user-oc',
  };

  const links: StoredRunbookLinkRow[] = [
    {
      id: 'rbl_seed_off_1',
      parent_runbook_id: rb1Id,
      parent_slot_id: 'slot_off_1',
      child_runbook_id: subOffId,
      link_mode: 'instance',
      created_by: 'user-hc',
      created_at: now,
    },
  ];

  return {
    runbooks: [
      toStoredRunbookRow(rb1),
      toStoredRunbookRow(draft),
      toStoredRunbookRow(tpl),
      toStoredRunbookRow(privateTplHc),
      toStoredRunbookRow(privateDraftHc),
      toStoredRunbookRow(privateTplOc),
      toStoredRunbookRow(subOff),
    ],
    blockDefs: [toStoredBlockDefRow(customFieldSetup), toStoredBlockDefRow(privateVideoStation)],
    links,
  };
}

/**
 * Parametrisierter In-Memory-SQL-Adapter für Tests & lokale AI-Studio-Host-Vorschau.
 * Führt die exakten Queries aus `src/server/index.ts` ohne externe DB aus.
 */
export function createInMemoryRunbookDb(seed = true): PluginDbScope {
  const initial = seed ? buildSeedData() : { runbooks: [], blockDefs: [], links: [] };
  const runbooks: StoredRunbookRow[] = [...initial.runbooks];
  const blockDefs: StoredBlockDefRow[] = [...initial.blockDefs];
  const links: StoredRunbookLinkRow[] = [...initial.links];

  return {
    schemaName: 'plugin_runbook',
    async query<T = Record<string, unknown>>(
      sql: string,
      params: unknown[] = []
    ): Promise<{ rows: T[]; rowCount: number }> {
      const q = sql.replace(/\s+/g, ' ').trim();

      // --- runbooks ---
      if (q.startsWith('SELECT * FROM runbooks WHERE scope_type = $1 AND scope_id = $2 AND event_uri = ANY($3')) {
        const [scopeType, scopeId, uris] = params as [string, string, string[]];
        const uriSet = new Set(uris);
        const rows = runbooks.filter(
          (r) => r.scope_type === scopeType && r.scope_id === scopeId && r.event_uri && uriSet.has(r.event_uri)
        );
        return { rows: rows as unknown as T[], rowCount: rows.length };
      }

      if (q.startsWith('SELECT * FROM runbooks WHERE scope_type = $1 AND scope_id = $2 AND event_uri = $3')) {
        const [scopeType, scopeId, eventUri] = params as [string, string, string];
        const rows = runbooks.filter(
          (r) => r.scope_type === scopeType && r.scope_id === scopeId && r.event_uri === eventUri
        );
        return { rows: rows as unknown as T[], rowCount: rows.length };
      }

      if (q.startsWith("SELECT * FROM runbooks WHERE scope_type = $1 AND scope_id = $2 AND kind IN ('event', 'draft')")) {
        const [scopeType, scopeId] = params as [string, string];
        const rows = runbooks
          .filter(
            (r) =>
              r.scope_type === scopeType &&
              r.scope_id === scopeId &&
              (r.kind === 'event' || r.kind === 'draft')
          )
          .sort((a, b) => b.updated_at.localeCompare(a.updated_at));
        return { rows: rows as unknown as T[], rowCount: rows.length };
      }

      if (q.startsWith('SELECT * FROM runbooks WHERE scope_type = $1 AND scope_id = $2')) {
        const [scopeType, scopeId] = params as [string, string];
        const rows = runbooks
          .filter((r) => r.scope_type === scopeType && r.scope_id === scopeId)
          .sort((a, b) => b.updated_at.localeCompare(a.updated_at));
        return { rows: rows as unknown as T[], rowCount: rows.length };
      }

      if (q.startsWith('SELECT * FROM runbooks WHERE id = ANY($1')) {
        const ids = new Set((params[0] as string[]) ?? []);
        const rows = runbooks.filter((r) => ids.has(r.id));
        return { rows: rows as unknown as T[], rowCount: rows.length };
      }

      if (q.startsWith('SELECT * FROM runbooks WHERE scope_id = ANY($1')) {
        const ids = new Set((params[0] as string[]) ?? []);
        const rows = runbooks
          .filter((r) => ids.has(r.scope_id))
          .sort((a, b) => b.updated_at.localeCompare(a.updated_at));
        return { rows: rows as unknown as T[], rowCount: rows.length };
      }

      if (q.startsWith('SELECT * FROM runbooks WHERE delegated_to_user_uuid = $1')) {
        const [uid] = params as [string];
        const rows = runbooks
          .filter((r) => r.delegated_to_user_uuid === uid)
          .sort((a, b) => b.updated_at.localeCompare(a.updated_at));
        return { rows: rows as unknown as T[], rowCount: rows.length };
      }

      if (q.startsWith('SELECT * FROM runbooks WHERE id = $1')) {
        const [id] = params as [string];
        const rows = runbooks.filter((r) => r.id === id);
        return { rows: rows as unknown as T[], rowCount: rows.length };
      }

      if (q.startsWith('INSERT INTO runbooks')) {
        const row: StoredRunbookRow = {
          id: params[0] as string,
          scope_type: params[1] as 'user' | 'space',
          scope_id: params[2] as string,
          kind: params[3] as 'event' | 'draft' | 'template',
          status: params[4] as 'draft' | 'published' | 'archived',
          title: params[5] as string,
          subtitle: params[6] as string,
          template_category: params[7] as string,
          event_uri: params[8] as string | null,
          event_snapshot_json: params[9] as string | null,
          start_time: params[10] as string,
          end_time: params[11] as string | null,
          meta_blocks_json: params[12] as string,
          sections_json: params[13] as string,
          slots_json: params[14] as string,
          couplings_json: params[15] as string,
          created_by: params[16] as string,
          created_at: params[17] as string,
          updated_at: params[18] as string,
          parent_runbook_id: (params[19] as string | null) ?? null,
          parent_slot_id: (params[20] as string | null) ?? null,
          delegated_to_user_uuid: (params[21] as string | null) ?? null,
        };
        runbooks.unshift(row);
        return { rows: [row] as unknown as T[], rowCount: 1 };
      }

      if (q.startsWith('UPDATE runbooks')) {
        const id = params[0] as string;
        const idx = runbooks.findIndex((r) => r.id === id);
        if (idx < 0) return { rows: [], rowCount: 0 };
        runbooks[idx] = {
          ...runbooks[idx],
          title: params[1] as string,
          subtitle: params[2] as string,
          kind: params[3] as 'event' | 'draft' | 'template',
          status: params[4] as 'draft' | 'published' | 'archived',
          template_category: params[5] as string,
          event_uri: params[6] as string | null,
          event_snapshot_json: params[7] as string | null,
          start_time: params[8] as string,
          end_time: params[9] as string | null,
          meta_blocks_json: params[10] as string,
          sections_json: params[11] as string,
          slots_json: params[12] as string,
          couplings_json: params[13] as string,
          updated_at: params[14] as string,
        };
        return { rows: [runbooks[idx]] as unknown as T[], rowCount: 1 };
      }

      if (q.startsWith('DELETE FROM runbooks WHERE id = $1')) {
        const [id] = params as [string];
        const idx = runbooks.findIndex((r) => r.id === id);
        if (idx >= 0) runbooks.splice(idx, 1);
        return { rows: [], rowCount: idx >= 0 ? 1 : 0 };
      }

      // --- block_definitions ---
      if (q.startsWith('SELECT * FROM block_definitions WHERE scope_type = $1 AND scope_id = $2')) {
        const [scopeType, scopeId] = params as [string, string];
        const rows = blockDefs
          .filter((b) => b.scope_type === scopeType && b.scope_id === scopeId)
          .sort((a, b) => b.updated_at.localeCompare(a.updated_at));
        return { rows: rows as unknown as T[], rowCount: rows.length };
      }

      if (q.startsWith('SELECT * FROM block_definitions WHERE id = $1')) {
        const [id] = params as [string];
        const rows = blockDefs.filter((b) => b.id === id);
        return { rows: rows as unknown as T[], rowCount: rows.length };
      }

      if (q.startsWith('INSERT INTO block_definitions')) {
        const row: StoredBlockDefRow = {
          id: params[0] as string,
          scope_type: params[1] as 'user' | 'space',
          scope_id: params[2] as string,
          slug: params[3] as string,
          name: params[4] as string,
          description: params[5] as string,
          placement: params[6] as 'meta' | 'timeline' | 'both',
          visual_json: params[7] as string,
          fields_json: params[8] as string,
          default_duration_mode: params[9] as 'fixed_duration' | 'until_next_anchor',
          default_duration_minutes: params[10] as number | null,
          default_rules_json: params[11] as string,
          default_payload_json: params[12] as string,
          created_by: params[13] as string,
          created_at: params[14] as string,
          updated_at: params[15] as string,
        };
        const existingIdx = blockDefs.findIndex(
          (b) => b.scope_type === row.scope_type && b.scope_id === row.scope_id && b.slug === row.slug
        );
        if (existingIdx >= 0) {
          blockDefs[existingIdx] = { ...row, id: blockDefs[existingIdx].id };
        } else {
          blockDefs.unshift(row);
        }
        return { rows: [row] as unknown as T[], rowCount: 1 };
      }

      if (q.startsWith('DELETE FROM block_definitions WHERE id = $1')) {
        const [id, scopeType, scopeId] = params as [string, string, string];
        const idx = blockDefs.findIndex(
          (b) => b.id === id && b.scope_type === scopeType && b.scope_id === scopeId
        );
        if (idx >= 0) blockDefs.splice(idx, 1);
        return { rows: [], rowCount: idx >= 0 ? 1 : 0 };
      }

      // --- runbook_links ---
      if (q.startsWith('SELECT * FROM runbook_links WHERE parent_runbook_id = ANY($1')) {
        const ids = new Set((params[0] as string[]) ?? []);
        const rows = links.filter((l) => ids.has(l.parent_runbook_id));
        return { rows: rows as unknown as T[], rowCount: rows.length };
      }

      if (q.startsWith('SELECT * FROM runbook_links WHERE child_runbook_id = ANY($1')) {
        const ids = new Set((params[0] as string[]) ?? []);
        const rows = links.filter((l) => ids.has(l.child_runbook_id));
        return { rows: rows as unknown as T[], rowCount: rows.length };
      }

      if (q.startsWith('SELECT * FROM runbook_links WHERE parent_runbook_id = $1')) {
        const [parentId] = params as [string];
        const rows = links.filter((l) => l.parent_runbook_id === parentId);
        return { rows: rows as unknown as T[], rowCount: rows.length };
      }

      if (q.startsWith('INSERT INTO runbook_links')) {
        const row: StoredRunbookLinkRow = {
          id: params[0] as string,
          parent_runbook_id: params[1] as string,
          parent_slot_id: params[2] as string,
          child_runbook_id: params[3] as string,
          link_mode: params[4] as 'instance' | 'linked_draft',
          created_by: params[5] as string,
          created_at: params[6] as string,
        };
        const existingIdx = links.findIndex(
          (l) => l.parent_runbook_id === row.parent_runbook_id && l.parent_slot_id === row.parent_slot_id
        );
        if (existingIdx >= 0) {
          links[existingIdx] = { ...row, id: links[existingIdx].id };
        } else {
          links.unshift(row);
        }
        return { rows: [row] as unknown as T[], rowCount: 1 };
      }

      if (q.startsWith('DELETE FROM runbook_links WHERE parent_runbook_id = $1 AND parent_slot_id = $2')) {
        const [parentId, slotId] = params as [string, string];
        const before = links.length;
        for (let i = links.length - 1; i >= 0; i -= 1) {
          if (links[i].parent_runbook_id === parentId && links[i].parent_slot_id === slotId) {
            links.splice(i, 1);
          }
        }
        return { rows: [], rowCount: before - links.length };
      }

      if (q.startsWith('DELETE FROM runbook_links WHERE parent_runbook_id = $1 OR child_runbook_id = $1')) {
        const [rbId] = params as [string];
        const before = links.length;
        for (let i = links.length - 1; i >= 0; i -= 1) {
          if (links[i].parent_runbook_id === rbId || links[i].child_runbook_id === rbId) {
            links.splice(i, 1);
          }
        }
        return { rows: [], rowCount: before - links.length };
      }

      return { rows: [], rowCount: 0 };
    },
  };
}

import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT_DIR = path.resolve(import.meta.dirname, '..');

async function loadTsModule(relPath) {
  const outFile = path.join(
    os.tmpdir(),
    `runbook_test_${path.basename(relPath, '.ts')}_${Date.now()}_${Math.random().toString(36).slice(2)}.mjs`
  );
  await build({
    entryPoints: [path.join(ROOT_DIR, relPath)],
    outfile: outFile,
    bundle: true,
    format: 'esm',
    platform: 'node',
    target: ['node22'],
  });
  const mod = await import(pathToFileURL(outFile).href);
  await fs.rm(outFile, { force: true });
  return mod;
}

test('Zwei-Pass-Zeit-Engine: Auto-Kette, Fixzeit-Anker, verhandelter Treffpunkt & until_next_anchor', async () => {
  const { computeRunbookSchedule, detectCouplingCycle } = await loadTsModule('src/domain/timing.ts');

  const runbook = {
    startTime: '18:30',
    endTime: '20:15',
    sections: [
      { id: 'sec_1', runbookId: 'rb1', title: 'Warmup', layout: 'full', sortOrder: 0, tracks: [] },
      {
        id: 'sec_2',
        runbookId: 'rb1',
        title: 'Indy',
        layout: 'parallel',
        sortOrder: 1,
        tracks: [
          { id: 'off', label: 'Offense', tag: 'Offense' },
          { id: 'def', label: 'Defense', tag: 'Defense' },
          { id: 'line', label: 'Linemen', tag: 'Linemen' },
        ],
      },
      { id: 'sec_3', runbookId: 'rb1', title: 'Team', layout: 'full', sortOrder: 2, tracks: [] },
    ],
    slots: [
      {
        id: 'warm',
        runbookId: 'rb1',
        sectionId: 'sec_1',
        trackId: 'shared',
        mergeTrackIds: [],
        blockTypeSlug: 'standard_slot',
        title: 'Warmup',
        sortOrder: 0,
        durationMode: 'fixed_duration',
        durationMinutes: 15,
        fixedStartTime: null,
        payload: {},
        rules: {},
        attachments: [],
      },
      {
        id: 'off1',
        runbookId: 'rb1',
        sectionId: 'sec_2',
        trackId: 'off',
        mergeTrackIds: [],
        blockTypeSlug: 'standard_slot',
        title: 'Offense 1',
        sortOrder: 1,
        durationMode: 'fixed_duration',
        durationMinutes: 25,
        fixedStartTime: null,
        payload: {},
        rules: {},
        attachments: [],
      },
      {
        id: 'def1',
        runbookId: 'rb1',
        sectionId: 'sec_2',
        trackId: 'def',
        mergeTrackIds: [],
        blockTypeSlug: 'standard_slot',
        title: 'Defense 1',
        sortOrder: 2,
        durationMode: 'fixed_duration',
        durationMinutes: 15,
        fixedStartTime: null,
        payload: {},
        rules: {},
        attachments: [],
      },
      {
        id: 'def2_flex',
        runbookId: 'rb1',
        sectionId: 'sec_2',
        trackId: 'def',
        mergeTrackIds: [],
        blockTypeSlug: 'standard_slot',
        title: 'Defense Flex bis Treffpunkt',
        sortOrder: 3,
        durationMode: 'until_next_anchor',
        durationMinutes: null,
        fixedStartTime: null,
        payload: {},
        rules: {},
        attachments: [],
      },
      {
        id: 'skelly',
        runbookId: 'rb1',
        sectionId: 'sec_2',
        trackId: 'off',
        mergeTrackIds: ['off', 'def'],
        blockTypeSlug: 'standard_slot',
        title: '7-on-7 Skelly',
        sortOrder: 4,
        durationMode: 'fixed_duration',
        durationMinutes: 20,
        fixedStartTime: null,
        payload: {},
        rules: {},
        attachments: [],
      },
      {
        id: 'line1',
        runbookId: 'rb1',
        sectionId: 'sec_2',
        trackId: 'line',
        mergeTrackIds: [],
        blockTypeSlug: 'standard_slot',
        title: 'Linemen Flex bis Team',
        sortOrder: 5,
        durationMode: 'until_next_anchor',
        durationMinutes: null,
        fixedStartTime: null,
        payload: {},
        rules: {},
        attachments: [],
      },
      {
        id: 'team_fix',
        runbookId: 'rb1',
        sectionId: 'sec_3',
        trackId: 'shared',
        mergeTrackIds: [],
        blockTypeSlug: 'standard_slot',
        title: 'Team Period (Fix)',
        sortOrder: 6,
        durationMode: 'fixed_duration',
        durationMinutes: 25,
        fixedStartTime: '19:30',
        payload: {},
        rules: {},
        attachments: [],
      },
      {
        id: 'cool_flex',
        runbookId: 'rb1',
        sectionId: 'sec_3',
        trackId: 'shared',
        mergeTrackIds: [],
        blockTypeSlug: 'standard_slot',
        title: 'Cooldown bis Ende',
        sortOrder: 7,
        durationMode: 'until_next_anchor',
        durationMinutes: null,
        fixedStartTime: null,
        payload: {},
        rules: {},
        attachments: [],
      },
    ],
    couplings: [
      { id: 'c1', runbookId: 'rb1', targetSlotId: 'skelly', dependsOnSlotId: 'off1', mode: 'after_end', createdBy: 'u1' },
      { id: 'c2', runbookId: 'rb1', targetSlotId: 'skelly', dependsOnSlotId: 'def2_flex', mode: 'after_end', createdBy: 'u2' },
    ],
  };

  const sched = computeRunbookSchedule(runbook);

  assert.equal(sched.hasCycle, false);
  assert.equal(sched.hasOverlap, false);
  assert.equal(sched.bySlotId.warm.startLabel, '18:30');
  assert.equal(sched.bySlotId.warm.endLabel, '18:45');
  assert.equal(sched.bySlotId.off1.startLabel, '18:45');
  assert.equal(sched.bySlotId.off1.endLabel, '19:10');
  // Defense 1 endet 19:00 -> Defense Flex füllt automatisch bis zum verhandelten 7-on-7 Start 19:10!
  assert.equal(sched.bySlotId.def2_flex.startLabel, '19:00');
  assert.equal(sched.bySlotId.def2_flex.endLabel, '19:10');
  assert.equal(sched.bySlotId.def2_flex.effectiveDurationMinutes, 10);
  // Verhandelter Treffpunkt startet exakt um 19:10 ohne Fixzeit
  assert.equal(sched.bySlotId.skelly.startLabel, '19:10');
  assert.equal(sched.bySlotId.skelly.endLabel, '19:30');
  assert.equal(sched.bySlotId.skelly.isNegotiated, true);
  // Linemen Flex füllt automatisch von 18:45 bis Fixzeit-Anker Team Period 19:30 (45 Min)
  assert.equal(sched.bySlotId.line1.startLabel, '18:45');
  assert.equal(sched.bySlotId.line1.endLabel, '19:30');
  assert.equal(sched.bySlotId.line1.effectiveDurationMinutes, 45);
  // Team Fixzeit-Anker 19:30 - 19:55 -> Cooldown Flex füllt bis Runbook-Ende 20:15 (20 Min)
  assert.equal(sched.bySlotId.team_fix.startLabel, '19:30');
  assert.equal(sched.bySlotId.team_fix.endLabel, '19:55');
  assert.equal(sched.bySlotId.cool_flex.startLabel, '19:55');
  assert.equal(sched.bySlotId.cool_flex.endLabel, '20:15');
  assert.equal(sched.bySlotId.cool_flex.effectiveDurationMinutes, 20);

  // Zykluserkennung muss Ring-Koppelung blockieren (off1 -> skelly -> off1)
  const cycle = detectCouplingCycle(runbook.sections, runbook.slots, runbook.couplings, {
    targetSlotId: 'off1',
    dependsOnSlotId: 'skelly',
    mode: 'after_end',
  });
  assert.equal(cycle.hasCycle, true);
});

test('Zwei-Pass-Zeit-Engine erkennt Fixzeit-Überlappungen präzise', async () => {
  const { computeRunbookSchedule } = await loadTsModule('src/domain/timing.ts');
  const sched = computeRunbookSchedule({
    startTime: '18:00',
    endTime: null,
    sections: [{ id: 's1', runbookId: 'r', title: 'A', layout: 'full', sortOrder: 0, tracks: [] }],
    slots: [
      {
        id: 'a',
        runbookId: 'r',
        sectionId: 's1',
        trackId: 'shared',
        mergeTrackIds: [],
        blockTypeSlug: 'standard_slot',
        title: 'Langer Block',
        sortOrder: 0,
        durationMode: 'fixed_duration',
        durationMinutes: 45,
        fixedStartTime: null,
        payload: {},
        rules: {},
        attachments: [],
      },
      {
        id: 'b',
        runbookId: 'r',
        sectionId: 's1',
        trackId: 'shared',
        mergeTrackIds: [],
        blockTypeSlug: 'standard_slot',
        title: 'Fixzeit 18:30',
        sortOrder: 1,
        durationMode: 'fixed_duration',
        durationMinutes: 15,
        fixedStartTime: '18:30',
        payload: {},
        rules: {},
        attachments: [],
      },
    ],
    couplings: [],
  });
  assert.equal(sched.hasOverlap, true);
  assert.equal(sched.bySlotId.b.startLabel, '18:30');
  assert.equal(sched.bySlotId.b.overlapMinutes, 15);
  assert.ok(sched.bySlotId.b.overlapWarning?.includes('+15 Min'));
});

test('Import/Export-Roundtrip für Custom-Block, Runbook & pdfme-Profile', async () => {
  const {
    buildBlockExportEnvelope,
    buildRunbookExportEnvelope,
    parseImportJson,
    buildPdfmeInputs,
    exportRunbookToMarkdown,
  } = await loadTsModule('src/domain/importExport.ts');
  const { createDefaultRules } = await loadTsModule('src/domain/blocks.ts');

  const customDef = {
    id: 'b1',
    slug: 'kabinen_check',
    name: 'Kabinen-Check',
    description: 'Sauberkeit nach dem Spiel',
    placement: 'meta',
    isBuiltin: false,
    scopeType: 'space',
    scopeId: 'sp1',
    visual: { layout: 'checklist', accent: 'success', icon: 'list-checks', highlightOnPrint: true },
    fields: [{ id: 'f1', kind: 'checklist', label: 'Punkte' }],
    defaultDurationMode: 'fixed_duration',
    defaultDurationMinutes: 10,
    defaultRules: createDefaultRules(),
    defaultPayload: { checklist: [{ id: 'c1', text: 'Müll entsorgen', checked: false }] },
    createdBy: 'u1',
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
  };

  // Block-Roundtrip
  const blockJson = JSON.stringify(buildBlockExportEnvelope(customDef));
  const parsedBlock = parseImportJson(blockJson);
  assert.equal(parsedBlock.kind, 'block');
  assert.equal(parsedBlock.data.blockDefinition.slug, 'kabinen_check');

  // Runbook-Roundtrip (inkl. eingebetteter Custom-Block-Definition)
  const runbook = {
    id: 'rb_test',
    uri: 'sideline://runbook/plan/rb_test',
    scopeType: 'space',
    scopeId: 'sp1',
    kind: 'event',
    status: 'published',
    title: 'Test-Spieltag',
    subtitle: 'Auswärts',
    templateCategory: 'Spieltag',
    eventUri: 'sideline://calendar/event/evt-1',
    eventSnapshot: null,
    startTime: '14:00',
    endTime: '16:00',
    metaBlocks: [
      {
        id: 'm1',
        runbookId: 'rb_test',
        blockTypeSlug: 'kabinen_check',
        title: 'Kabinen-Check',
        sortOrder: 0,
        payload: customDef.defaultPayload,
        rules: createDefaultRules(),
        attachments: [],
      },
    ],
    sections: [{ id: 'sec1', runbookId: 'rb_test', title: 'Phase 1', layout: 'full', sortOrder: 0, tracks: [] }],
    slots: [
      {
        id: 'sl1',
        runbookId: 'rb_test',
        sectionId: 'sec1',
        trackId: 'shared',
        mergeTrackIds: [],
        blockTypeSlug: 'standard_slot',
        title: 'Warmup',
        sortOrder: 0,
        durationMode: 'fixed_duration',
        durationMinutes: 20,
        fixedStartTime: null,
        payload: { richtext: 'Aufwärmen' },
        rules: createDefaultRules(),
        attachments: [],
      },
    ],
    couplings: [],
    createdBy: 'u1',
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
  };

  const rbEnvelope = buildRunbookExportEnvelope(runbook, [customDef]);
  assert.equal(rbEnvelope.blockDefinitions.length, 1);
  const parsedRb = parseImportJson(JSON.stringify(rbEnvelope));
  assert.equal(parsedRb.kind, 'runbook');
  assert.equal(parsedRb.data.runbook.title, 'Test-Spieltag');
  assert.equal(parsedRb.data.blockDefinitions.length, 1);

  const md = exportRunbookToMarkdown(runbook);
  assert.ok(md.includes('# Test-Spieltag'));
  assert.ok(md.includes('14:00 – 14:20'));

  const pdfMaster = buildPdfmeInputs(runbook, 'master', { spaceName: 'Lions' });
  assert.equal(pdfMaster.spaceName, 'Lions');
  assert.equal(Array.isArray(pdfMaster.timelineTable), true);
  assert.equal(pdfMaster.timelineTable.length, 1);
});

test('Ebenen-Export: Markdown, pdfme und JSON respektieren overview, depth_1, all und custom präzise', async () => {
  const {
    exportHierarchyToMarkdown,
    buildHierarchyPdfmeInputs,
    buildHierarchyExportEnvelope,
  } = await loadTsModule('src/domain/importExport.ts');
  const { createDefaultRules } = await loadTsModule('src/domain/blocks.ts');

  const mkRb = (id, title, slotTitle) => ({
    id,
    uri: `sideline://runbook/plan/${id}`,
    scopeType: 'space',
    scopeId: 'sp1',
    kind: 'draft',
    status: 'published',
    title,
    subtitle: '',
    templateCategory: 'Training',
    eventUri: null,
    eventSnapshot: null,
    startTime: '18:30',
    endTime: null,
    metaBlocks: [],
    sections: [{ id: `sec_${id}`, runbookId: id, title: 'Phase', layout: 'full', sortOrder: 0, tracks: [] }],
    slots: [
      {
        id: `sl_${id}`,
        runbookId: id,
        sectionId: `sec_${id}`,
        trackId: 'shared',
        mergeTrackIds: [],
        blockTypeSlug: 'standard_slot',
        title: slotTitle,
        sortOrder: 0,
        durationMode: 'fixed_duration',
        durationMinutes: 10,
        fixedStartTime: null,
        payload: { richtext: `Details für ${slotTitle}` },
        rules: createDefaultRules(),
        attachments: [],
      },
    ],
    couplings: [],
    createdBy: 'u1',
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
  });

  const tree = {
    runbook: mkRb('root', 'Haupttraining', 'Indy Slot'),
    depth: 0,
    parentSlotId: null,
    parentSlotTitle: null,
    linkMode: null,
    budgetMinutes: null,
    plannedMinutes: 10,
    overBudgetMinutes: 0,
    children: [
      {
        runbook: mkRb('sub_off', 'Offense Indy', 'WR Route Tree'),
        depth: 1,
        parentSlotId: 'sl_root',
        parentSlotTitle: 'Indy Slot',
        linkMode: 'instance',
        budgetMinutes: 10,
        plannedMinutes: 10,
        overBudgetMinutes: 0,
        children: [
          {
            runbook: mkRb('sub_station', 'WR Release Station', '3-Step Release'),
            depth: 2,
            parentSlotId: 'sl_sub_off',
            parentSlotTitle: 'WR Route Tree',
            linkMode: 'instance',
            budgetMinutes: 10,
            plannedMinutes: 10,
            overBudgetMinutes: 0,
            children: [],
          },
        ],
      },
    ],
  };

  // 1. Nur Übersicht (Ebene 0)
  const mdOverview = exportHierarchyToMarkdown(tree, { preset: 'overview', includedRunbookIds: [] });
  assert.ok(mdOverview.includes('# Haupttraining'));
  assert.equal(mdOverview.includes('Offense Indy'), false);
  assert.equal(mdOverview.includes('WR Release Station'), false);

  // 2. Ebene 0 + 1
  const mdDepth1 = exportHierarchyToMarkdown(tree, { preset: 'depth1', includedRunbookIds: [] });
  assert.ok(mdDepth1.includes('Detail-Runbook (Ebene 1): Offense Indy'));
  assert.equal(mdDepth1.includes('WR Release Station'), false);

  // 3. Alle Ebenen komplett
  const mdAll = exportHierarchyToMarkdown(tree, { preset: 'all', includedRunbookIds: [] });
  assert.ok(mdAll.includes('Detail-Runbook (Ebene 1): Offense Indy'));
  assert.ok(mdAll.includes('Detail-Runbook (Ebene 2): WR Release Station'));

  // 4. Individuell (nur Ebene-2-Station selektiert)
  const pdfCustom = buildHierarchyPdfmeInputs(tree, 'master', {
    preset: 'custom',
    includedRunbookIds: ['sub_station'],
  });
  assert.equal(pdfCustom.timelineTable.length, 2);
  assert.ok(pdfCustom.timelineTable[1][2].includes('E2 · WR Release Station'));

  // 5. JSON-Hierarchie-Export enthält ausgewählte Unter-Runbooks
  const jsonAll = buildHierarchyExportEnvelope(tree, [], { preset: 'all', includedRunbookIds: [] });
  assert.equal(jsonAll.subRunbooks?.length, 2);
});


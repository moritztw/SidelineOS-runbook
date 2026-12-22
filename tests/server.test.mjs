import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT_DIR = path.resolve(import.meta.dirname, '..');

async function loadBundledServerAndDb() {
  const srvOut = path.join(os.tmpdir(), `runbook_srv_${Date.now()}.mjs`);
  const dbOut = path.join(os.tmpdir(), `runbook_db_${Date.now()}.mjs`);
  await Promise.all([
    build({
      entryPoints: [path.join(ROOT_DIR, 'src/server/index.ts')],
      outfile: srvOut,
      bundle: true,
      format: 'esm',
      platform: 'node',
      target: ['node22'],
      external: ['node:*'],
    }),
    build({
      entryPoints: [path.join(ROOT_DIR, 'src/preview/inMemoryDb.ts')],
      outfile: dbOut,
      bundle: true,
      format: 'esm',
      platform: 'node',
      target: ['node22'],
      external: ['node:*'],
    }),
  ]);
  const [{ backendPlugin }, { createInMemoryRunbookDb }] = await Promise.all([
    import(pathToFileURL(srvOut).href),
    import(pathToFileURL(dbOut).href),
  ]);
  await Promise.all([fs.rm(srvOut, { force: true }), fs.rm(dbOut, { force: true })]);
  return { backendPlugin, createInMemoryRunbookDb };
}

function makeCtx(db, overrides = {}) {
  return {
    pluginId: 'runbook',
    activeScope: { type: 'space', spaceId: 'space-herren' },
    space: {
      id: 'space-herren',
      slug: 'lions-herren',
      name: 'Lions Herren I',
      kind: 'team',
      status: 'ACTIVE',
      depth: 1,
    },
    spaceBreadcrumbs: [],
    effectiveRole: 'SPACE_ADMIN',
    isReadOnly: false,
    lockInfo: null,
    user: {
      uuid: 'user-hc',
      benutzername: 'hc',
      vollerName: 'Coach Weber',
      email: 'hc@lions.example',
      status: 'ACTIVE',
      preferredLocale: 'de',
    },
    userTags: ['Offense', 'Defense'],
    memberSpaces: [
      {
        spaceId: 'space-herren',
        parentSpaceId: null,
        rootSpaceId: 'space-herren',
        depth: 1,
        slug: 'lions-herren',
        name: 'Lions Herren I',
        kind: 'team',
        accentColor: '#1e3a8a',
        status: 'ACTIVE',
        effectiveRole: 'SPACE_ADMIN',
        inheritedFromAncestor: false,
        tags: ['Offense', 'Defense'],
      },
    ],
    db,
    ...overrides,
  };
}

test('Backend RBAC: Verborgene Staff-Blöcke verlassen für MEMBER niemals den Server (Zero-Leak)', async () => {
  const { backendPlugin, createInMemoryRunbookDb } = await loadBundledServerAndDb();
  const db = createInMemoryRunbookDb(true);

  const memberCtx = makeCtx(db, {
    effectiveRole: 'MEMBER',
    user: {
      uuid: 'user-player',
      benutzername: 'player',
      vollerName: 'Lukas Meyer',
      email: 'player@lions.example',
      status: 'ACTIVE',
      preferredLocale: 'de',
    },
    userTags: ['Offense'],
  });

  const res = await backendPlugin.handleRequest(
    { method: 'GET', path: '/runbooks/rb_training_w12', query: {}, headers: {} },
    memberCtx
  );
  assert.equal(res.status, 200);
  const rb = res.body.runbook;
  // Staff-Checkliste (`meta_eq_1`) darf für Spieler nicht enthalten sein
  assert.equal(rb.metaBlocks.some((m) => m.id === 'meta_eq_1'), false);
  // Defense-Slots dürfen für Offense-Spieler nicht enthalten sein
  assert.equal(rb.slots.some((s) => s.id === 'slot_def_1'), false);
  // Offense-Slots & gemeinsame Phasen sind sichtbar
  assert.equal(rb.slots.some((s) => s.id === 'slot_off_1'), true);
  assert.equal(rb.slots.some((s) => s.id === 'slot_warm'), true);
});

test('Backend Delegierte Rechte: Co-Trainer bearbeitet eigenen Slot, fremder Slot liefert 403', async () => {
  const { backendPlugin, createInMemoryRunbookDb } = await loadBundledServerAndDb();
  const db = createInMemoryRunbookDb(true);

  // Mitglied mit delegiertem Schreibrecht auf slot_off_1 (ohne STAFF/ADMIN-Rolle)
  const delegatedCtx = makeCtx(db, {
    effectiveRole: 'MEMBER',
    user: {
      uuid: 'user-oc',
      benutzername: 'oc',
      vollerName: 'Coach Klein',
      email: 'oc@lions.example',
      status: 'ACTIVE',
      preferredLocale: 'de',
    },
    userTags: ['Offense'],
  });

  const okRes = await backendPlugin.handleRequest(
    {
      method: 'PATCH',
      path: '/runbooks/rb_training_w12/slots/slot_off_1',
      query: {},
      headers: {},
      body: { durationMinutes: 12 },
    },
    delegatedCtx
  );
  assert.equal(okRes.status, 200);

  const deniedRes = await backendPlugin.handleRequest(
    {
      method: 'PATCH',
      path: '/runbooks/rb_training_w12/slots/slot_def_1',
      query: {},
      headers: {},
      body: { durationMinutes: 99 },
    },
    delegatedCtx
  );
  assert.equal(deniedRes.status, 403);
});

test('Backend Read-Only-Guard (409 ARCHIVED, 423 LOCKED) & Koppelungs-Zyklusschutz (400)', async () => {
  const { backendPlugin, createInMemoryRunbookDb } = await loadBundledServerAndDb();
  const db = createInMemoryRunbookDb(true);

  const archivedCtx = makeCtx(db, {
    isReadOnly: true,
    space: { id: 'space-herren', slug: 'lions', name: 'Lions', kind: 'team', status: 'ARCHIVED', depth: 1 },
  });
  const archRes = await backendPlugin.handleRequest(
    { method: 'POST', path: '/runbooks', query: {}, headers: {}, body: { title: 'Test' } },
    archivedCtx
  );
  assert.equal(archRes.status, 409);

  const lockedCtx = makeCtx(db, {
    isReadOnly: true,
    space: { id: 'space-herren', slug: 'lions', name: 'Lions', kind: 'team', status: 'LOCKED', depth: 1 },
  });
  const lockRes = await backendPlugin.handleRequest(
    { method: 'POST', path: '/runbooks', query: {}, headers: {}, body: { title: 'Test' } },
    lockedCtx
  );
  assert.equal(lockRes.status, 423);

  // Zyklische Koppelung blockieren (slot_off_2 -> slot_skelly existiert bereits; umgekehrt muss 400 liefern)
  const hcCtx = makeCtx(db);
  const cycRes = await backendPlugin.handleRequest(
    {
      method: 'POST',
      path: '/runbooks/rb_training_w12/couplings',
      query: {},
      headers: {},
      body: { targetSlotId: 'slot_off_2', dependsOnSlotId: 'slot_skelly', mode: 'after_end' },
    },
    hcCtx
  );
  assert.equal(cycRes.status, 400);
  assert.equal(cycRes.body.code, 'COUPLING_CYCLE');
});

test('Backend Entity-Hooks: searchEntities, listPickableEntities & resolveEntities Zero-Leak', async () => {
  const { backendPlugin, createInMemoryRunbookDb } = await loadBundledServerAndDb();
  const db = createInMemoryRunbookDb(true);
  const ctx = makeCtx(db);

  // Entfernte Kalender-Slot-Routen müssen 404 liefern
  const removedSummaryRes = await backendPlugin.handleRequest(
    { method: 'POST', path: '/entities/summary', query: {}, headers: {}, body: { eventUris: [] } },
    ctx
  );
  assert.equal(removedSummaryRes.status, 404);

  const searchHits = await backendPlugin.searchEntities('Redzone', ctx);
  assert.ok(searchHits.length >= 1);
  assert.equal(searchHits[0].uri, 'sideline://runbook/plan/rb_training_w12');

  const pickable = await backendPlugin.listPickableEntities({ limit: 10 }, ctx);
  assert.ok(pickable.some((item) => item.id === 'rb_training_w12'));

  const resolved = await backendPlugin.resolveEntities(
    {
      requests: [
        { uri: 'sideline://runbook/preset/next-runbook', entityType: 'preset', id: 'next-runbook' },
        { uri: 'sideline://runbook/plan/fremd_id_999', entityType: 'plan', id: 'fremd_id_999' },
      ],
    },
    ctx
  );
  assert.equal(resolved[0].accessible, true);
  assert.ok(resolved[0].summaryFields.some((f) => f.label === 'Checkliste'));
  assert.equal(resolved[1].accessible, false);
  assert.equal(resolved[1].unavailableReason, 'FORBIDDEN');
  assert.equal(resolved[1].title, 'Geschützter Inhalt');
});

test('Backend Private Bibliothek im Space: Strikte Ersteller-Isolation & automatisches Mitkopieren eigener Bausteine', async () => {
  const { backendPlugin, createInMemoryRunbookDb } = await loadBundledServerAndDb();
  const db = createInMemoryRunbookDb(true);
  const hcCtx = makeCtx(db);

  // 1. Bootstrap im Space liefert nur eigene private Vorlagen/Entwürfe/Bausteine (user-hc), niemals user-oc
  const bootHc = await backendPlugin.handleRequest(
    { method: 'GET', path: '/bootstrap', query: {}, headers: {} },
    hcCtx
  );
  assert.equal(bootHc.status, 200);
  const pl = bootHc.body.personalLibrary;
  assert.ok(pl.templates.some((t) => t.id === 'tpl_private_hc_walkthrough'));
  assert.equal(pl.templates.some((t) => t.id === 'tpl_private_oc_qb'), false);
  assert.ok(pl.drafts.some((d) => d.id === 'rb_private_hc_camp'));
  assert.ok(pl.blockDefinitions.some((b) => b.slug === 'private_video_station'));

  // 2. Runbook im Space aus eigener privater Vorlage anlegen -> privater Baustein wird automatisch in den Space kopiert
  const createdFromPriv = await backendPlugin.handleRequest(
    {
      method: 'POST',
      path: '/runbooks',
      query: {},
      headers: {},
      body: { kind: 'draft', templateId: 'tpl_private_hc_walkthrough', title: 'Freitag Walkthrough' },
    },
    hcCtx
  );
  assert.equal(createdFromPriv.status, 201);
  assert.equal(createdFromPriv.body.runbook.scopeType, 'space');
  assert.equal(createdFromPriv.body.runbook.scopeId, 'space-herren');
  assert.equal(createdFromPriv.body.runbook.metaBlocks[0].blockTypeSlug, 'private_video_station');

  const bootAfter = await backendPlugin.handleRequest(
    { method: 'GET', path: '/bootstrap', query: {}, headers: {} },
    hcCtx
  );
  assert.ok(
    bootAfter.body.blockDefinitions.some((b) => b.slug === 'private_video_station'),
    'Referenzierter privater Baustein muss im Space mitkopiert worden sein'
  );

  // 3. Fremde private Vorlage (user-oc) darf von user-hc nicht verwendet werden -> 404
  const foreignUse = await backendPlugin.handleRequest(
    {
      method: 'POST',
      path: '/runbooks',
      query: {},
      headers: {},
      body: { kind: 'draft', templateId: 'tpl_private_oc_qb' },
    },
    hcCtx
  );
  assert.equal(foreignUse.status, 404);
});

test('Backend Transfer Privat ↔ Space: Rollen-/Status-Guards, eigenständige Kopie & Zero-Leak bei Space → Privat', async () => {
  const { backendPlugin, createInMemoryRunbookDb } = await loadBundledServerAndDb();
  const db = createInMemoryRunbookDb(true);

  const hcPersonalCtx = makeCtx(db, {
    activeScope: { type: 'user', id: 'user-hc' },
    space: null,
    effectiveRole: null,
  });

  // 1. Privat → Space als Admin (über memberSpaces): eigenständige Kopie + Baustein mitkopiert
  const pubRes = await backendPlugin.handleRequest(
    {
      method: 'POST',
      path: '/transfer',
      query: {},
      headers: {},
      body: {
        itemType: 'runbook',
        sourceId: 'tpl_private_hc_walkthrough',
        targetScopeType: 'space',
        targetScopeId: 'space-herren',
      },
    },
    hcPersonalCtx
  );
  assert.equal(pubRes.status, 201);
  assert.equal(pubRes.body.runbook.scopeType, 'space');
  assert.equal(pubRes.body.runbook.scopeId, 'space-herren');
  assert.notEqual(pubRes.body.runbook.id, 'tpl_private_hc_walkthrough');
  assert.equal(pubRes.body.copiedBlockDefinitions.length, 1);

  // Original im Privatbereich existiert unverändert weiter
  const origRes = await backendPlugin.handleRequest(
    { method: 'GET', path: '/runbooks/tpl_private_hc_walkthrough', query: {}, headers: {} },
    hcPersonalCtx
  );
  assert.equal(origRes.status, 200);

  // 2. Privat → Space als MEMBER -> 403
  const ocAsMemberCtx = makeCtx(db, {
    activeScope: { type: 'user', id: 'user-oc' },
    space: null,
    effectiveRole: null,
    user: {
      uuid: 'user-oc',
      benutzername: 'oc',
      vollerName: 'Coach Klein',
      email: 'oc@lions.example',
      status: 'ACTIVE',
      preferredLocale: 'de',
    },
    memberSpaces: [
      {
        spaceId: 'space-herren',
        parentSpaceId: null,
        rootSpaceId: 'space-herren',
        depth: 1,
        slug: 'lions-herren',
        name: 'Lions Herren I',
        kind: 'team',
        accentColor: '#1e3a8a',
        status: 'ACTIVE',
        effectiveRole: 'MEMBER',
        inheritedFromAncestor: false,
        tags: ['Offense'],
      },
    ],
  });
  const deniedMember = await backendPlugin.handleRequest(
    {
      method: 'POST',
      path: '/transfer',
      query: {},
      headers: {},
      body: {
        itemType: 'runbook',
        sourceId: 'tpl_private_oc_qb',
        targetScopeType: 'space',
        targetScopeId: 'space-herren',
      },
    },
    ocAsMemberCtx
  );
  assert.equal(deniedMember.status, 403);

  // 3. Privat → Space in ARCHIVED (409) & LOCKED (423)
  const hcArchivedTargetCtx = makeCtx(db, {
    activeScope: { type: 'user', id: 'user-hc' },
    space: null,
    effectiveRole: null,
    memberSpaces: [
      {
        spaceId: 'space-herren',
        parentSpaceId: null,
        rootSpaceId: 'space-herren',
        depth: 1,
        slug: 'lions-herren',
        name: 'Lions Herren I',
        kind: 'team',
        accentColor: '#1e3a8a',
        status: 'ARCHIVED',
        effectiveRole: 'SPACE_ADMIN',
        inheritedFromAncestor: false,
        tags: [],
      },
    ],
  });
  const archTransfer = await backendPlugin.handleRequest(
    {
      method: 'POST',
      path: '/transfer',
      query: {},
      headers: {},
      body: {
        itemType: 'block_definition',
        sourceId: 'bdef_private_video',
        targetScopeType: 'space',
        targetScopeId: 'space-herren',
      },
    },
    hcArchivedTargetCtx
  );
  assert.equal(archTransfer.status, 409);

  // 4. Space → Privat für MEMBER: Zero-Leak! Verborgene Staff-/Defense-Blöcke dürfen NICHT mitkopiert werden
  // Erzeuge zuerst eine Space-Vorlage aus rb_training_w12 (enthält Staff-Block meta_eq_1 & Defense-Slot slot_def_1)
  const hcSpaceCtx = makeCtx(db);
  const tplFromRb = await backendPlugin.handleRequest(
    {
      method: 'POST',
      path: '/runbooks/rb_training_w12/save-as-template',
      query: {},
      headers: {},
      body: { title: 'Redzone Master-Vorlage' },
    },
    hcSpaceCtx
  );
  assert.equal(tplFromRb.status, 201);
  const masterTplId = tplFromRb.body.runbook.id;

  const playerSpaceCtx = makeCtx(db, {
    effectiveRole: 'MEMBER',
    user: {
      uuid: 'user-player',
      benutzername: 'player',
      vollerName: 'Lukas Meyer',
      email: 'player@lions.example',
      status: 'ACTIVE',
      preferredLocale: 'de',
    },
    userTags: ['Offense'],
    memberSpaces: [
      {
        spaceId: 'space-herren',
        parentSpaceId: null,
        rootSpaceId: 'space-herren',
        depth: 1,
        slug: 'lions-herren',
        name: 'Lions Herren I',
        kind: 'team',
        accentColor: '#1e3a8a',
        status: 'ACTIVE',
        effectiveRole: 'MEMBER',
        inheritedFromAncestor: false,
        tags: ['Offense'],
      },
    ],
  });

  const copyToPriv = await backendPlugin.handleRequest(
    {
      method: 'POST',
      path: '/transfer',
      query: {},
      headers: {},
      body: {
        itemType: 'runbook',
        sourceId: masterTplId,
        targetScopeType: 'user',
      },
    },
    playerSpaceCtx
  );
  assert.equal(copyToPriv.status, 201);
  assert.equal(copyToPriv.body.runbook.scopeType, 'user');
  assert.equal(copyToPriv.body.runbook.scopeId, 'user-player');
  // Verborgener Staff-Equipment-Block darf in der Privatkopie des Spielers nicht enthalten sein
  assert.equal(
    copyToPriv.body.runbook.metaBlocks.some((m) => m.title.includes('Equipment & Aufbau (Staff)')),
    false
  );
  // Verborgene Defense-Slots dürfen in der Privatkopie des Offense-Spielers nicht enthalten sein
  assert.equal(
    copyToPriv.body.runbook.slots.some((s) => s.title.includes('DB / LB Coverage-Drops')),
    false
  );
});

test('Backend Optionale Termin-Verknüpfung (eventUri attach/detach per PATCH)', async () => {
  const { backendPlugin, createInMemoryRunbookDb } = await loadBundledServerAndDb();
  const db = createInMemoryRunbookDb(true);
  const hcCtx = makeCtx(db);

  const attachRes = await backendPlugin.handleRequest(
    {
      method: 'PATCH',
      path: '/runbooks/rb_draft_gameday',
      query: {},
      headers: {},
      body: {
        eventUri: 'sideline://calendar/event/evt-gameday-sa',
        eventSnapshot: {
          eventUri: 'sideline://calendar/event/evt-gameday-sa',
          eventId: 'evt-gameday-sa',
          title: 'Auswärtsspiel: Lions @ Falcons',
        },
      },
    },
    hcCtx
  );
  assert.equal(attachRes.status, 200);
  assert.equal(attachRes.body.runbook.eventUri, 'sideline://calendar/event/evt-gameday-sa');

  const detachRes = await backendPlugin.handleRequest(
    {
      method: 'PATCH',
      path: '/runbooks/rb_draft_gameday',
      query: {},
      headers: {},
      body: { eventUri: null, eventSnapshot: null },
    },
    hcCtx
  );
  assert.equal(detachRes.status, 200);
  assert.equal(detachRes.body.runbook.eventUri, null);
});

test('Backend Unter-Runbooks: Delegation aus Vorlage in persönlichen Bereich & Live-Verknüpfung inkl. Budget-Überziehung', async () => {
  const { backendPlugin, createInMemoryRunbookDb } = await loadBundledServerAndDb();
  const db = createInMemoryRunbookDb(true);
  const hcSpaceCtx = makeCtx(db);

  const ocPersonalCtx = makeCtx(db, {
    activeScope: { type: 'user', id: 'user-oc' },
    space: null,
    effectiveRole: null,
    user: {
      uuid: 'user-oc',
      benutzername: 'oc',
      vollerName: 'Coach Klein',
      email: 'oc@lions.example',
      status: 'ACTIVE',
      preferredLocale: 'de',
    },
    userTags: ['Offense'],
  });

  // 1. Seed-Delegation: rb_sub_offense_indy ist bereits an slot_off_1 gekoppelt und erscheint in user-oc /me
  const ocBoot = await backendPlugin.handleRequest(
    { method: 'GET', path: '/bootstrap', query: {}, headers: {} },
    ocPersonalCtx
  );
  assert.equal(ocBoot.status, 200);
  const seededSub = ocBoot.body.runbooks.find((r) => r.id === 'rb_sub_offense_indy');
  assert.ok(seededSub, 'Delegiertes Unter-Runbook muss im persönlichen Bereich von Coach Klein auftauchen');
  assert.equal(seededSub.usedIn?.length, 1);
  assert.equal(seededSub.usedIn[0].parentRunbookId, 'rb_training_w12');
  assert.equal(seededSub.usedIn[0].budgetMinutes, 10);

  // 2. Delegation aus Vorlage auf slot_def_1 an user-dc -> neue Instanz direkt im persönlichen Bereich von user-dc
  const attachTplRes = await backendPlugin.handleRequest(
    {
      method: 'POST',
      path: '/runbooks/rb_training_w12/slots/slot_def_1/sub-runbook',
      query: {},
      headers: {},
      body: {
        source: 'template',
        templateId: 'tpl_standard_training',
        title: 'Defense Indy Detail',
        delegatedToUserUuid: 'user-dc',
      },
    },
    hcSpaceCtx
  );
  assert.equal(attachTplRes.status, 201);
  assert.equal(attachTplRes.body.linkMode, 'instance');
  assert.equal(attachTplRes.body.subRunbook.scopeType, 'user');
  assert.equal(attachTplRes.body.subRunbook.scopeId, 'user-dc');
  assert.equal(attachTplRes.body.subRunbook.delegatedToUserUuid, 'user-dc');
  assert.ok(attachTplRes.body.runbook.subRunbookSummaries?.slot_def_1);

  // 3. Live-Verknüpfung eines eigenen persönlichen Entwurfs auf slot_warm -> Änderungen spiegeln sich sofort inkl. Budget-Warnung!
  const attachDraftRes = await backendPlugin.handleRequest(
    {
      method: 'POST',
      path: '/runbooks/rb_training_w12/slots/slot_warm/sub-runbook',
      query: {},
      headers: {},
      body: {
        source: 'draft',
        draftId: 'rb_private_hc_camp',
      },
    },
    hcSpaceCtx
  );
  assert.equal(attachDraftRes.status, 201);
  assert.equal(attachDraftRes.body.linkMode, 'linked_draft');
  assert.equal(attachDraftRes.body.subRunbook.id, 'rb_private_hc_camp');

  // Bearbeite den persönlichen Entwurf in /me so, dass er das 15-Min-Budget von slot_warm überzieht (25 Min)
  const hcPersonalCtx = makeCtx(db, {
    activeScope: { type: 'user', id: 'user-hc' },
    space: null,
    effectiveRole: null,
  });
  const patchDraftRes = await backendPlugin.handleRequest(
    {
      method: 'PATCH',
      path: '/runbooks/rb_private_hc_camp/slots/slot_pc_1',
      query: {},
      headers: {},
      body: { durationMinutes: 25 },
    },
    hcPersonalCtx
  );
  assert.equal(patchDraftRes.status, 200);
  assert.equal(patchDraftRes.body.runbook.usedIn?.length, 1);

  // Eltern-Runbook zeigt die Überziehung (+10 Min) sofort live in subRunbookSummaries
  const parentAfter = await backendPlugin.handleRequest(
    { method: 'GET', path: '/runbooks/rb_training_w12', query: {}, headers: {} },
    hcSpaceCtx
  );
  assert.equal(parentAfter.status, 200);
  const warmSummary = parentAfter.body.runbook.subRunbookSummaries?.slot_warm;
  assert.equal(warmSummary.plannedMinutes, 25);
  assert.equal(warmSummary.budgetMinutes, 15);
  assert.equal(warmSummary.overBudgetMinutes, 10);
});

test('Backend Unter-Runbooks: Max-3-Ebenen-Limit, Zyklusschutz & Zero-Leak in GET /tree', async () => {
  const { backendPlugin, createInMemoryRunbookDb } = await loadBundledServerAndDb();
  const db = createInMemoryRunbookDb(true);
  const hcSpaceCtx = makeCtx(db);

  // Ebene 0 (rb_training_w12) -> Ebene 1 (rb_sub_offense_indy) -> Ebene 2 (Station) erlaubt!
  const lvl2Res = await backendPlugin.handleRequest(
    {
      method: 'POST',
      path: '/runbooks/rb_sub_offense_indy/slots/slot_sub_off_1/sub-runbook',
      query: {},
      headers: {},
      body: { source: 'blank', title: 'WR Release Station (Ebene 2)' },
    },
    hcSpaceCtx
  );
  assert.equal(lvl2Res.status, 201);
  const lvl2Id = lvl2Res.body.subRunbook.id;
  const lvl2SlotId = lvl2Res.body.subRunbook.slots[0].id;

  // Ebene 2 -> Ebene 3 muss mit 400 MAX_NESTING_DEPTH abgelehnt werden!
  const lvl3Denied = await backendPlugin.handleRequest(
    {
      method: 'POST',
      path: `/runbooks/${lvl2Id}/slots/${lvl2SlotId}/sub-runbook`,
      query: {},
      headers: {},
      body: { source: 'blank', title: 'Verbotene Ebene 3' },
    },
    hcSpaceCtx
  );
  assert.equal(lvl3Denied.status, 400);
  assert.equal(lvl3Denied.body.code, 'MAX_NESTING_DEPTH');

  // Zyklusschutz: Ebene 1 darf nicht ihren eigenen Elternplan verknüpfen -> 400 SUB_RUNBOOK_CYCLE
  const cycleDenied = await backendPlugin.handleRequest(
    {
      method: 'POST',
      path: '/runbooks/rb_sub_offense_indy/slots/slot_sub_off_2/sub-runbook',
      query: {},
      headers: {},
      body: { source: 'draft', draftId: 'rb_training_w12' },
    },
    hcSpaceCtx
  );
  assert.equal(cycleDenied.status, 400);
  assert.equal(cycleDenied.body.code, 'SUB_RUNBOOK_CYCLE');

  // Defense-Sub-Runbook anlegen und Zero-Leak in GET /tree für Offense-MEMBER prüfen
  await backendPlugin.handleRequest(
    {
      method: 'POST',
      path: '/runbooks/rb_training_w12/slots/slot_def_1/sub-runbook',
      query: {},
      headers: {},
      body: { source: 'blank', title: 'Geheime Defense-Details' },
    },
    hcSpaceCtx
  );

  const memberCtx = makeCtx(db, {
    effectiveRole: 'MEMBER',
    user: {
      uuid: 'user-player',
      benutzername: 'player',
      vollerName: 'Lukas Meyer',
      email: 'player@lions.example',
      status: 'ACTIVE',
      preferredLocale: 'de',
    },
    userTags: ['Offense'],
  });

  const treeRes = await backendPlugin.handleRequest(
    { method: 'GET', path: '/runbooks/rb_training_w12/tree', query: {}, headers: {} },
    memberCtx
  );
  assert.equal(treeRes.status, 200);
  const tree = treeRes.body.tree;
  // Offense-Unter-Runbook (Ebene 1) + Station (Ebene 2) sind sichtbar
  const offChild = tree.children.find((c) => c.runbook.id === 'rb_sub_offense_indy');
  assert.ok(offChild, 'Sichtbares Offense-Unter-Runbook muss im Baum enthalten sein');
  assert.equal(offChild.children.length, 1);
  // Verborgenes Defense-Unter-Runbook darf für Offense-MEMBER niemals im Baum erscheinen!
  assert.equal(
    tree.children.some((c) => c.runbook.title.includes('Geheime Defense-Details')),
    false
  );
});



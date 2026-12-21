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

test('Backend Entity-Hooks: Calendar Batch-Summary, searchEntities & resolveEntities Zero-Leak', async () => {
  const { backendPlugin, createInMemoryRunbookDb } = await loadBundledServerAndDb();
  const db = createInMemoryRunbookDb(true);
  const ctx = makeCtx(db);

  const batchRes = await backendPlugin.handleRequest(
    {
      method: 'POST',
      path: '/entities/summary',
      query: {},
      headers: {},
      body: {
        eventUris: [
          'sideline://calendar/event/evt-training-di',
          'sideline://calendar/event/evt-unbekannt',
        ],
      },
    },
    ctx
  );
  assert.equal(batchRes.status, 200);
  assert.equal(batchRes.body.summaries['sideline://calendar/event/evt-training-di'].hasRunbook, true);
  assert.equal(batchRes.body.summaries['sideline://calendar/event/evt-unbekannt'].hasRunbook, false);

  const searchHits = await backendPlugin.searchEntities('Redzone', ctx);
  assert.ok(searchHits.length >= 1);
  assert.equal(searchHits[0].uri, 'sideline://runbook/plan/rb_training_w12');

  const resolved = await backendPlugin.resolveEntities(
    {
      requests: [
        { uri: 'sideline://runbook/preset/next-runbook', entityType: 'next-runbook', id: 'next-runbook' },
        { uri: 'sideline://runbook/plan/fremd_id_999', entityType: 'plan', id: 'fremd_id_999' },
      ],
    },
    ctx
  );
  assert.equal(resolved[0].accessible, true);
  assert.equal(resolved[1].accessible, false);
  assert.equal(resolved[1].unavailableReason, 'FORBIDDEN');
  assert.equal(resolved[1].title, 'Geschützter Inhalt');
});

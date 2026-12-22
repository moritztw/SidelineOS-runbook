import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';

const ROOT_DIR = path.resolve(import.meta.dirname, '..');

test('Manifest-Vertrag (SDK v3.0): plugin.json vollständig & regelkonform', async () => {
  const raw = await fs.readFile(path.join(ROOT_DIR, 'plugin.json'), 'utf8');
  const manifest = JSON.parse(raw);

  assert.equal(manifest.id, 'runbook');
  assert.equal(manifest.sdkVersion, '3.0');
  assert.equal(manifest.minCoreVersion, '0.3.0');
  assert.equal(manifest.catalogCategory, 'organisation');
  assert.equal(manifest.navigation.surface, 'app');
  assert.equal(manifest.navigation.section, 'organisation');
  assert.equal(manifest.navigation.layout, 'wide');
  assert.ok(Array.isArray(manifest.navigation.sidebarGroups));
  assert.ok(manifest.navigation.sidebarGroups.length <= 3, 'Maximal 3 sidebarGroups erlaubt');
  assert.ok(manifest.permissions.includes('db:plugin-schema'));
  assert.equal(manifest.permissions.includes('ui:entity-slot'), false);
  assert.ok(manifest.permissions.includes('ui:entity-embed'));
  assert.equal(manifest.entitySlots, undefined);
  assert.equal(manifest.entities.length, 2);
  assert.equal(typeof manifest.author, 'string');

  const planEntity = manifest.entities.find((e) => e.type === 'plan');
  assert.ok(planEntity, 'Entity "plan" muss deklariert sein');
  assert.equal(planEntity.pickerEnabled, true);
  assert.deepEqual(planEntity.modes, ['chip', 'card', 'embed']);
  assert.equal(planEntity.quickCreate?.routeSegment, 'new');

  // Strikte Prüfung analog SidelineOS-core validierePluginManifestV3
  for (const ent of manifest.entities) {
    assert.match(ent.type, /^[a-z0-9][a-z0-9_-]{0,39}$/);
    if (ent.kind === 'preset') {
      assert.equal(ent.type, 'preset');
      assert.equal(typeof ent.presetId, 'string', `Preset "${ent.label}" benötigt presetId`);
      assert.match(ent.presetId, /^[a-z0-9][a-z0-9_-]{0,63}$/);
    }
  }
  assert.ok(Array.isArray(manifest.entityRoutes) && manifest.entityRoutes.length === 1);
  assert.equal(manifest.entityRoutes[0].routeTemplate, 'plan/:id');
});

test('Build- & CSS-Zero-Leak-Vertrag: dist/client.js, dist/client.css & dist/server.js', async () => {
  const [clientJs, clientCss, serverJs] = await Promise.all([
    fs.readFile(path.join(ROOT_DIR, 'dist/client.js'), 'utf8'),
    fs.readFile(path.join(ROOT_DIR, 'dist/client.css'), 'utf8'),
    fs.readFile(path.join(ROOT_DIR, 'dist/server.js'), 'utf8'),
  ]);

  // 1. Client externalisiert React, Lucide & SDK (kein gebündeltes React)
  assert.ok(clientJs.includes('from "react"') || clientJs.includes("from 'react'"));
  assert.ok(clientJs.includes('from "@sidelineos/plugin-sdk"') || clientJs.includes("from '@sidelineos/plugin-sdk'"));
  assert.equal(clientJs.includes('window.alert('), false);
  assert.equal(clientJs.includes('window.confirm('), false);
  assert.equal(clientJs.includes('window.prompt('), false);

  // 2. Server importiert @sidelineos/plugin-sdk niemals zur Laufzeit & ist direkt in Node 22 ladbar
  assert.equal(serverJs.includes('@sidelineos/plugin-sdk'), false);
  assert.ok(serverJs.includes('backendPlugin'));
  const loadedServer = await import(`file://${path.join(ROOT_DIR, 'dist/server.js')}?t=${Date.now()}`);
  const bp = loadedServer.backendPlugin ?? loadedServer.default;
  assert.equal(bp?.manifest?.id, 'runbook');
  assert.ok(Array.isArray(bp?.migrations) && bp.migrations.length >= 2);
  assert.equal(typeof bp.migrations[0].name, 'string');
  assert.equal(typeof bp.migrations[0].sql, 'string');
  assert.equal(bp.migrations[1].name, '002_sub_runbooks');

  // 3. CSS strikt auf .sl-runbook-scope isoliert, kein globales @import "tailwindcss"
  assert.equal(clientCss.includes('@import "tailwindcss"'), false);
  assert.ok(clientCss.includes('.sl-runbook-scope'));
});

test('Docs-as-Code-Standard: 4 Kapitel + Logo + README + Workflows vorhanden', async () => {
  const requiredFiles = [
    'README.md',
    'LICENSE',
    'migrations/001_init_plugin_runbook.sql',
    'migrations/002_sub_runbooks.sql',
    'docs/01-ueberblick.md',
    'docs/02-nutzer-dokumentation.md',
    'docs/03-administration.md',
    'docs/04-entwicklung.md',
    'docs/assets/sidelineos-logo.svg',
    '.github/workflows/release.yml',
    '.github/workflows/sync-docs.yml',
  ];
  for (const rel of requiredFiles) {
    await assert.doesNotReject(() => fs.access(path.join(ROOT_DIR, rel)), `Fehlende Datei: ${rel}`);
  }
});

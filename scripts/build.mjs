import { build } from 'esbuild';
import fs from 'node:fs/promises';
import path from 'node:path';

const ROOT_DIR = path.resolve(import.meta.dirname, '..');
const DIST_DIR = path.join(ROOT_DIR, 'dist');

/** Verbindliche 6 ImportMap-Externals aus SidelineOS-Core v0.3.0 (/api/v3/plugins/runtime/_shared/*). */
export const CORE_IMPORTMAP_EXTERNALS = [
  'react',
  'react/jsx-runtime',
  'react-dom',
  'react-dom/client',
  'lucide-react',
  '@sidelineos/plugin-sdk',
];

export async function runBuild() {
  await fs.mkdir(DIST_DIR, { recursive: true });

  await Promise.all([
    // 1. Frontend-Bundle (Browser ESM, alle 6 Core-Pakete externalisiert)
    build({
      entryPoints: [path.join(ROOT_DIR, 'src/client/index.tsx')],
      outfile: path.join(DIST_DIR, 'client.js'),
      bundle: true,
      format: 'esm',
      platform: 'browser',
      target: ['es2022'],
      jsx: 'automatic',
      sourcemap: false,
      minify: false,
      external: CORE_IMPORTMAP_EXTERNALS,
    }),
    // 2. Backend-Bundle (Node 22 ESM, Zero-Runtime-SDK)
    build({
      entryPoints: [path.join(ROOT_DIR, 'src/server/index.ts')],
      outfile: path.join(DIST_DIR, 'server.js'),
      bundle: true,
      format: 'esm',
      platform: 'node',
      target: ['node22'],
      sourcemap: false,
      minify: false,
      external: ['node:*'],
    }),
    // 3. Strikt isoliertes Plugin-CSS (.sl-runbook-scope, Zero-Leak)
    fs.copyFile(
      path.join(ROOT_DIR, 'src/client/styles.css'),
      path.join(DIST_DIR, 'client.css')
    ),
  ]);

  const [clientStat, cssStat, serverStat] = await Promise.all([
    fs.stat(path.join(DIST_DIR, 'client.js')),
    fs.stat(path.join(DIST_DIR, 'client.css')),
    fs.stat(path.join(DIST_DIR, 'server.js')),
  ]);

  console.log(
    `SidelineOS-Plugin-Build abgeschlossen: dist/client.js (${clientStat.size} B), dist/client.css (${cssStat.size} B), dist/server.js (${serverStat.size} B)`
  );
}

if (import.meta.url === `file://${process.argv[1]}`) {
  runBuild().catch((err) => {
    console.error('Plugin-Build fehlgeschlagen:', err);
    process.exitCode = 1;
  });
}

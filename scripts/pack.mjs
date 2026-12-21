import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import zlib from 'node:zlib';

const ROOT_DIR = path.resolve(import.meta.dirname, '..');
const RELEASE_DIR = path.join(ROOT_DIR, 'build-release');
const MAX_ARCHIVE_BYTES = 50 * 1024 * 1024;

export function erzeugeTarGzBuffer(dateien) {
  const bloecke = [];
  for (const [pfad, inhaltRoh] of Object.entries(dateien)) {
    const content = typeof inhaltRoh === 'string' ? Buffer.from(inhaltRoh, 'utf8') : inhaltRoh;
    const header = Buffer.alloc(512, 0);
    const nameBytes = Buffer.from(pfad, 'utf8');
    if (nameBytes.length > 100) {
      throw new Error(`TAR-Pfad überschreitet 100 Bytes: ${pfad}`);
    }
    nameBytes.copy(header, 0);
    Buffer.from('0000644\0', 'ascii').copy(header, 100);
    Buffer.from('0000000\0', 'ascii').copy(header, 108);
    Buffer.from('0000000\0', 'ascii').copy(header, 116);
    Buffer.from(content.length.toString(8).padStart(11, '0') + '\0', 'ascii').copy(header, 124);
    Buffer.from('00000000000\0', 'ascii').copy(header, 136);
    Buffer.from('        ', 'ascii').copy(header, 148);
    header[156] = '0'.charCodeAt(0);
    Buffer.from('ustar\0', 'ascii').copy(header, 257);
    Buffer.from('00', 'ascii').copy(header, 263);

    let checksum = 0;
    for (let i = 0; i < 512; i += 1) checksum += header[i];
    Buffer.from(checksum.toString(8).padStart(6, '0') + '\0 ', 'ascii').copy(header, 148);

    bloecke.push(header);
    if (content.length > 0) {
      bloecke.push(content);
      const rest = content.length % 512;
      if (rest !== 0) bloecke.push(Buffer.alloc(512 - rest, 0));
    }
  }
  bloecke.push(Buffer.alloc(1024, 0));
  return zlib.gzipSync(Buffer.concat(bloecke));
}

async function packPlugin() {
  const manifestPath = path.join(ROOT_DIR, 'plugin.json');
  const licensePath = path.join(ROOT_DIR, 'LICENSE');
  const distDir = path.join(ROOT_DIR, 'dist');
  const migDir = path.join(ROOT_DIR, 'migrations');

  const manifestBuf = await fs.readFile(manifestPath);
  const manifest = JSON.parse(manifestBuf.toString('utf8'));
  const bundleName = `${manifest.id}.tar.gz`;

  const dateien = {
    'plugin.json': manifestBuf,
    LICENSE: await fs.readFile(licensePath),
    'dist/client.js': await fs.readFile(path.join(distDir, 'client.js')),
    'dist/client.css': await fs.readFile(path.join(distDir, 'client.css')),
    'dist/server.js': await fs.readFile(path.join(distDir, 'server.js')),
  };

  const migFiles = (await fs.readdir(migDir)).filter((f) => f.endsWith('.sql')).sort();
  for (const mf of migFiles) {
    dateien[`migrations/${mf}`] = await fs.readFile(path.join(migDir, mf));
  }

  const tarGzBuffer = erzeugeTarGzBuffer(dateien);
  if (tarGzBuffer.length > MAX_ARCHIVE_BYTES) {
    throw new Error(`Archiv überschreitet das 50-MiB-Limit (${tarGzBuffer.length} Bytes).`);
  }

  const sha256 = crypto.createHash('sha256').update(tarGzBuffer).digest('hex');

  await fs.rm(RELEASE_DIR, { recursive: true, force: true });
  await fs.mkdir(RELEASE_DIR, { recursive: true });
  await fs.writeFile(path.join(RELEASE_DIR, bundleName), tarGzBuffer);
  await fs.writeFile(
    path.join(RELEASE_DIR, `${bundleName}.sha256`),
    `${sha256}  ${bundleName}\n`,
    'utf8'
  );
  await fs.copyFile(manifestPath, path.join(RELEASE_DIR, 'plugin.json'));

  console.log(
    `Release-Paket erstellt: build-release/${bundleName} (${tarGzBuffer.length} Bytes, sha256: ${sha256})`
  );
}

if (import.meta.url === `file://${process.argv[1]}`) {
  packPlugin().catch((err) => {
    console.error('Plugin-Packaging fehlgeschlagen:', err);
    process.exitCode = 1;
  });
}

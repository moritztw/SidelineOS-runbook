#!/usr/bin/env node
/**
 * Erzeugt produktionsreife 1440x900 Website-Screenshots (Retina 2x -> Lanczos -> WebP Q84)
 * im SidelineOS-Theme "Ashe Warm Paper (Hell)" (`ashe-warm`) gegen die lokale Vorschau.
 *
 * Aufruf:
 *   node scripts/capture-website-screenshots.mjs
 * Optionale Umgebungsvariablen:
 *   PREVIEW_URL=http://127.0.0.1:3000
 *   SCREENSHOT_SLUG=ablaufplaene
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT_DIR = path.resolve(import.meta.dirname, '..');
const OUT_DIR = path.join(ROOT_DIR, 'screenshots-website');
const PREVIEW_URL = process.env.PREVIEW_URL || 'http://127.0.0.1:3000';
const SLUG = process.env.SCREENSHOT_SLUG || 'ablaufplaene';
const VIEWPORT = { width: 1440, height: 900 };

/**
 * Exakte SidelineOS Theme-Engine-2.0-Tokens fuer "Ashe Warm Paper (Hell)" (`ashe-warm`)
 * plus Ausblendung der lokalen Sandbox-Steuerleiste und Scrollbars.
 */
const ASHE_WARM_CSS = `
@import url('https://fonts.googleapis.com/css2?family=DM+Sans:ital,opsz,wght@0,9..40,400..700;1,9..40,400..600&family=Fraunces:opsz,wght@9..144,500..700&family=IBM+Plex+Mono:wght@400;500;600&display=swap');

:root {
  color-scheme: light !important;
  --sl-color-scheme: light;
  --sl-canvas: #FAF7F2;
  --sl-bg-canvas: #FAF7F2;
  --sl-bg-topbar: #F3EDE4;
  --sl-surface: #FFFFFF;
  --sl-bg-surface: #FFFFFF;
  --sl-surface-2: #EFE8DC;
  --sl-bg-elevated: #EFE8DC;
  --sl-bg-hover: #F5EFE6;
  --sl-bg-active: #EAE1D3;
  --sl-bg-overlay: #FFFDF9;
  --sl-border: #E2D9CB;
  --sl-border-strong: #C5B9A5;
  --sl-heading: #24201C;
  --sl-text-heading: #24201C;
  --sl-text: #332E29;
  --sl-text-primary: #332E29;
  --sl-muted: #595046;
  --sl-text-muted: #595046;
  --sl-text-subtle: #62584E;
  --sl-accent: #B45309;
  --sl-accent-hover: #92400E;
  --sl-accent-contrast: #FFFFFF;
  --sl-accent-soft: #B453091F;
  --sl-ring-focus: #B45309;
  --sl-danger: #DC2626;
  --sl-danger-text: #B91C1C;
  --sl-success: #16A34A;
  --sl-success-text: #15803D;
  --sl-warning: #D97706;
  --sl-warning-text: #92400E;
  --sl-info: #2563EB;
  --sl-info-text: #1D4ED8;
  --sl-font-display: 'Fraunces', Georgia, serif;
  --sl-font-sans: 'DM Sans', system-ui, sans-serif;
  --sl-font-mono: 'IBM Plex Mono', ui-monospace, monospace;
}

html, body {
  background-color: #FAF7F2 !important;
  color: #332E29 !important;
  font-family: 'DM Sans', system-ui, sans-serif !important;
  letter-spacing: 0.005em;
  scrollbar-width: none !important;
}

html::-webkit-scrollbar,
body::-webkit-scrollbar,
*::-webkit-scrollbar {
  display: none !important;
  width: 0 !important;
  height: 0 !important;
}

/* Feines Ashe-Punktraster auf der Arbeitsflaeche */
body > #root > div {
  background-color: #FAF7F2 !important;
  background-image: radial-gradient(rgba(140, 123, 101, 0.14) 1.2px, transparent 1.2px) !important;
  background-size: 28px 28px !important;
}

/* Reine Preview-Harness-Leiste (Sandbox-Umschalter) fuer Website-Screenshots ausblenden */
body > #root > div > header {
  display: none !important;
}

/* Hauptcontainer angenehm einrahmen */
body > #root > div > main {
  padding-top: 24px !important;
  padding-bottom: 24px !important;
}

/* Serif-Display-Ueberschriften gemaess ashe-warm */
.sl-rb-display, h1, h2, h3, h4 {
  font-family: 'Fraunces', Georgia, serif !important;
  letter-spacing: -0.02em;
}

/* Browser-Textarea-Griffe fuer saubere Produkt-Screenshots ausblenden */
textarea {
  resize: none !important;
}

/* Abschnitt-Titel vollstaendig anzeigen (nicht auf Block-Titel-Inputs anwenden) */
section input[type="text"].font-semibold:not([aria-label="Block-Titel"]) {
  field-sizing: content;
  min-width: 14rem !important;
}

/* Block-Kopfzeile: Auf schmalen 3-Spalten-Karten sauber umbrechen statt Titel/Buttons zu ueberlagern */
[class*="sl-rb-accent-"] > div:first-child {
  flex-wrap: wrap !important;
  align-items: center !important;
  row-gap: 6px !important;
  column-gap: 10px !important;
}

[class*="sl-rb-accent-"] > div:first-child > div:first-child {
  flex: 1 1 220px !important;
  min-width: 0 !important;
}

[class*="sl-rb-accent-"] > div:first-child > div:last-child {
  margin-left: auto !important;
}

[class*="sl-rb-accent-"] input[aria-label="Block-Titel"] {
  width: 100% !important;
  min-width: 0 !important;
}

/* Meta-Key/Value-Zeilen innerhalb schmaler 3-Spalten-Karten einspaltig und vollstaendig lesbar halten */
[class*="sl-rb-accent-"] [class*="sm:grid-cols-2"] {
  grid-template-columns: minmax(0, 1fr) !important;
}

[class*="sl-rb-accent-"] [class*="sm:col-span-2"] {
  grid-column: span 1 / span 1 !important;
}

/* Tabellen in schmalen parallelen Track-Karten kompakt halten, damit Drill-Namen voll sichtbar sind */
[class*="sl-rb-accent-"] table th,
[class*="sl-rb-accent-"] table td {
  padding-right: 6px !important;
  font-size: 11px !important;
}

[class*="sl-rb-accent-"] table th:nth-child(1),
[class*="sl-rb-accent-"] table td:nth-child(1) {
  width: 34% !important;
}

[class*="sl-rb-accent-"] table th:nth-child(3),
[class*="sl-rb-accent-"] table td:nth-child(3) {
  width: 38px !important;
}
`;

async function loadPlaywright() {
  const candidates = [
    'playwright',
    'playwright-core',
    '/usr/local/share/bun-global/node_modules/playwright/index.mjs',
    '/usr/local/share/bun-global/node_modules/playwright-core/index.mjs',
  ];
  for (const candidate of candidates) {
    try {
      const mod = candidate.startsWith('/')
        ? await import(pathToFileURL(candidate).href)
        : await import(candidate);
      if (mod?.chromium) return mod;
      if (mod?.default?.chromium) return mod.default;
    } catch {
      // naechster Kandidat
    }
  }
  throw new Error('Playwright konnte weder lokal noch global gefunden werden.');
}

async function resolveExecutablePath() {
  const candidates = [
    process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
    '/ms-playwright/chrome-headless-shell-linux64/chrome-headless-shell',
  ].filter(Boolean);
  for (const p of candidates) {
    try {
      await fs.access(p);
      return p;
    } catch {
      // weiter
    }
  }
  return undefined;
}

async function finalizeWebp(rawPngPath, targetWebpPath) {
  execFileSync('convert', [
    rawPngPath,
    '-filter',
    'Lanczos',
    '-resize',
    `${VIEWPORT.width}x${VIEWPORT.height}!`,
    '-strip',
    '-quality',
    '84',
    '-define',
    'webp:method=6',
    targetWebpPath,
  ]);
  await fs.rm(rawPngPath, { force: true });
  const stat = await fs.stat(targetWebpPath);
  const dims = execFileSync('identify', ['-format', '%wx%h', targetWebpPath], {
    encoding: 'utf8',
  }).trim();
  return { path: targetWebpPath, bytes: stat.size, dims };
}

async function waitForFontsAndPaint(page) {
  await page.evaluate(async () => {
    await document.fonts.ready;
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  });
  await page.waitForTimeout(250);
}

/**
 * Stellt sicher, dass native <input type="time">-Felder im Headless-Container
 * im deutschen 24h-Format (18:30 / 20:15 statt 06:30 PM) gerendert werden.
 */
async function ensureGerman24hTimeDisplay(page) {
  await page.evaluate(() => {
    for (const input of Array.from(document.querySelectorAll('input[type="time"]'))) {
      const val = input.value;
      input.setAttribute('data-orig-time', val);
      input.type = 'text';
      if (val && /^\d{2}:\d{2}$/.test(val)) {
        input.value = val;
        input.style.width = '64px';
        input.style.textAlign = 'center';
      } else {
        input.value = '';
        input.placeholder = 'Fixzeit';
        input.style.width = '66px';
        input.style.textAlign = 'center';
      }
    }
  });
}

async function main() {
  await fs.mkdir(OUT_DIR, { recursive: true });
  const pw = await loadPlaywright();
  const executablePath = await resolveExecutablePath();

  const browser = await pw.chromium.launch({
    headless: true,
    ...(executablePath ? { executablePath } : {}),
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage', '--lang=de-DE'],
    env: { ...process.env, LANG: 'de_DE.UTF-8', LC_ALL: 'de_DE.UTF-8', TZ: 'Europe/Berlin' },
  });

  const results = [];
  try {
    const context = await browser.newContext({
      viewport: VIEWPORT,
      deviceScaleFactor: 2,
      locale: 'de-DE',
      timezoneId: 'Europe/Berlin',
      colorScheme: 'light',
    });
    const page = await context.newPage();

    await page.goto(PREVIEW_URL, { waitUntil: 'networkidle' });
    await page.addStyleTag({ content: ASHE_WARM_CSS });
    await page.evaluate(() => {
      document.documentElement.classList.remove('dark');
    });

    // Sicherstellen, dass Seed-Runbook geladen ist
    await page.getByText('Dienstagstraining', { exact: false }).first().waitFor({ timeout: 10000 });
    await waitForFontsAndPaint(page);

    // In das aktive Event-Runbook "Dienstagstraining · Woche 12 (Redzone)" oeffnen
    await page.getByText('Dienstagstraining', { exact: false }).first().click();
    await page.getByText('Kontext & Meta-Blöcke', { exact: false }).waitFor({ timeout: 10000 });
    await page.locator('input[value^="Indy-Perioden"]').first().waitFor({ timeout: 10000 });
    await ensureGerman24hTimeDisplay(page);
    await waitForFontsAndPaint(page);

    // Screenshot 1: Hauptansicht (Kopfzeile, Attendance, Meta-Bloecke & Beginn der Timeline)
    await page.evaluate(() => window.scrollTo(0, 0));
    await waitForFontsAndPaint(page);
    const raw1 = path.join(OUT_DIR, `._tmp_${SLUG}_1.png`);
    await page.screenshot({ path: raw1, type: 'png' });
    results.push({
      file: `${SLUG}.webp`,
      desc: 'Event-Runbook Gesamtansicht (Kopfzeile mit Attendance-Kopfzahlen, Meta-Blöcke mit Checkliste & Scouting-Video-Anhang, Einstieg in die Timeline)',
      ...(await finalizeWebp(raw1, path.join(OUT_DIR, `${SLUG}.webp`))),
    });

    // Screenshot 2: Detailansicht der parallelen Tracks, until_next_anchor & verhandelter 7-on-7 Treffpunkt
    await page.evaluate(() => {
      const inputs = Array.from(document.querySelectorAll('input'));
      const target = inputs.find((el) => el.value.startsWith('Indy-Perioden'));
      if (target) {
        const rect = target.getBoundingClientRect();
        window.scrollTo({ top: Math.max(0, window.scrollY + rect.top - 28), behavior: 'instant' });
      } else {
        window.scrollTo({ top: 1050, behavior: 'instant' });
      }
    });
    await waitForFontsAndPaint(page);
    const raw2 = path.join(OUT_DIR, `._tmp_${SLUG}_2.png`);
    await page.screenshot({ path: raw2, type: 'png' });
    results.push({
      file: `${SLUG}-2.webp`,
      desc: 'Parallele Timeline-Tracks (Offense, Defense, Linemen) mit automatischer Zeitkette, until_next_anchor, Playbook-/Drill-Anhängen und verhandeltem 7-on-7 Treffpunkt',
      ...(await finalizeWebp(raw2, path.join(OUT_DIR, `${SLUG}-2.webp`))),
    });

    // Screenshot 3: Export- & Cross-Plugin-Ansicht (pdfme Export-Dialog ueber dem aktiven Runbook)
    await page.evaluate(() => window.scrollTo(0, 0));
    await waitForFontsAndPaint(page);
    await page.getByRole('button', { name: /Import \/ Export/i }).click();
    await page.waitForTimeout(200);
    await page.getByRole('button', { name: /PDF-Export \(pdfme\)/i }).click();
    await page.getByText('Als PDF exportieren (SidelineOS pdfme)').waitFor({ timeout: 5000 });
    await page.getByRole('button', { name: /Gruppen-Plan/i }).click();
    await waitForFontsAndPaint(page);
    const raw3 = path.join(OUT_DIR, `._tmp_${SLUG}_3.png`);
    await page.screenshot({ path: raw3, type: 'png' });
    results.push({
      file: `${SLUG}-3.webp`,
      desc: 'SidelineOS pdfme Export-Dialog (Master-, Gruppen- & Kabinen-Aushang-Profile, Vorlagenauswahl, Direkt-PDF & Nachbearbeitung)',
      ...(await finalizeWebp(raw3, path.join(OUT_DIR, `${SLUG}-3.webp`))),
    });
  } finally {
    await browser.close();
  }

  for (const r of results) {
    console.log(
      `OK ${path.relative(ROOT_DIR, r.path)} | ${r.dims} | ${(r.bytes / 1024).toFixed(1)} KB | ${r.desc}`
    );
  }
}

main().catch((err) => {
  console.error('Screenshot-Aufnahme fehlgeschlagen:', err);
  process.exit(1);
});

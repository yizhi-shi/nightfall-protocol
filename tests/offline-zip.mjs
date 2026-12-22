import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { launchBrowser, attachDiagnostics, ROOT } from './helpers.mjs';

const zipPath = path.join(ROOT, 'release', 'nightfall-protocol-v2.0.0.zip');
if (!fs.existsSync(zipPath)) throw new Error(`Release ZIP missing: ${zipPath}`);
const outDir = path.join(ROOT, 'tmp', 'offline-v2');
if (path.dirname(path.dirname(outDir)) !== ROOT) throw new Error('unsafe extraction target');
fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });
execFileSync('unzip', ['-oq', zipPath, '-d', outDir], { stdio: 'inherit' });

const hash = (p) => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const repoIndex = path.join(ROOT, 'index.html');
const zipIndex = path.join(outDir, 'index.html');
if (!fs.existsSync(zipIndex)) throw new Error('index.html missing from ZIP');
if (hash(repoIndex) !== hash(zipIndex)) throw new Error('ZIP index.html differs from built index.html');

const browser = await launchBrowser();
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const diag = attachDiagnostics(page);
try {
  await page.goto(`file://${zipIndex}?quality=low`, { waitUntil: 'load' });
  await page.waitForFunction(() => document.body.dataset.state === 'menu', { timeout: 60000 });
  const menu = await page.evaluate(() => ({
    title: document.title,
    rule: document.getElementById('level-rule-title')?.textContent,
    levels: document.querySelectorAll('.level-btn').length,
  }));
  await page.click('#start-btn');
  await page.waitForFunction(() => window.__NF?.getState().state === 'playing', { timeout: 30000 });
  const state = await page.evaluate(() => window.__NF.getState().state);
  if (!menu.title.includes('夜幕协议 II') || menu.levels !== 6 || state !== 'playing') {
    throw new Error(`Unexpected offline state: ${JSON.stringify({ menu, state })}`);
  }
  const bad = diag.requests.filter((u) => !u.startsWith('file://') && !u.startsWith('data:') && !u.startsWith('blob:'));
  if (bad.length) throw new Error(`external requests from offline ZIP: ${bad.join(', ')}`);
  if (diag.errors.length) throw new Error(diag.errors.join('\n'));
  console.log('OFFLINE ZIP PASS', JSON.stringify({ zipPath, menu, state, errors: diag.errors.length }));
} finally {
  await page.close();
  await browser.close();
}

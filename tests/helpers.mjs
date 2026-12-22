import { chromium } from 'playwright-core';
import fs from 'node:fs';

export const CHROME = process.env.CHROME_PATH || '/opt/google/chrome/chrome';
export const DISPLAY = process.env.DISPLAY || ':101';
export const ROOT = process.cwd();

export async function launchBrowser() {
  const executablePath = CHROME;
  if (!fs.existsSync(executablePath) && !process.env.CHROME_PATH) {
    throw new Error(`Chrome not found at ${executablePath}. Set CHROME_PATH to a Chromium/Chrome executable.`);
  }
  return chromium.launch({
    executablePath,
    headless: process.env.HEADLESS === '1',
    env: { ...process.env, DISPLAY },
    args: [
      '--no-sandbox',
      '--disable-dev-shm-usage',
      '--ignore-gpu-blocklist',
      '--use-gl=angle',
      '--use-angle=gl',
      '--disable-background-timer-throttling',
      '--disable-renderer-backgrounding',
      '--disable-backgrounding-occluded-windows',
      '--disable-features=CalculateNativeWinOcclusion',
    ],
  });
}

export function attachDiagnostics(page) {
  const errors = [];
  const requests = [];
  page.on('pageerror', (e) => errors.push(`[pageerror] ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(`[console] ${m.text()}`);
  });
  page.on('request', (r) => requests.push(r.url()));
  return { errors, requests };
}

export async function openLevel(browser, level, { quality = 'low', viewport = { width: 1280, height: 720 } } = {}) {
  const page = await browser.newPage({ viewport, deviceScaleFactor: 1 });
  const diag = attachDiagnostics(page);
  await page.goto(`file://${ROOT}/index.html?quality=${quality}&test=1&level=${level}`, { waitUntil: 'load' });
  await page.waitForFunction(() => document.body.dataset.state === 'menu', { timeout: 60000 });
  const info = await page.evaluate(() => ({
    title: document.title,
    mechanic: window.__NF?.game?.mechanic,
    rule: document.getElementById('level-rule')?.textContent || '',
    version: document.querySelector('.build-tag')?.textContent || '',
  }));
  await page.click('#start-btn');
  await page.waitForFunction(() => window.__NF?.getState().state === 'playing', { timeout: 30000 });
  await page.bringToFront();
  await page.evaluate(() => window.__NF.setInvulnerable(true));
  return { page, diag, info };
}

export async function finishCurrentLevel(page) {
  await page.evaluate(() => window.__NF.teleport(0, -33.7, 0));
  await page.waitForFunction(() => window.__NF.getState().state === 'won', { timeout: 20000 });
  return page.evaluate(() => ({
    body: document.body.dataset.state,
    title: document.getElementById('end-title')?.textContent || '',
    status: document.getElementById('end-status')?.textContent || '',
  }));
}

export function assertNoExternalRequests(requests, assert) {
  const bad = requests.filter((u) => !u.startsWith('file://') && !u.startsWith('data:') && !u.startsWith('blob:'));
  assert.equal(bad.length, 0, `external requests: ${bad.join(', ')}`);
}

import assert from 'node:assert/strict';
import { launchBrowser, attachDiagnostics, assertNoExternalRequests, ROOT } from './helpers.mjs';

const browser = await launchBrowser();
const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
const diag = attachDiagnostics(page);
try {
  await page.goto(`file://${ROOT}/index.html?quality=low`, { waitUntil: 'load' });
  await page.waitForFunction(() => document.body.dataset.state === 'menu', { timeout: 60000 });
  const menu = await page.evaluate(() => ({
    title: document.title,
    version: document.querySelector('.build-tag')?.textContent || '',
    ruleTitle: document.getElementById('level-rule-title')?.textContent || '',
    rule: document.getElementById('level-rule')?.textContent || '',
    levels: document.querySelectorAll('.level-btn').length,
    hint: document.querySelector('.hud-hints')?.textContent || '',
    startVisible: getComputedStyle(document.getElementById('start-screen')).visibility,
  }));
  assert.match(menu.title, /夜幕协议 II/);
  assert.match(menu.version, /v2\.0\.0/);
  assert.equal(menu.levels, 6);
  assert.equal(menu.ruleTitle, '排压序列');
  assert.match(menu.rule, /压力/);
  assert.match(menu.hint, /脉冲/);
  assert.match(menu.hint, /枪灯/);

  // Keyboard level navigation actually reloads to the selected mission.
  await page.keyboard.press('BracketRight');
  await page.waitForFunction(() => window.__NF?.game?.levelIndex === 1 && document.body.dataset.state === 'menu', { timeout: 40000 });
  const switched = await page.evaluate(() => ({
    index: window.__NF.game.levelIndex,
    rule: document.getElementById('level-rule-title')?.textContent,
    level: window.__NF.game.level.key,
  }));
  assert.equal(switched.index, 1);
  assert.equal(switched.level, 'yard');
  assert.equal(switched.rule, '扫描校准');

  // Difficulty survives into the selected mission.
  await page.keyboard.press('Digit3');
  await page.waitForFunction(() => window.__NF?.getState?.() && window.__NF.game.difficultyKey === 'hard', { timeout: 10000 });
  await page.click('#start-btn');
  await page.waitForFunction(() => window.__NF?.getState().state === 'playing', { timeout: 30000 });
  await page.bringToFront();
  await page.evaluate(() => window.__NF.setInvulnerable(true));
  const started = await page.evaluate(() => ({
    state: window.__NF.getState().state,
    difficulty: window.__NF.game.diff.label,
    badge: document.getElementById('difficulty-badge')?.textContent,
    mechanic: window.__NF.game.mechanic.type,
    roles: [...new Set(window.__NF.game.enemies.map((e) => e.type))],
    pulse: window.__NF.game.pulse.cooldown,
    light: window.__NF.game.flashlightOn,
    pointerLock: !!document.pointerLockElement,
  }));
  assert.equal(started.state, 'playing');
  assert.equal(started.difficulty, '困难');
  assert.equal(started.badge, '困难');
  assert.equal(started.mechanic, 'scan');
  assert.ok(started.roles.length >= 3, `expected multiple enemy roles, got ${started.roles}`);
  assert.equal(started.pulse, 0);
  assert.equal(started.light, true);

  // Real keyboard events: pulse, flashlight, fire fallback, aim fallback.
  await page.keyboard.press('KeyG');
  await page.waitForFunction(() => window.__NF.game.pulse.cooldown > 0, { timeout: 5000 });
  await page.keyboard.press('KeyT');
  await page.waitForFunction(() => window.__NF.game.flashlightOn === false, { timeout: 5000 });
  await page.keyboard.press('KeyT');
  await page.waitForFunction(() => window.__NF.game.flashlightOn === true, { timeout: 5000 });
  await page.keyboard.down('KeyF');
  await page.waitForFunction(() => window.__NF.getState().shots > 0, { timeout: 5000 });
  await page.keyboard.up('KeyF');
  await page.keyboard.down('KeyQ');
  await page.waitForFunction(() => window.__NF.getState().weapon.ads > 0.3, { timeout: 5000 });
  await page.keyboard.up('KeyQ');

  // Real pointer-lock mouse fire as well as the keyboard fallback.
  await page.evaluate(() => { window.__NF.game.shots = 0; });
  await page.mouse.move(640, 360);
  await page.mouse.down();
  await page.waitForFunction(() => window.__NF.getState().shots > 0, { timeout: 5000 });
  await page.mouse.up();

  const afterKeys = await page.evaluate(() => ({
    scans: window.__NF.game.pulse.active > 0,
    cooldown: window.__NF.game.pulse.cooldown,
    shots: window.__NF.getState().shots,
    mag: window.__NF.getState().weapon.mag,
    light: window.__NF.game.flashlightOn,
    errors: 0,
  }));
  assert.ok(afterKeys.scans, 'pulse should open the scan window');
  assert.ok(afterKeys.shots > 0);
  assert.ok(afterKeys.mag < 30);

  assertNoExternalRequests(diag.requests, assert);
  assert.equal(diag.errors.length, 0, diag.errors.join('\n'));
  console.log('SMOKE PASS', JSON.stringify({ menu: { levels: menu.levels, ruleTitle: menu.ruleTitle }, started, afterKeys, errors: diag.errors.length }));
} finally {
  await page.close();
  await browser.close();
}

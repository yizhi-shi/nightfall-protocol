import assert from 'node:assert/strict';
import { launchBrowser, openLevel, assertNoExternalRequests } from './helpers.mjs';

const browser = await launchBrowser();
const { page, diag } = await openLevel(browser, 1);
try {
  // Freeze one enemy for a deterministic body-block check.
  await page.evaluate(() => {
    const g = window.__NF.game;
    if (!g.wavesSpawned.has('initial')) g.spawnWave('initial', [0, 1], '');
    const e = g.enemies[0];
    e.group.position.set(-12, 0, 8);
    e.patrol = [];
    e.vision = 0;
    e.alerted = false;
    e.state = 'patrol';
    window.__NF.teleport(-15, 8, 0);
  });
  await page.waitForTimeout(250);
  await page.keyboard.down('KeyD');
  await page.waitForTimeout(2800);
  await page.keyboard.up('KeyD');
  await page.waitForTimeout(300);
  const body = await page.evaluate(() => {
    const g = window.__NF.getState();
    const e = g.enemies[0];
    return { dist: Math.hypot(e.x - g.player.x, e.z - g.player.z), px: g.player.x, ex: e.x };
  });
  assert.ok(body.dist > 0.84, `player must not pass through enemy (dist ${body.dist})`);
  assert.ok(body.dist < 1.35, `player should be stopped near enemy (dist ${body.dist})`);

  // Fence collision.
  await page.evaluate(() => window.__NF.teleport(-22, 3, 0));
  await page.waitForTimeout(250);
  await page.keyboard.down('KeyW');
  await page.waitForTimeout(2800);
  await page.keyboard.up('KeyW');
  await page.waitForTimeout(250);
  const fenceZ = await page.evaluate(() => window.__NF.getState().player.z);
  assert.ok(fenceZ > -0.7, `fence should block player (z=${fenceZ})`);

  // Arrow-key full turn and pitch.
  await page.evaluate(() => window.__NF.teleport(0, 14, 0));
  const y0 = await page.evaluate(() => window.__NF.getState().player.yaw);
  await page.keyboard.down('ArrowRight');
  await page.waitForTimeout(2500);
  await page.keyboard.up('ArrowRight');
  await page.keyboard.down('ArrowUp');
  await page.waitForTimeout(600);
  await page.keyboard.up('ArrowUp');
  await page.waitForTimeout(200);
  const look = await page.evaluate(() => ({ yaw: window.__NF.getState().player.yaw, pitch: window.__NF.getState().player.pitch }));
  assert.ok(Math.abs(look.yaw - y0) > 1.0, 'arrow keys should turn the camera');
  assert.ok(look.pitch > 0.05, 'arrow up should pitch the camera');

  // Weapon is lowered when the muzzle is against a wall.
  await page.evaluate(() => window.__NF.teleport(0, 3.9, 0));
  await page.waitForFunction(() => window.__NF.game.weaponBlock > 0.15, { timeout: 8000 });

  // Real pointer-lock mouse fire and keyboard fallback...
  await page.evaluate(() => {
    const g = window.__NF.game;
    const e = g.enemies[0];
    e.group.position.set(-12, 0, 8);
    e.patrol = [];
    e.vision = 0;
    e.state = 'patrol';
    e.active = true;
    e.alive = true;
    e.health = e.maxHealth;
    window.__NF.teleport(-8, 8, 0);
    window.__NF.aimAt(-12, 1.3, 8);
  });
  await page.waitForTimeout(300);
  await page.mouse.move(640, 360);
  await page.mouse.down();
  await page.waitForFunction(() => window.__NF.getState().shots > 0, { timeout: 5000 });
  await page.mouse.up();
  await page.waitForTimeout(250);

  // Reload, pause/resume.
  await page.evaluate(() => { window.__NF.game.weapon.mag = 10; });
  await page.keyboard.press('KeyR');
  await page.waitForFunction(() => window.__NF.game.weapon.reloading === false && window.__NF.getState().weapon.mag > 20, { timeout: 8000 });
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => window.__NF.getState().state === 'paused', { timeout: 5000 });
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => window.__NF.getState().state === 'playing', { timeout: 5000 });

  assertNoExternalRequests(diag.requests, assert);
  assert.equal(diag.errors.length, 0, diag.errors.join('\n'));
  console.log('BASELINE PASS', JSON.stringify({
    bodyBlockDistance: body.dist,
    fenceZ,
    yawDelta: look.yaw - y0,
    pitch: look.pitch,
    shots: await page.evaluate(() => window.__NF.getState().shots),
    state: await page.evaluate(() => window.__NF.getState().state),
    errors: diag.errors.length,
  }));
} finally {
  await page.close();
  await browser.close();
}

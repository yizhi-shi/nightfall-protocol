import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';

const CHROME = process.env.CHROME_PATH || '/opt/google/chrome/chrome';
const DISPLAY = process.env.DISPLAY || ':101';
const QUALITY = process.env.SHOT_QUALITY || 'high';
const OUT = path.join(process.cwd(), 'docs', 'screenshots-v2');
fs.mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch({
  executablePath: CHROME,
  headless: false,
  env: { ...process.env, DISPLAY },
  args: [
    '--no-sandbox', '--disable-dev-shm-usage', '--ignore-gpu-blocklist',
    '--use-gl=angle', '--use-angle=gl', '--disable-background-timer-throttling',
    '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows',
    '--disable-features=CalculateNativeWinOcclusion',
  ],
});

async function newPage() {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  return { page, errors };
}

async function openMenu(level) {
  const { page, errors } = await newPage();
  await page.goto(`file://${process.cwd()}/index.html?quality=${QUALITY}&level=${level}`, { waitUntil: 'load' });
  await page.waitForFunction(() => document.body.dataset.state === 'menu', { timeout: 60000 });
  await page.waitForTimeout(2600);
  return { page, errors };
}

async function startMission(level) {
  const { page, errors } = await openMenu(level);
  await page.click('#start-btn');
  await page.waitForFunction(() => window.__NF?.getState().state === 'playing', { timeout: 30000 });
  await page.waitForFunction(
    () => getComputedStyle(document.getElementById('start-screen')).opacity === '0' &&
      getComputedStyle(document.getElementById('hud')).opacity === '1',
    { timeout: 90000 },
  );
  await page.evaluate(() => window.__NF.setInvulnerable(true));
  return { page, errors };
}

async function pauseForShot(page) {
  await page.evaluate(() => {
    const g = window.__NF.game;
    g.hud.el.toast.classList.remove('show');
    g.hud.el.toast.style.display = 'none';
    g.hud.toastTimer = 0;
    g.hud.update(0.016, g);
    g.state = 'paused';
  });
  await page.waitForTimeout(450);
}

try {
  // 1. Menu
  {
    const { page, errors } = await openMenu(1);
    await page.screenshot({ path: path.join(OUT, 'menu.png') });
    console.log('shot menu', errors.length ? errors : 'ok');
    await page.close();
  }

  // 2. Combat / pulse-capable HUD
  {
    const { page, errors } = await startMission(1);
    await page.evaluate(() => {
      const g = window.__NF.game;
      if (!g.wavesSpawned.has('initial')) g.spawnWave('initial', [0, 1], '');
      const e = g.enemies[0];
      e.group.position.set(-11.6, 0, 7.2);
      e.alert(g.player.position);
      window.__NF.teleport(-8.2, 12.4, 0);
      window.__NF.aimAt(-11.6, 1.35, 7.2);
      g.weapon.mag = 30;
      g.hud.message('左键开火，右键开镜。短点射更稳定；按 G 可震荡敌人。', '操作', 12, true);
      g.missionTime = 92;
      g.fireWeapon();
      g.effects.updateShells(0.016);
      g.effects.update(0.016);
    });
    await pauseForShot(page);
    await page.screenshot({ path: path.join(OUT, 'combat.png') });
    console.log('shot combat', errors.length ? errors : 'ok');
    await page.close();
  }

  // 3. Phase sync
  {
    const { page, errors } = await startMission(3);
    await page.evaluate(() => {
      const g = window.__NF.game;
      const r = g.world.relays[0];
      window.__NF.teleport(r.interactPos.x, r.interactPos.z);
      window.__NF.aimAt(r.pos.x, 1.7, r.pos.z);
      window.__NF.startPhase('A');
    });
    await page.waitForTimeout(250);
    await page.evaluate(() => {
      const g = window.__NF.game;
      const ps = g.phaseSync;
      g.missionTime = 61;
      ps.hits = 1;
      ps.value = ps.target;
    });
    await pauseForShot(page);
    await page.screenshot({ path: path.join(OUT, 'phase-sync.png') });
    console.log('shot phase', errors.length ? errors : 'ok');
    await page.close();
  }

  // 4. Boss shrine, shield active
  {
    const { page, errors } = await startMission(6);
    await page.evaluate(() => {
      window.__NF.completeRelay('A');
      window.__NF.completeRelay('B');
      window.__NF.completeRelay('C');
    });
    await page.waitForFunction(() => window.__NF.getState().boss?.active === true, { timeout: 10000 });
    await page.waitForTimeout(600);
    await page.evaluate(() => {
      const b = window.__NF.game.bossRef;
      window.__NF.game.missionTime = 134;
      window.__NF.teleport(b.group.position.x + 7, b.group.position.z + 5);
      window.__NF.aimAt(b.group.position.x, 2.2, b.group.position.z);
    });
    await pauseForShot(page);
    await page.screenshot({ path: path.join(OUT, 'boss.png') });
    console.log('shot boss', errors.length ? errors : 'ok');
    await page.close();
  }

  // 5. Uplink defense HUD
  {
    const { page, errors } = await startMission(5);
    await page.evaluate(() => {
      window.__NF.completeRelay('A');
      window.__NF.completeRelay('B');
      window.__NF.completeRelay('C');
    });
    await page.waitForFunction(() => window.__NF.getState().uplink.active === true, { timeout: 10000 });
    await page.evaluate(() => {
      window.__NF.setUplinkRemaining(18.4);
      window.__NF.game.missionTime = 87;
      window.__NF.teleport(0, 8, 0);
      window.__NF.aimAt(0, 2.2, -20);
    });
    await page.waitForTimeout(500);
    await pauseForShot(page);
    await page.screenshot({ path: path.join(OUT, 'uplink.png') });
    console.log('shot uplink', errors.length ? errors : 'ok');
    await page.close();
  }
} finally {
  await browser.close();
}

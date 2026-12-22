import assert from 'node:assert/strict';
import { launchBrowser, openLevel, finishCurrentLevel, assertNoExternalRequests } from './helpers.mjs';

const browser = await launchBrowser();
const outcomes = {};
const EXPECTED = {
  1: { title: '排压序列', type: 'pressure' },
  2: { title: '扫描校准', type: 'scan' },
  3: { title: '相位同步', type: 'phase' },
  4: { title: '热窗口', type: 'thermal' },
  5: { title: '上行防守', type: 'uplink' },
  6: { title: 'Boss 终局', type: 'boss' },
};

async function openV2(level) {
  const result = await openLevel(browser, level);
  assert.equal(result.info.mechanic?.type, EXPECTED[level].type, `level ${level} mechanic type`);
  assert.equal(result.info.mechanic?.title, EXPECTED[level].title, `level ${level} mechanic title`);
  assert.ok(result.info.rule && result.info.rule.length > 10, `level ${level} rule card`);
  const roles = await result.page.evaluate(() => [...new Set(window.__NF.game.enemies.map((e) => e.type))]);
  assert.ok(roles.length >= 3, `level ${level} should have at least three enemy roles: ${roles}`);
  if (level === 5 || level === 6) {
    assert.ok(result.page, 'page exists');
    const extra = await result.page.evaluate(() => window.__NF.game.enemies.length);
    assert.ok(extra >= 10, `level ${level} needs reinforcement slots`);
  }
  return result;
}

async function relayTeleport(page, id) {
  await page.evaluate((id) => {
    const r = window.__NF.game.world.relays.find((x) => x.id === id);
    window.__NF.teleport(r.interactPos.x, r.interactPos.z);
  }, id);
}

async function pressPhaseLock(page) {
  await page.evaluate(() => { const ps = window.__NF.game.phaseSync; ps.value = ps.target; });
  await page.keyboard.press('KeyE');
  await page.waitForFunction(() => !window.__NF.getState().phase.active || window.__NF.getState().phase.hits > 0, { timeout: 5000 });
}

async function phaseRelay(page, id) {
  await relayTeleport(page, id);
  await page.keyboard.press('KeyE');
  await page.waitForFunction(() => window.__NF.getState().phase.active, { timeout: 5000 });
  await pressPhaseLock(page);
  await page.evaluate(() => { const ps = window.__NF.game.phaseSync; ps.value = ps.target; });
  await page.keyboard.press('KeyE');
  await page.waitForFunction(() => window.__NF.getState().phase.active === false, { timeout: 5000 });
}

async function forceRelay(page, id) {
  await page.evaluate((id) => window.__NF.completeRelay(id), id);
}

try {
  // 01 — pressure order, wrong action deals damage, three correct actions unlock.
  {
    const { page, diag } = await openV2(1);
    const wrong = await page.evaluate(() => {
      window.__NF.game.invulnerable = false;
      const before = { hp: window.__NF.game.player.health, armor: window.__NF.game.player.armor };
      window.__NF.completeRelay('A');
      const after = { hp: window.__NF.game.player.health, armor: window.__NF.game.player.armor };
      window.__NF.setInvulnerable(true);
      return { before, after, rd: window.__NF.game.relaysDone, relays: window.__NF.getState().relays };
    });
    assert.equal(wrong.rd, 0, 'wrong pressure valve must not complete');
    assert.ok(wrong.after.armor < wrong.before.armor || wrong.after.hp < wrong.before.hp, 'wrong pressure valve must damage');
    assert.equal(wrong.relays[0].active, false);

    await page.evaluate(() => {
      window.__NF.completeRelay('B');
      window.__NF.completeRelay('C');
      window.__NF.completeRelay('A');
    });
    const done = await page.evaluate(() => ({
      rd: window.__NF.game.relaysDone,
      gate: window.__NF.getState().gateOpen,
      complete: window.__NF.getState().objectivesComplete,
      active: window.__NF.getState().relays.every((r) => r.active),
    }));
    assert.equal(done.rd, 3);
    assert.equal(done.gate, true);
    assert.equal(done.complete, true);
    const end = await finishCurrentLevel(page);
    assert.equal(end.title, '区域肃清');
    outcomes.l1 = { pressure: 'pass', wrongDamage: wrong.before.armor - wrong.after.armor, win: end.status };
    assertNoExternalRequests(diag.requests, assert);
    assert.equal(diag.errors.length, 0, diag.errors.join('\n'));
    await page.close();
  }

  // 02 — scanning gate.
  {
    const { page, diag } = await openV2(2);
    const noPulse = await page.evaluate(() => {
      window.__NF.completeRelay('A');
      return { rd: window.__NF.game.relaysDone, active: window.__NF.getState().relays[0].active };
    });
    assert.equal(noPulse.rd, 0);
    assert.equal(noPulse.active, false);
    const pulsed = await page.evaluate(() => {
      const used = window.__NF.usePulse();
      window.__NF.completeRelay('A');
      return { used, rd: window.__NF.game.relaysDone, active: window.__NF.getState().relays[0].active, scan: window.__NF.getState().pulse };
    });
    assert.equal(pulsed.used, true);
    assert.equal(pulsed.rd, 1);
    assert.equal(pulsed.active, true);
    assert.ok(pulsed.scan.active > 0);
    await forceRelay(page, 'B');
    await forceRelay(page, 'C');
    const done = await page.evaluate(() => ({ gate: window.__NF.getState().gateOpen, complete: window.__NF.getState().objectivesComplete }));
    assert.equal(done.gate, true);
    await finishCurrentLevel(page);
    outcomes.l2 = { scanGate: 'pass', win: 'pass' };
    assertNoExternalRequests(diag.requests, assert);
    assert.equal(diag.errors.length, 0, diag.errors.join('\n'));
    await page.close();
  }

  // 03 — timing mini-game with failure and two locks per breaker.
  {
    const { page, diag } = await openV2(3);
    await relayTeleport(page, 'A');
    await page.keyboard.press('KeyE');
    await page.waitForFunction(() => window.__NF.getState().phase.active, { timeout: 5000 });
    const fail = await page.evaluate(() => {
      window.__NF.game.invulnerable = false;
      const before = { hp: window.__NF.game.player.health, armor: window.__NF.game.player.armor };
      const ps = window.__NF.game.phaseSync;
      ps.value = ps.target > 0.5 ? 0.02 : 0.98;
      return { before };
    });
    await page.keyboard.press('KeyE');
    await page.waitForFunction(
      ({ hp, armor }) => window.__NF.game.player.armor < armor || window.__NF.game.player.health < hp,
      fail.before,
      { timeout: 8000 },
    );
    const filtered = await page.evaluate(() => ({
      hits: window.__NF.game.phaseSync.hits,
      active: window.__NF.game.phaseSync.active,
      hp: window.__NF.game.player.health,
      armor: window.__NF.game.player.armor,
      relays: window.__NF.getState().relays,
    }));
    assert.equal(filtered.hits, 0);
    assert.equal(filtered.active, true);
    assert.ok(filtered.armor < fail.before.armor || filtered.hp < fail.before.hp, 'phase miss must damage');
    await page.evaluate(() => window.__NF.setInvulnerable(true));

    await pressPhaseLock(page);
    const first = await page.evaluate(() => window.__NF.getState().phase.hits);
    assert.equal(first, 1);
    await page.evaluate(() => { const ps = window.__NF.game.phaseSync; ps.value = ps.target; });
    await page.keyboard.press('KeyE');
    await page.waitForFunction(() => window.__NF.getState().phase.active === false, { timeout: 5000 });
    const doneA = await page.evaluate(() => ({ rd: window.__NF.game.relaysDone, active: window.__NF.getState().relays[0].active }));
    assert.equal(doneA.active, true);
    assert.equal(doneA.rd, 1);

    await phaseRelay(page, 'B');
    await phaseRelay(page, 'C');
    const done = await page.evaluate(() => ({ rd: window.__NF.game.relaysDone, gate: window.__NF.getState().gateOpen, relays: window.__NF.getState().relays }));
    assert.equal(done.rd, 3);
    assert.equal(done.gate, true);
    assert.ok(done.relays.every((r) => r.active));
    await finishCurrentLevel(page);
    outcomes.l3 = { phaseLocks: 'pass', missReset: 'pass', win: 'pass' };
    assertNoExternalRequests(diag.requests, assert);
    assert.equal(diag.errors.length, 0, diag.errors.join('\n'));
    await page.close();
  }

  // 04 — thermal countdown and sustained damage.
  {
    const { page, diag } = await openV2(4);
    await forceRelay(page, 'A');
    const started = await page.evaluate(() => ({ ...window.__NF.getState().thermal, rd: window.__NF.game.relaysDone }));
    assert.equal(started.started, true);
    assert.ok(started.remaining > 0 && started.remaining <= 45.1);
    await page.waitForTimeout(350);
    const ticked = await page.evaluate(() => window.__NF.getState().thermal.remaining);
    assert.ok(ticked < started.remaining, 'thermal window must tick down');
    await page.evaluate(() => window.__NF.setThermalRemaining(0.01));
    await page.waitForFunction(() => window.__NF.getState().thermal.overheated === true, { timeout: 5000 });
    const beforeDamage = await page.evaluate(() => {
      window.__NF.game.invulnerable = false;
      return { hp: window.__NF.game.player.health, armor: window.__NF.game.player.armor };
    });
    await page.waitForFunction(
      ({ hp, armor }) => window.__NF.game.player.armor < armor || window.__NF.game.player.health < hp,
      beforeDamage,
      { timeout: 8000 },
    );
    const afterDamage = await page.evaluate(() => ({
      hp: window.__NF.game.player.health,
      armor: window.__NF.game.player.armor,
      overheated: window.__NF.getState().thermal.overheated,
    }));
    assert.ok(afterDamage.armor < beforeDamage.armor || afterDamage.hp < beforeDamage.hp, 'overheat must damage');
    await page.evaluate(() => {
      window.__NF.setInvulnerable(true);
      window.__NF.completeRelay('B');
      window.__NF.completeRelay('C');
    });
    const done = await page.evaluate(() => ({ gate: window.__NF.getState().gateOpen, complete: window.__NF.getState().objectivesComplete }));
    assert.equal(done.gate, true);
    assert.equal(done.complete, true);
    await finishCurrentLevel(page);
    outcomes.l4 = { thermalWindow: 'pass', overheatDamage: 'pass', win: 'pass' };
    assertNoExternalRequests(diag.requests, assert);
    assert.equal(diag.errors.length, 0, diag.errors.join('\n'));
    await page.close();
  }

  // 05 — uplink holdout, reinforcement wave, delayed gate.
  {
    const { page, diag } = await openV2(5);
    await page.evaluate(() => {
      window.__NF.completeRelay('A');
      window.__NF.completeRelay('B');
      window.__NF.completeRelay('C');
    });
    const started = await page.evaluate(() => ({ ...window.__NF.getState().uplink, gate: window.__NF.getState().gateOpen, complete: window.__NF.getState().objectivesComplete, waves: [...window.__NF.game.wavesSpawned] }));
    assert.equal(started.active, true);
    assert.equal(started.gate, false);
    assert.equal(started.complete, false);
    assert.ok(started.waves.includes('final'));
    await page.evaluate(() => window.__NF.setUplinkRemaining(14));
    await page.waitForFunction(() => window.__NF.game.wavesSpawned.has('uplinkAdds'), { timeout: 5000 });
    const adds = await page.evaluate(() => ({
      waves: [...window.__NF.game.wavesSpawned],
      activeRoles: window.__NF.game.enemies.filter((e) => e.active && e.alive).map((e) => e.type),
    }));
    assert.ok(adds.waves.includes('uplinkAdds'));
    assert.ok(adds.activeRoles.includes('skirmisher'));
    assert.ok(adds.activeRoles.includes('marksman'));
    await page.evaluate(() => window.__NF.setUplinkRemaining(0.01));
    await page.waitForFunction(() => window.__NF.getState().gateOpen === true, { timeout: 5000 });
    const done = await page.evaluate(() => ({ complete: window.__NF.getState().objectivesComplete, uplinkActive: window.__NF.getState().uplink.active }));
    assert.equal(done.complete, true);
    assert.equal(done.uplinkActive, false);
    await finishCurrentLevel(page);
    outcomes.l5 = { uplinkHoldout: 'pass', reinforces: 'pass', win: 'pass' };
    assertNoExternalRequests(diag.requests, assert);
    assert.equal(diag.errors.length, 0, diag.errors.join('\n'));
    await page.close();
  }

  // 06 — boss shield, pulse window, phases, adds, unlock on death.
  {
    const { page, diag } = await openV2(6);
    await page.evaluate(() => {
      window.__NF.completeRelay('A');
      window.__NF.completeRelay('B');
      window.__NF.completeRelay('C');
    });
    await page.waitForFunction(() => window.__NF.getState().boss?.active === true, { timeout: 5000 });
    const spawn = await page.evaluate(() => ({ boss: window.__NF.getState().boss, gate: window.__NF.getState().gateOpen, waves: [...window.__NF.game.wavesSpawned] }));
    assert.equal(spawn.gate, false);
    assert.equal(spawn.boss.shieldUp, true);
    assert.ok(spawn.boss.health > 0);
    assert.ok(spawn.waves.includes('final'));

    const blocked = await page.evaluate(() => {
      const b = window.__NF.game.bossRef;
      const h = b.health, s = b.shield;
      b.takeDamage(100, false, b.bodyPos(b.group.position.clone()), null);
      return { h0: h, h1: b.health, s0: s, s1: b.shield, blocked: b.lastHitBlocked };
    });
    assert.equal(blocked.h1, blocked.h0, 'shield must absorb health damage');
    assert.ok(blocked.s1 < blocked.s0);
    assert.equal(blocked.blocked, true);

    await page.evaluate(() => {
      const b = window.__NF.game.bossRef;
      window.__NF.teleport(b.group.position.x + 3, b.group.position.z);
    });
    await page.waitForTimeout(100);
    const broken = await page.evaluate(() => {
      const used = window.__NF.usePulse();
      return { used, shieldUp: window.__NF.game.bossRef.shieldUp, shield: window.__NF.game.bossRef.shield, stunned: window.__NF.game.bossRef.stunned };
    });
    assert.equal(broken.used, true);
    assert.equal(broken.shieldUp, false);
    assert.ok(broken.shield === 0);
    assert.ok(broken.stunned > 0);

    // A missed 8s window re-arms the shield.
    await page.evaluate(() => { window.__NF.game.bossRef.shieldDownTimer = 0.05; });
    await page.waitForFunction(() => window.__NF.game.bossRef.shieldUp === true, { timeout: 5000 });
    await page.evaluate(() => { window.__NF.game.pulse.cooldown = 0; window.__NF.usePulse(); });
    await page.waitForFunction(() => window.__NF.game.bossRef.shieldUp === false, { timeout: 5000 });

    const phase1 = await page.evaluate(() => {
      const b = window.__NF.game.bossRef;
      b.health = Math.ceil(b.maxHealth * 0.68);
      b.takeDamage(20, false, b.bodyPos(b.group.position.clone()), null);
      return { health: b.health, phase: b.phase, shieldUp: b.shieldUp, waves: [...window.__NF.game.wavesSpawned] };
    });
    assert.equal(phase1.phase, 1);
    assert.equal(phase1.shieldUp, true);
    assert.ok(phase1.waves.includes('bossAdds'));

    await page.evaluate(() => { window.__NF.game.pulse.cooldown = 0; window.__NF.usePulse(); });
    await page.waitForFunction(() => window.__NF.game.bossRef.shieldUp === false, { timeout: 5000 });
    const phase2 = await page.evaluate(() => {
      const b = window.__NF.game.bossRef;
      b.health = Math.ceil(b.maxHealth * 0.36);
      b.takeDamage(20, false, b.bodyPos(b.group.position.clone()), null);
      return { phase: b.phase, shieldUp: b.shieldUp };
    });
    assert.equal(phase2.phase, 2);
    assert.equal(phase2.shieldUp, true);

    await page.evaluate(() => {
      window.__NF.game.pulse.cooldown = 0;
      window.__NF.usePulse();
      window.__NF.killAll();
    });
    await page.waitForFunction(() => window.__NF.getState().gateOpen === true, { timeout: 5000 });
    const unlocked = await page.evaluate(() => ({ gate: window.__NF.getState().gateOpen, boss: window.__NF.getState().boss, complete: window.__NF.getState().objectivesComplete }));
    assert.equal(unlocked.gate, true);
    assert.equal(unlocked.boss.alive, false);
    assert.equal(unlocked.complete, true);
    await finishCurrentLevel(page);
    outcomes.l6 = { shield: 'pass', pulseBreak: 'pass', phases: 'pass', wins: 'pass' };
    assertNoExternalRequests(diag.requests, assert);
    assert.equal(diag.errors.length, 0, diag.errors.join('\n'));
    await page.close();
  }

  console.log('MECHANICS PASS', JSON.stringify(outcomes));
} finally {
  await browser.close();
}

import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require('/usr/local/share/bun-global/node_modules/playwright-core');

const EXEC_PATH = '/ms-playwright/chromium_headless_shell-1247/chrome-headless-shell-linux64/chrome-headless-shell';
const BASE_URL = process.env.LOCAL_URL || 'http://127.0.0.1:3000';

async function launchBrowser() {
  return chromium.launch({
    executablePath: EXEC_PATH,
    headless: true,
    args: [
      '--no-sandbox',
      '--disable-setuid-sandbox',
      '--disable-dev-shm-usage',
      '--use-gl=angle',
      '--use-angle=swiftshader',
      '--enable-unsafe-swiftshader',
      '--ignore-gpu-blocklist',
      '--disable-gpu-sandbox',
    ],
  });
}

function attachMonitors(page, label, bucket) {
  page.on('console', (msg) => {
    if (msg.type() === 'error') bucket.consoleErrors.push(`[${label}] ${msg.text()}`);
  });
  page.on('pageerror', (err) => {
    bucket.pageErrors.push(`[${label}] ${err.stack || err.message || String(err)}`);
  });
  page.on('response', (res) => {
    if (res.status() >= 400 && !res.url().includes('favicon')) {
      bucket.failedRequests.push(`[${label}] HTTP ${res.status()} ${res.url()}`);
    }
  });
}

async function run() {
  const browser = await launchBrowser();
  const bucket = { consoleErrors: [], pageErrors: [], failedRequests: [] };

  const ctx1 = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const ctx2 = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const p1 = await ctx1.newPage();
  const p2 = await ctx2.newPage();
  attachMonitors(p1, 'P1', bucket);
  attachMonitors(p2, 'P2', bucket);

  console.log(`[MP-E2E] Opening two isolated browsers at ${BASE_URL} ...`);
  await Promise.all([
    p1.goto(BASE_URL, { waitUntil: 'domcontentloaded', timeout: 30000 }),
    p2.goto(BASE_URL, { waitUntil: 'domcontentloaded', timeout: 30000 }),
  ]);
  await Promise.all([p1.waitForTimeout(3000), p2.waitForTimeout(3000)]);

  // Verify Escape closes MultiplayerModal
  const mpBtn1 = p1.getByRole('button', { name: /Онлайн/i }).first();
  await mpBtn1.click();
  await p1.waitForTimeout(400);
  await p1.keyboard.press('Escape');
  await p1.waitForTimeout(300);
  const modalClosedByEsc = await p1.evaluate(() => !document.body.innerText.includes('Создать комнату'));
  console.log(`[MP-E2E] Escape closed MultiplayerModal: ${modalClosedByEsc}`);
  if (!modalClosedByEsc) throw new Error('Escape did not close MultiplayerModal');

  // Player 1 creates a Drift Battle room
  await mpBtn1.click();
  await p1.waitForTimeout(400);
  const nameInput1 = p1.locator('input[type="text"]').first();
  if (await nameInput1.count()) {
    await nameInput1.fill('DriftAlpha');
  }
  const createTab = p1.getByRole('button', { name: /^Создать$/i }).first();
  if (await createTab.count()) {
    await createTab.click();
    await p1.waitForTimeout(250);
  }
  const battleModeBtn = p1.getByRole('button', { name: /Баттл|Drift Battle/i }).first();
  if (await battleModeBtn.count()) {
    await battleModeBtn.click();
    await p1.waitForTimeout(200);
  }
  const createConfirmBtn = p1.getByRole('button', { name: /Создать комнату/i }).first();
  await createConfirmBtn.click();
  await p1.waitForTimeout(2000);

  // Confirm room visible via /api/rooms
  const roomsCheck = await p1.evaluate(async () => {
    const r = await fetch('/api/rooms');
    return r.json();
  });
  console.log(`[MP-E2E] /api/rooms count: ${roomsCheck?.rooms?.length ?? 0}`);
  if (!roomsCheck?.rooms?.length) throw new Error('Created room not visible in /api/rooms');

  // Player 2 opens Online modal and joins the room
  const mpBtn2 = p2.getByRole('button', { name: /Онлайн/i }).first();
  await mpBtn2.click();
  await p2.waitForTimeout(800);
  const nameInput2 = p2.locator('input[type="text"]').first();
  if (await nameInput2.count()) {
    await nameInput2.fill('DriftBravo');
  }
  const refreshBtn = p2.getByRole('button', { name: /Обновить/i }).first();
  if (await refreshBtn.count()) {
    await refreshBtn.click();
    await p2.waitForTimeout(700);
  }
  const joinBtn = p2.getByRole('button', { name: /^Войти$/i }).first();
  await joinBtn.waitFor({ timeout: 8000 });
  await joinBtn.click();
  await p2.waitForTimeout(2500);

  // Inspect both players' HUD state (must be IN RACE, modal closed, 2/4 leaderboard, zero solo score overlap, RTT)
  const [snap1, snap2] = await Promise.all([
    p1.evaluate(() => {
      const txt = document.body.innerText;
      return {
        modalStillOpen: txt.includes('Онлайн-лобби'),
        inRaceHud: txt.includes('км/ч'),
        hasBothPlayers: txt.includes('DriftAlpha') && txt.includes('DriftBravo'),
        hasDuplicateSoloScore: txt.includes('Очки заезда'),
        hasRtt: /RTT|\d+\s*мс/.test(txt),
        hasAlpha: txt.includes('DriftAlpha'),
        hasBravo: txt.includes('DriftBravo'),
        snippet: txt.slice(0, 260).replace(/\n/g, ' | '),
      };
    }),
    p2.evaluate(() => {
      const txt = document.body.innerText;
      return {
        modalStillOpen: txt.includes('Онлайн-лобби'),
        inRaceHud: txt.includes('км/ч'),
        hasBothPlayers: txt.includes('DriftAlpha') && txt.includes('DriftBravo'),
        hasDuplicateSoloScore: txt.includes('Очки заезда'),
        hasRtt: /RTT|\d+\s*мс/.test(txt),
        hasAlpha: txt.includes('DriftAlpha'),
        hasBravo: txt.includes('DriftBravo'),
        snippet: txt.slice(0, 260).replace(/\n/g, ' | '),
      };
    }),
  ]);
  console.log('[MP-E2E] P1 HUD:', snap1);
  console.log('[MP-E2E] P2 HUD:', snap2);

  if (snap1.modalStillOpen || snap2.modalStillOpen || !snap1.inRaceHud || !snap2.inRaceHud) {
    throw new Error('Players did not transition cleanly from MultiplayerModal into the race HUD!');
  }
  if (!snap1.hasBothPlayers || !snap2.hasBothPlayers) {
    throw new Error('Players do not both see DriftAlpha and DriftBravo in room leaderboard!');
  }
  if (snap1.hasDuplicateSoloScore || snap2.hasDuplicateSoloScore) {
    throw new Error('Duplicate solo "Очки заезда" panel overlapped MultiplayerHudStrip!');
  }

  // Both players drive forward simultaneously
  await Promise.all([p1.keyboard.down('KeyW'), p2.keyboard.down('KeyW')]);
  await Promise.all([p1.waitForTimeout(4500), p2.waitForTimeout(4500)]);
  await Promise.all([p1.keyboard.up('KeyW'), p2.keyboard.up('KeyW')]);

  // Verify clean leave returns to Garage (click exact "Выйти" button, not "Выйти на трассу")
  const leave1 = p1.getByRole('button', { name: /^Выйти$/i }).first();
  const leave2 = p2.getByRole('button', { name: /^Выйти$/i }).first();
  await Promise.all([leave1.click(), leave2.click()]);
  await Promise.all([p1.waitForTimeout(1000), p2.waitForTimeout(1000)]);

  const [back1, back2] = await Promise.all([
    p1.evaluate(() => document.body.innerText.includes('Выйти на трассу')),
    p2.evaluate(() => document.body.innerText.includes('Выйти на трассу')),
  ]);
  console.log(`[MP-E2E] Returned cleanly to Garage: P1=${back1}, P2=${back2}`);

  await browser.close();

  console.log('\n[MP-E2E] === SUMMARY ===');
  console.log(`  Console errors:  ${bucket.consoleErrors.length}`);
  bucket.consoleErrors.forEach((e) => console.log('    ', e));
  console.log(`  Page errors:     ${bucket.pageErrors.length}`);
  bucket.pageErrors.forEach((e) => console.log('    ', e));
  console.log(`  Failed requests: ${bucket.failedRequests.length}`);
  bucket.failedRequests.forEach((e) => console.log('    ', e));

  if (!back1 || !back2 || bucket.consoleErrors.length > 0 || bucket.pageErrors.length > 0) {
    process.exitCode = 1;
  }
}

run().catch((err) => {
  console.error('[MP-E2E] FATAL:', err);
  process.exit(1);
});

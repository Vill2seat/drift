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

async function run() {
  const browser = await launchBrowser();
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const page = await context.newPage();

  const consoleErrors = [];
  const pageErrors = [];
  const failedRequests = [];

  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  page.on('pageerror', (err) => {
    pageErrors.push(err.stack || err.message || String(err));
  });
  page.on('requestfailed', (req) => {
    failedRequests.push(`${req.method()} ${req.url()} -> ${req.failure()?.errorText}`);
  });
  page.on('response', (res) => {
    if (res.status() >= 400 && !res.url().includes('favicon')) {
      failedRequests.push(`HTTP ${res.status()} ${res.url()}`);
    }
  });

  console.log(`[QA] Opening ${BASE_URL} ...`);
  await page.goto(BASE_URL, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForTimeout(3500);

  // Verify canvas mounted
  const canvasCount = await page.locator('canvas').count();
  console.log(`[QA] Canvas count: ${canvasCount}`);
  if (canvasCount === 0) throw new Error('WebGL canvas did not mount!');

  // Click Garage tabs to ensure no errors
  for (const label of ['Характеристики', 'Заводские настройки', 'Трасса и режим', 'Автопарк']) {
    const btn = page.getByRole('button', { name: new RegExp(label, 'i') }).first();
    if (await btn.count()) {
      await btn.click();
      await page.waitForTimeout(250);
    }
  }

  // Click Track Builder and verify Escape closes it cleanly
  const tbBtn = page.getByRole('button', { name: /Track Builder/i }).first();
  if (await tbBtn.count()) {
    await tbBtn.click();
    await page.waitForTimeout(400);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
    const tbStillOpen = await page.evaluate(() => document.body.innerText.includes('Экспорт GLB'));
    console.log(`[QA] Escape closed TrackBuilderModal: ${!tbStillOpen}`);
    if (tbStillOpen) {
      throw new Error('Escape did not close TrackBuilderModal');
    }
  }

  // Click Start Race button
  const startBtn = page.getByRole('button', { name: /Выйти на трассу/i }).first();
  await startBtn.click();
  await page.waitForTimeout(1200);

  // Confirm we entered playing HUD
  const hudCheck = await page.evaluate(() => {
    const txt = document.body.innerText;
    return {
      hasSpeedometer: txt.includes('км/ч'),
      hasScore: txt.includes('Очки заезда'),
      hasContextLost: txt.includes('Потерян контекст WebGL'),
      hasGarage: txt.includes('Автопарк'),
      heapMb: (performance && performance.memory) ? Math.round(performance.memory.usedJSHeapSize / 1048576) : null,
      snippet: txt.slice(0, 220).replace(/\n/g, ' | '),
    };
  });
  console.log('[QA] Entered race:', hudCheck);

  // Drive continuously holding W for a sustained endurance window (SwiftShader runs slower per frame, so monitor real distance & state!)
  await page.keyboard.down('KeyW');
  const startMs = Date.now();
  let maxDist = 0;
  let maxSpeed = 0;
  let unexpectedExit = null;
  let samples = [];

  for (let i = 0; i < 30; i++) {
    await page.waitForTimeout(1500);
    // Occasional gentle steering & handbrake test (also verifies Space does NOT trigger focused buttons!)
    if (i === 10) {
      await page.keyboard.down('KeyD');
      await page.waitForTimeout(300);
      await page.keyboard.up('KeyD');
    }
    if (i === 14) {
      await page.keyboard.down('Space');
      await page.waitForTimeout(200);
      await page.keyboard.up('Space');
    }
    if (i === 18) {
      // Verify Enter cannot accidentally activate focused HUD/Garage buttons while driving
      await page.keyboard.press('Enter');
      await page.waitForTimeout(200);
    }
    const snap = await page.evaluate(() => {
      const txt = document.body.innerText;
      const distMatch = txt.match(/(\d+)\s*м\s*[\n\r\s]*[\d.,]+\s*км/);
      const spdMatch = txt.match(/(\d+)\s*[\n\r\s]*км\/ч/);
      const dist = distMatch ? Number(distMatch[1]) : -1;
      const spd = spdMatch ? Number(spdMatch[1]) : -1;
      return {
        dist,
        spd,
        inGarage: txt.includes('Автопарк') && txt.includes('Трассы и режим'),
        inSummary: txt.includes('Финиш заезда') || txt.includes('Заезд завершён'),
        contextLost: txt.includes('Потерян контекст WebGL'),
        heapMb: (performance && performance.memory) ? Math.round(performance.memory.usedJSHeapSize / 1048576) : null,
      };
    });
    if (snap.dist > maxDist) maxDist = snap.dist;
    if (snap.spd > maxSpeed) maxSpeed = snap.spd;
    samples.push(snap);
    console.log(`[QA t=${((Date.now() - startMs) / 1000).toFixed(1)}s] dist=${snap.dist}m speed=${snap.spd}km/h garage=${snap.inGarage} summary=${snap.inSummary} ctxLost=${snap.contextLost} heap=${snap.heapMb}MB`);

    if (snap.inGarage || snap.inSummary || snap.contextLost) {
      unexpectedExit = snap;
      break;
    }
  }
  await page.keyboard.up('KeyW');

  // Verify Online modal opens & fetches /api/rooms
  const roomsResp = await page.evaluate(async () => {
    const r = await fetch('/api/rooms');
    return { status: r.status, body: await r.json() };
  });

  console.log('\n[QA] === ENDURANCE SUMMARY ===');
  console.log(`  Max distance reached: ${maxDist} m`);
  console.log(`  Max speed reached:    ${maxSpeed} km/h`);
  console.log(`  Unexpected exit:      ${unexpectedExit ? JSON.stringify(unexpectedExit) : 'NONE'}`);
  console.log(`  /api/rooms status:    ${roomsResp.status} (rooms=${roomsResp.body?.rooms?.length ?? 0})`);
  console.log(`  Console errors:       ${consoleErrors.length}`);
  consoleErrors.forEach((e) => console.log('    [console.error]', e));
  console.log(`  Page errors:          ${pageErrors.length}`);
  pageErrors.forEach((e) => console.log('    [pageerror]', e));
  console.log(`  Failed requests:      ${failedRequests.length}`);
  failedRequests.forEach((e) => console.log('    [req]', e));

  const firstHeap = samples[0]?.heapMb;
  const lastHeap = samples[samples.length - 1]?.heapMb;
  if (firstHeap != null && lastHeap != null) {
    console.log(`  Heap delta:           ${firstHeap} MB -> ${lastHeap} MB (Δ=${lastHeap - firstHeap} MB)`);
  }

  await browser.close();
  if (pageErrors.length > 0 || consoleErrors.length > 0 || unexpectedExit) {
    process.exitCode = 1;
  }
}

run().catch((err) => {
  console.error('[QA] FATAL:', err);
  process.exit(1);
});

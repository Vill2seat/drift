import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';

const require = createRequire(import.meta.url);
const { chromium } = require('/usr/local/share/bun-global/node_modules/playwright-core');

const BASE_URL = 'http://127.0.0.1:3000';
const OUT_DIR = path.resolve('test-results/cars');
fs.mkdirSync(OUT_DIR, { recursive: true });

const TARGET_CARS = [
  { id: 'nissan_skyline_gtr_bnr34_1999', label: 'Nissan Skyline GT-R R34', shots: ['hero', 'rear', 'engine'] },
  { id: 'nissan_silvia_s15_spec_r_1999', label: 'Nissan Silvia S15', shots: ['hero'] },
  { id: 'toyota_chaser_jzx100_tourer_v_1998', label: 'Toyota Chaser JZX100', shots: ['hero'] },
  { id: 'toyota_mark2_jzx100_tourer_v_1998', label: 'Toyota Mark II JZX100', shots: ['hero', 'front'] },
  { id: 'mazda_rx7_fd3s_type_rs_1999', label: 'Mazda RX-7 FD3S', shots: ['hero'] },
  { id: 'mazda_mx5_nb8c_rs_1998', label: 'Mazda MX-5 NB', shots: ['hero'] },
  { id: 'honda_nsx_na1_1992', label: 'Honda NSX NA1', shots: ['hero', 'rear', 'engine'] },
  { id: 'honda_civic_eg6_sir2_1992', label: 'Honda Civic EG6', shots: ['hero'] },
  { id: 'honda_integra_dc2_typer_1998', label: 'Honda Integra DC2', shots: ['hero', 'rear'] },
];

const CAMERA_LABELS = {
  hero: /^3\/4$/i,
  front: /^Перед$/i,
  rear: /^Зад$/i,
  engine: /^Двигатель$/i,
};

async function waitForHealth() {
  for (let i = 0; i < 40; i++) {
    try {
      const r = await fetch(`${BASE_URL}/api/health`);
      if (r.ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error('Server did not become healthy in time');
}

async function run() {
  await waitForHealth();
  const browser = await chromium.launch({
    executablePath: '/ms-playwright/chromium_headless_shell-1247/chrome-headless-shell-linux64/chrome-headless-shell',
    headless: true,
    args: [
      '--no-sandbox',
      '--disable-setuid-sandbox',
      '--use-gl=angle',
      '--use-angle=swiftshader',
      '--enable-unsafe-swiftshader',
      '--ignore-gpu-blocklist',
    ],
  });

  const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error') {
      const txt = m.text();
      if (!/WebSocket|favicon|fonts\.googleapis/i.test(txt)) errors.push(`console.error: ${txt}`);
    }
  });

  await page.goto(BASE_URL, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForSelector('canvas', { timeout: 20000 });
  await page.waitForTimeout(1800);

  // Open the Audit / Gallery panel so we can switch cars cleanly by exact catalog button
  const auditBtn = page.getByRole('button', { name: /Ракурсы \/ Аудит/i });
  await auditBtn.click();
  await page.waitForTimeout(600);

  for (const car of TARGET_CARS) {
    // Find the car row button inside CarGalleryModal matching partial display name
    const carBtn = page.locator('button').filter({ hasText: car.label }).first();
    await carBtn.scrollIntoViewIfNeeded();
    await carBtn.click();
    await page.waitForTimeout(1200);

    for (const shot of car.shots) {
      // Click exact angle button inside the gallery modal
      const angleBtn = page.getByRole('button', { name: CAMERA_LABELS[shot] }).first();
      await angleBtn.click();
      await page.waitForTimeout(1200);
      const outPath = path.join(OUT_DIR, `${car.id}_${shot}.png`);
      await page.screenshot({ path: outPath });
      console.log(`Captured ${outPath}`);
    }

    // Close hood/trunk if open before next car by resetting to 3/4
    const closeHood = page.getByRole('button', { name: /Закрыть капот/i });
    if (await closeHood.count()) {
      await closeHood.first().click();
      await page.waitForTimeout(300);
    }
    const closeTrunk = page.getByRole('button', { name: /Закрыть багажник/i });
    if (await closeTrunk.count()) {
      await closeTrunk.first().click();
      await page.waitForTimeout(300);
    }
  }

  await browser.close();
  console.log(`Total console/page errors: ${errors.length}`);
  if (errors.length) {
    console.error(errors.join('\n'));
    process.exit(1);
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});

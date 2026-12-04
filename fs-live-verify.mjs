#!/usr/bin/env node
/** Live-site touch verification + screenshot for FishSlop on GitHub Pages. */
import { chromium } from 'playwright';

const W = Number(process.env.W ?? 390);
const H = Number(process.env.H ?? 844);
const MODE = process.env.MODE ?? 'play';
const OUT = process.env.OUT ?? '/workspace/shots/live.png';
const URL = `https://netgamer.github.io/fish_slop/?quality=low&scale=${process.env.SCALE ?? 0.2}`;

const browser = await chromium.launch({
  headless: true,
  executablePath: '/workspace/.tools/pw-browsers/chromium_headless_shell-1228/chrome-headless-shell-linux64/chrome-headless-shell',
  args: ['--no-sandbox', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader', '--use-angle=swiftshader'],
});
const ctx = await browser.newContext({
  viewport: { width: W, height: H }, deviceScaleFactor: 1, isMobile: true, hasTouch: true,
  userAgent: 'Mozilla/5.0 (Linux; Android 14; SM-S918N) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Mobile Safari/537.36',
});
const page = await ctx.newPage();
page.setDefaultTimeout(180000);
const errors = [];
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
const cdp = await ctx.newCDPSession(page);
const touch = (type, points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points });
const results = [];
const check = (name, ok, detail = '') => results.push({ name, ok, detail });

await page.goto(URL, { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.waitForTimeout(1200);
await page.evaluate(() => localStorage.clear());
await page.reload({ waitUntil: 'domcontentloaded', timeout: 120000 });
await page.waitForTimeout(1500);

check('title loads', (await page.locator('#logo').textContent()).toLowerCase().includes('fish'));
check('touch guide on mobile', await page.locator('.touch-keys').isVisible());
check('no day/night control', (await page.locator('#btn-night').count()) === 0);

await page.locator('#btn-dive').tap();
await page.waitForTimeout(1500);
check('three action keys', (await page.locator('.tbtn').count()) === 3);
check('no rise/dive keys', (await page.locator('.tbtn[data-hold="rise"], .tbtn[data-hold="dive"]').count()) === 0);
check('feed key is large', (await page.locator('.tbtn.feed').boundingBox()).height >= 60);

// Joystick: finger lands on open water above the resting ring.
const start = await page.evaluate(() => ({ ...window.__fishslop.sim.sub.pos }));
await touch('touchStart', [{ x: 84, y: H - 220, id: 1 }]);
await page.waitForTimeout(120);
const moved = await page.locator('#stick').boundingBox();
await touch('touchMove', [{ x: 84, y: H - 290, id: 1 }]);
await page.waitForTimeout(1100);
await touch('touchEnd', []);
await page.waitForTimeout(150);
const end = await page.evaluate(() => ({ ...window.__fishslop.sim.sub.pos }));
check('floating stick follows the thumb', Math.abs(moved.y + moved.height / 2 - (H - 220)) < 90, JSON.stringify(moved));
check('stick moves the sub', Math.hypot(end.x - start.x, end.z - start.z) > 1.2, Math.hypot(end.x - start.x, end.z - start.z).toFixed(2));

// Camera drag then stick climbs/dives.
const y0 = await page.evaluate(() => window.__fishslop.sim.sub.pos.y);
await touch('touchStart', [{ x: W - 60, y: H * 0.35, id: 2 }]);
for (let i = 1; i <= 6; i++) await touch('touchMove', [{ x: W - 60, y: H * 0.35 + i * 12, id: 2 }]);
await touch('touchEnd', []);
await page.waitForTimeout(120);
const pitch = await page.evaluate(() => window.__fishslop.world.cam.pitch);
await touch('touchStart', [{ x: 84, y: H - 220, id: 3 }]);
await touch('touchMove', [{ x: 84, y: H - 290, id: 3 }]);
await page.waitForTimeout(1400);
await touch('touchEnd', []);
const y1 = await page.evaluate(() => window.__fishslop.sim.sub.pos.y);
check('open-water drag tilts the camera', pitch > 0.3, `pitch ${pitch.toFixed(2)}`);
check('stick follows the view down', y1 < y0 - 0.8, `${y0.toFixed(1)} → ${y1.toFixed(1)}`);

// Feed, ping, boost.
const feed = await page.locator('.tbtn.feed').boundingBox();
await touch('touchStart', [{ x: feed.x + 40, y: feed.y + 30, id: 4 }]);
await page.waitForTimeout(700);
await touch('touchEnd', []);
check('feed drops pellets', (await page.evaluate(() => window.__fishslop.sim.stats.pelletsDropped)) > 2);
const ping = await page.locator('.tbtn.sonar').boundingBox();
await touch('touchStart', [{ x: ping.x + 20, y: ping.y + 20, id: 5 }]);
await touch('touchEnd', []);
await page.waitForTimeout(150);
check('ping fires sonar', (await page.evaluate(() => window.__fishslop.sim.sonarCooldown)) > 0);
const boost = await page.locator('.tbtn.boost').boundingBox();
await touch('touchStart', [{ x: 84, y: H - 220, id: 6 }, { x: boost.x + 20, y: boost.y + 20, id: 7 }]);
await touch('touchMove', [{ x: 84, y: H - 280, id: 6 }, { x: boost.x + 20, y: boost.y + 20, id: 7 }]);
await page.waitForTimeout(800);
check('boost key engages', await page.evaluate(() => window.__fishslop.sim.sub.boosting));
await touch('touchEnd', []);

// Dock
await page.locator('#btn-dock').tap();
check('dock opens by tap', await page.locator('#shop').isVisible());
await page.locator('#btn-shop-close').tap();
check('dock closes by tap', !(await page.locator('#shop').isVisible()));

check('depth readout', /^\d+ m$/.test((await page.locator('#depth').textContent()).trim()));

if (MODE === 'deep') {
  await page.evaluate(() => {
    const h = window.__fishslop;
    const pick = (k) => h.sim.megafauna.find((m) => m.kind === k);
    const whale = pick('whale'), manta = pick('manta'), shark = pick('shark');
    const hold = (m, x, y, z, hd) => { m.pos.set(x, y, z); m.wander.set(x, y, z); m.timer = 999; m.heading = hd; m.vel.set(0, 0, 0); };
    h.sim.sub.pos.set(62, -90, -70);
    h.sim.sub.heading = 0;
    h.world.cam.yaw = 0;
    h.world.cam.pitch = 0.18;
    h.world.cam.distance = 14;
    hold(whale, 55, -94, -93, 0.7);
    hold(manta, 72, -82, -88, 2.2);
    hold(shark, 48, -97, -97, -0.2);
  });
  await page.waitForTimeout(2200);
}
if (MODE === 'landscape') {
  await page.evaluate(() => { document.querySelectorAll('#toasts .toast, #floaters .floater').forEach((e) => e.remove()); });
}
await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(1)))));
await page.waitForTimeout(500);
await page.screenshot({ path: OUT, timeout: 180000 });
const state = await page.evaluate(() => ({
  mode: window.__fishslop.mode, depth: Math.round(40 - window.__fishslop.sim.sub.pos.y),
  calls: window.__fishslop.render.calls, megafauna: window.__fishslop.sim.megafauna.map((m) => m.kind),
}));
console.log(JSON.stringify({ out: OUT, ok: results.every((r) => r.ok), errors, results, state }, null, 1));
await browser.close();

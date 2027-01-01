// Plays the game in a real browser. Every test stands for something a tester stumbled over.
// Run it with: npm run build && npm run test:browser   (needs Playwright with Chromium, installed globally)
import assert from 'node:assert/strict';
import { execSync, spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { after, before, test } from 'node:test';

const { chromium, devices } = createRequire(execSync('npm root -g').toString().trim() + '/')('playwright');
const PORT = 4379, URL = `http://127.0.0.1:${PORT}/`, STATIONS = `${URL}#view=operation`, PICTURES = process.env.PICTURES;
if (PICTURES) mkdirSync(PICTURES, { recursive: true });
let server, browser;

before(async () => {
  server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', ...(process.env.DIST ? ['--outDir', process.env.DIST] : []), '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'], { stdio: 'ignore' });
  for (let i = 0; i < 60; i++) { if (await fetch(URL).then(r => r.ok, () => false)) break; await new Promise(r => setTimeout(r, 250)); }
  browser = await chromium.launch({ channel: 'chromium', args: ['--ignore-gpu-blocklist', '--enable-gpu', ...(process.env.GRAPHICS === 'vulkan' ? ['--use-angle=vulkan', '--enable-features=Vulkan'] : ['--use-angle=gl-egl'])] });
});
after(async () => { await browser?.close(); server?.kill('SIGKILL'); });

const PHONE = devices['Pixel 7'];
const LANDSCAPE = { ...PHONE, viewport: { width: 863, height: 360 }, screen: { width: 915, height: 412 } };

async function play(name, options, steps) {
  const c = await browser.newContext({ locale: 'en-GB', ...options }), p = await c.newPage(), errors = [];
  p.on('pageerror', e => errors.push(e.message));
  p.setDefaultTimeout(8000);
  await p.goto(options.start ?? STATIONS);
  if (!options.start) await p.waitForFunction(() => document.querySelectorAll('[data-send-home]').length === 4);
  // Find and measure in one go, or the screen redraws in between
  const place = async s => {
    await p.locator(`${s}:visible`).first().waitFor();
    return p.evaluate(s => {
      const e = [...document.querySelectorAll(s)].find(x => x.checkVisibility());
      e.scrollIntoView({ block: 'center' });
      const r = e.getBoundingClientRect();
      return [r.x + r.width / 2, r.y + r.height / 2];
    }, s);
  };
  const g = {
    p,
    async tap(s) { const [x, y] = await place(s); await (options.hasTouch ? p.touchscreen.tap(x, y) : p.mouse.click(x, y)); await p.waitForTimeout(150); },
    async swipe(s, dy) {
      const [x, y] = await place(s), cdp = await c.newCDPSession(p);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
      for (let i = 1; i <= 8; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y + (dy * i) / 8 }] });
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      // The page keeps rolling after a swipe. Only when it stands still the next tap hits
      await p.evaluate(async () => { for (let y = NaN, idle = 0; idle < 8; idle = scrollY === y ? idle + 1 : 0, y = scrollY) await new Promise(r => requestAnimationFrame(r)); });
    },
    /** Twice in quick succession on the same spot. */
    async twice(s, ms = 120) { const [x, y] = await place(s); for (const i of [0, 1]) { await p.mouse.click(x, y); if (!i) await p.waitForTimeout(ms); } await p.waitForTimeout(200); },
    text: s => p.locator(`${s}:visible`).first().innerText(),
    count: s => p.locator(s).count(),
    picture: n => PICTURES && p.screenshot({ path: `${PICTURES}/${name}-${n}.png` }),
  };
  try { await steps(g); } catch (e) { await g.picture('error'); throw e; } finally { await c.close(); }
  assert.deepEqual(errors, [], 'Errors in the browser');
}
const press = (g, key, n = 1) => (async () => { for (let i = 0; i < n; i++) await g.p.keyboard.press(key); })();
/** Who is here or was called. Help takes a while to arrive. */
const helpers = async g => (await g.count('#operation [data-send-home]')) + (await g.count('#operation .still-coming'));

test('Phone: swiping sets nothing off, tapping does', () => play('swipe', PHONE, async g => {
  for (const s of ['[data-send="Grill"]', '[data-send-home]', '#operation [data-reorder]', '[data-device="Grill"]']) await g.swipe(s, -160);
  assert.equal(await helpers(g), 4);
  assert.equal(await g.count('.my-own'), 0);
  assert.equal(await g.count('.device.close'), 0);
  await g.tap('[data-send="Grill"]');
  assert.equal(await helpers(g), 5);
  await g.picture('portrait');
}));

test('«Start over» asks first and keeps the crowd', () => play('restart', {}, async g => {
  await g.tap('[data-crowd="many"]');
  await g.tap('[data-send="Grill"]');
  await g.tap('[data-restart]');
  assert.equal(await helpers(g), 5);
  assert.match(await g.text('[data-restart]'), /Really/);
  await g.p.waitForTimeout(700);
  await g.tap('[data-restart]');
  await g.p.waitForTimeout(400);
  assert.equal(await helpers(g), 4);
  assert.equal(await g.p.getAttribute('[data-crowd="many"]', 'aria-pressed'), 'true');
}));

test('A double click on «Start over» does not delete the evening', () => play('double-click', {}, async g => {
  await g.tap('[data-send="Grill"]');
  await g.twice('[data-restart]');
  assert.equal(await helpers(g), 5);
}));

test('Moving somebody with a double tap does not hit the button that is there afterwards', () => play('move', {}, async g => {
  await g.tap('[data-crowd="none"]');
  for (const ms of [40, 120, 250]) {
    await g.tap('#operation [data-choose="Mia"]');
    await g.twice('#operation [data-move]', ms);
    assert.equal(await helpers(g), 4, `gap ${ms} ms`);
    assert.equal(await g.p.locator('#notice').isVisible(), false);
    await g.p.waitForTimeout(500);
  }
}));

test('With the keyboard alone: the focus stays, even if the screen redraws', () => play('keyboard', {}, async g => {
  await g.tap('[data-crowd="none"]');
  await g.p.locator('#operation [data-send="Grill"]').focus();
  await g.p.waitForTimeout(2500);
  await press(g, 'Enter', 2);
  await g.p.waitForTimeout(300);
  assert.equal(await helpers(g), 6);
  await g.p.locator('#operation [data-more="count"]').focus();
  await press(g, 'Enter', 3);
  await g.p.waitForTimeout(200);
  assert.match(await g.text('[data-device=guest]'), /Burgers[^\d]*4/);
}));

test('Settings: an old error disappears as soon as the value is right', () => play('settings', {}, async g => {
  await g.tap('#operation [data-tablet="limits"]');
  const set = async (n, v) => { await g.p.locator(`#operation [name=${n}]`).fill(String(v)); await g.tap('#operation form [type=submit]'); return g.text('#operation .submit [role=status]'); };
  assert.match(await set('bunsMinimum', 4), /from now on/);
  assert.match(await set('bunsMinimum', 99), /upper one/);
  assert.match(await set('bunsMinimum', 4), /from now on/);
  assert.match(await set('keepWarmSeconds', 360000), /2 hours/);
}));

test('Ledger: whoever reads further down does not lose their place', () => play('ledger', PHONE, async g => {
  for (const s of ['[data-crowd="rush"]', '[data-speed="15"]']) await g.tap(s);
  await g.p.waitForTimeout(5000);
  await g.tap('[data-view="backstage"]');
  await g.p.waitForTimeout(300);
  await g.swipe('.log', -250);
  await g.p.waitForTimeout(1500); // let it roll out
  const top = () => g.p.locator('.log').evaluate(l => { const r = l.getBoundingClientRect(); return [l.scrollTop, [...l.children].find(e => e.getBoundingClientRect().bottom > r.top + 2).dataset.position]; });
  const before = await top();
  assert.ok(before[0] > 150, `only rolled ${before[0]} px`);
  await g.p.waitForTimeout(3000);
  assert.deepEqual(await top(), before);
  await g.picture('read');
  await g.tap('[data-new-entries]');
  await g.p.waitForTimeout(300);
  assert.equal((await top())[0], 0);
}));

test('Nothing sticks out at the side, not even when it is narrow and the team is full', () => play('width', {}, async g => {
  for (let i = 0; i < 12; i++) await g.tap(`[data-send="${['Buns', 'Grill', 'Assembly', 'Service'][i % 4]}"]`);
  await g.p.waitForTimeout(1500);
  for (const width of [320, 412, 700, 1100, 1400]) {
    await g.p.setViewportSize({ width, height: 800 });
    for (const a of ['operation', 'backstage', 'restaurant']) {
      await g.tap(`[data-view="${a}"]`);
      await g.p.waitForTimeout(250);
      if (width === 320) await g.picture(`320-${a}`);
      const excess = await g.p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      assert.ok(excess <= 1, `${a} at ${width} px: ${excess} px too wide`);
    }
  }
}));

test('3D: the terminal stays open when you order more right away. Before the order it does not exist yet', () => play('again', {}, async g => {
  await g.p.waitForTimeout(1500);
  await g.tap('[data-view="restaurant"]');
  await g.p.waitForSelector('.loading', { state: 'hidden', timeout: 30000 });
  await g.tap('[data-open-panel="terminal"]');
  await g.tap('#restaurant [data-reorder]');
  await g.p.waitForTimeout(600);
  await g.tap('#restaurant [data-self]');
  await g.p.waitForTimeout(2800);
  assert.equal(await g.p.locator('#restaurant [data-reorder]').isVisible(), true);
  await g.p.locator('.rewind input').evaluate(e => { e.value = '0'; e.dispatchEvent(new Event('input')); });
  await g.p.waitForTimeout(200);
  await g.tap('[data-close-panel="terminal"]');
  assert.match(await g.text('#my-burger'), /Nothing was ordered yet/);
}));

test('3D: the memory on the graphics card does not grow with the number of guests', () => play('memory', {}, async g => {
  await g.p.evaluate(() => {
    window.buffers = 0;
    const P = WebGL2RenderingContext.prototype, { createBuffer: c, deleteBuffer: d } = P;
    P.createBuffer = function () { window.buffers++; return c.call(this); };
    P.deleteBuffer = function (x) { if (x) window.buffers--; return d.call(this, x); };
  });
  for (const s of ['[data-crowd="rush"]', '#operation [data-mode="Automatic"]', '[data-speed="15"]', '[data-view="restaurant"]']) await g.tap(s);
  await g.p.waitForSelector('.loading', { state: 'hidden', timeout: 30000 });
  // After about 24 different looks every shape has been built once
  await g.p.waitForTimeout(40000);
  const before = await g.p.evaluate(() => window.buffers);
  await g.p.waitForTimeout(25000);
  const after_ = await g.p.evaluate(() => window.buffers);
  assert.ok(after_ - before < 250 && after_ < 1800, `${before} → ${after_} buffers`);
}));

for (const [seed, o] of [[1, {}], [2, PHONE], [3, LANDSCAPE]]) {
  test(`Monkey test: wild tapping, seed ${seed}`, () => play(`monkey${seed}`, { ...o, locale: seed === 2 ? 'de-CH' : 'en-GB' }, async g => {
    let a = seed;
    const z = () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    const trail = [], end = Date.now() + Number(process.env.MONKEY_SECONDS || 20) * 1000;
    while (Date.now() < end) {
      const target = await g.p.evaluate(([r1, r2, r3]) => {
        if (r3 < 0.06) { const s = document.querySelector('.rewind input'); if (s.checkVisibility()) { s.value = String(Math.floor(r1 * 1001)); s.dispatchEvent(new Event('input')); } return null; }
        if (r3 < 0.12) { const l = [...document.querySelectorAll('form input')].filter(e => e.checkVisibility()); if (l.length) l[Math.floor(r1 * l.length)].value = ['', '-5', '0', '1e5', '3.7', '999999999', '60', '2'][Math.floor(r2 * 8)]; return null; }
        const kinds = {};
        for (const e of document.querySelectorAll('button:not([data-language]), .device, canvas, li[data-position], #close')) if (e.checkVisibility()) (kinds[Object.keys(e.dataset)[0] ?? e.tagName] ??= []).push(e);
        const l = Object.values(kinds)[Math.floor(r1 * Object.keys(kinds).length)], e = l[Math.floor(r2 * l.length)];
        e.scrollIntoView({ block: 'center' });
        const r = e.getBoundingClientRect(), middle = (from, length, until) => Math.max(1, Math.min(until - 2, from + length / 2));
        return { x: middle(r.x, r.width, innerWidth), y: middle(r.y, r.height, innerHeight), what: JSON.stringify({ ...e.dataset }) };
      }, [z(), z(), z()]);
      if (!target) continue;
      trail.push(target.what);
      for (let i = z() < 0.15 ? 3 : 1; i; i--) await (o.hasTouch ? g.p.touchscreen.tap(target.x, target.y) : g.p.mouse.click(target.x, target.y));
      if (z() < 0.05) await g.p.keyboard.press(['Tab', 'Enter', 'Escape', ' '][Math.floor(z() * 4)]);
      await g.p.waitForTimeout(20 + z() * 40);
      if (trail.length % 10) continue;
      const wrong = await g.p.evaluate(() => (document.body.innerText.match(/.{0,40}(NaN|undefined|null|Infinity|\[object).{0,40}/) || [])[0]);
      assert.equal(wrong, undefined, `after ${trail.slice(-6).join(' ')}`);
    }
    // After that the kitchen is still running
    await g.p.keyboard.press('Escape');
    if (await g.p.locator('[data-live]').isVisible()) await g.tap('[data-live]');
    await g.p.evaluate(() => scrollTo(0, 0));
    await g.tap('[data-view="operation"]');
    await g.tap('[data-speed="6"]');
    const clock = () => g.p.locator('#clock').textContent(), u = await clock();
    await g.p.waitForTimeout(1500);
    assert.notEqual(await clock(), u);
  }));
}

test('Pause: the terminal says so, and one tap lets the kitchen go on', () => play('pause', {}, async g => {
  await g.tap('[data-speed="0"]');
  await g.tap('#operation [data-reorder]');
  assert.match(await g.text('[data-device=guest]'), /paused/);
  await g.p.waitForTimeout(500);
  await g.tap('#operation .thanks [data-speed]');
  assert.equal(await g.p.getAttribute('.topbar [data-speed="6"]', 'aria-pressed'), 'true');
  await g.p.waitForSelector('#operation .table-button', { timeout: 9000 });
}));

test('Rush: other orders take nothing away from you, your own burger stays in view until it is at your number', () => play('own', {}, async g => {
  await g.tap('[data-speed="15"]');
  await g.tap('[data-crowd="rush"]');
  for (let i = 0; i < 2; i++) await g.tap('#operation [data-more="count"]');
  for (let i = 0; i < 12; i++) { await g.p.waitForTimeout(300); assert.match(await g.text('#operation [data-reorder]'), /Order 3 burgers with number \d+/); }
  await g.tap('#operation [data-reorder]');
  const nr = (await g.text('[data-device=guest]')).match(/O-\d+/)[0];
  assert.match(await g.p.locator('[data-device=status] .mine').innerText(), new RegExp(nr));
  assert.match(await g.text('#my-burger'), new RegExp(`${nr}[^]*3 burgers[^]*Toast[^]*Bring`));
  await g.picture('strip');
  await g.p.waitForFunction(() => /Enjoy/.test(document.querySelector('#my-burger').innerText), null, { timeout: 60000 });
  assert.match(await g.text('#my-burger'), /worked on it/);
  await g.picture('served');
}));

test('The chosen number stays free while you are thinking', () => play('reserved', {}, async g => {
  await g.tap('#operation [data-tablet="limits"]');
  await g.p.locator('#operation [name=numberStands]').fill('2');
  await g.tap('#operation form [type=submit]');
  await g.tap('#operation [data-more="count"]');
  const number = (await g.text('#operation .table-button b')).trim();
  await g.tap('[data-crowd="rush"]');
  await g.tap('[data-speed="15"]');
  await g.p.waitForFunction(() => document.querySelectorAll('.tables .table:not(.free)').length === 1, null, { timeout: 15000 });
  await g.p.waitForTimeout(3000);
  assert.equal((await g.text('#operation .table-button b')).trim(), number);
  await g.tap('#operation [data-reorder]');
  assert.match(await g.text('[data-device=guest]'), new RegExp(`number ${number}`, 'i'));
}));

test('Fewer number stands: the ones that were removed disappear, the terminal does not offer them any more', () => play('tables', {}, async g => {
  await g.tap('[data-crowd="none"]');
  await g.tap('#operation [data-number-choice]');
  await g.p.waitForTimeout(300);
  await g.tap('#operation [data-device=guest] [data-stand="12"]');
  await g.p.waitForTimeout(300);
  assert.match(await g.text('#operation .table-button'), /12/);
  await g.tap('#operation [data-tablet="limits"]');
  await g.p.locator('#operation [name=numberStands]').fill('5');
  await g.tap('#operation form [type=submit], #operation form button:not([type=button]):not([data-tablet])');
  await g.p.waitForTimeout(300);
  assert.equal(await g.count('.tables .table'), 5);
  await g.tap('#operation [data-reorder]');
  assert.match(await g.text('[data-device=guest]'), /Thank you/);
}));

test('Choosing a number: as a button, with a number field in the hall, or by tapping a table', () => play('number-choice', PHONE, async g => {
  await g.tap('[data-crowd="rush"]');
  await g.tap('[data-speed="15"]');
  await g.p.waitForFunction(() => document.querySelectorAll('.tables .table:not(.free)').length >= 3, null, { timeout: 15000 });
  await g.tap('[data-speed="0"]');
  await g.p.waitForTimeout(2000);
  await g.tap('#operation [data-number-choice]');
  await g.p.waitForTimeout(300);
  await g.picture('plan');
  assert.ok(await g.count('.table-plan button:disabled') >= 3);
  await g.tap('.table-plan button:not(:disabled)');
  await g.p.waitForTimeout(300);
  const nr = (await g.text('#operation .table-button b')).trim();
  await g.tap('#operation [data-reorder]');
  assert.match(await g.text('[data-device=guest]'), new RegExp(`number ${nr}`, 'i'));
  // Whoever orders again takes another number
  await g.p.waitForTimeout(600);
  await g.tap('#operation [data-self]');
  assert.notEqual((await g.text('#operation .table-button b')).trim(), nr);
  // Tap it in the hall
  await g.p.waitForTimeout(500);
  await g.tap('.tables .table.free');
  assert.match(await g.text('#notice'), /You take number \d+/);
  await g.p.waitForTimeout(900);
  await g.tap('.tables .table:not(.free):not(.my-table)');
  assert.match(await g.text('#notice'), /out already/);
  // Large hall: number field
  await g.tap('#operation [data-tablet="limits"]');
  await g.p.locator('#operation [name=numberStands]').fill('150');
  await g.tap('#operation form [type=submit]');
  await g.p.waitForTimeout(500);
  await g.tap('#operation [data-number-choice]');
  await g.p.waitForTimeout(300);
  for (const z of '137') await g.tap(`#operation [data-digit="${z}"]`);
  await g.picture('digits');
  await g.tap('#operation .digits .ok');
  assert.equal((await g.text('#operation .table-button b')).trim(), '137');
}));

for (const [role, expected] of [['Buns', /You put \d+ buns? into the toaster/], ['Grill', /You put/], ['Assembly', /You make/], ['Service', /You hand over/]]) {
  test(`Taking over yourself: ${role}. The screen says everything you need, and the kitchen keeps up`, () => play(`role-${role}`, role === 'Grill' ? PHONE : {}, async g => {
    await g.tap('[data-crowd="many"]');
    await g.tap(`[data-role="${role}"]`);
    await g.tap('[data-speed="15"]');
    const end = Date.now() + 45000;
    let handled = 0;
    while (Date.now() < end && handled < 6) {
      const can = await g.p.evaluate(() => { const b = document.querySelector('#shift .button:not(:disabled)'); return !!b && !document.querySelector('.hand.works'); });
      if (can) await g.tap('#shift .button:not(:disabled)').catch(() => {});
      await g.p.waitForTimeout(120);
      handled = Number((await g.text('#shift .summary b')));
    }
    await g.picture('work');
    assert.ok(handled >= 4, `only ${handled} things done`);
    await g.tap('[data-view="backstage"]');
    await g.p.waitForTimeout(300);
    const log = await g.p.locator('.log').innerText();
    assert.match(await g.p.locator('.log').evaluate(l => [...l.querySelectorAll('li')].filter(x => /You /.test(x.innerText)).map(x => x.innerText).join()), expected);
    assert.ok(log.length > 200);
  }));
}

test('At service yourself: it says what you wait for, what you carry and when you are back', () => play('service-says', PHONE, async g => {
  const says = pattern => g.p.waitForFunction(m => new RegExp(m).test(document.querySelector('.hand').innerText), pattern, { timeout: 60000, polling: 50 });
  await g.tap('[data-crowd="rush"]');
  await g.tap('[data-role="Service"]');
  // Sometimes the first order has a number, sometimes it is takeaway
  await says('You are waiting for the kitchen.*(number \\d+|O-\\d+), \\d of \\d done');
  await g.p.locator('#shift [data-button^=HandOverOrder]').first().waitFor({ timeout: 60000 });
  await g.tap('#shift [data-button^=HandOverOrder]');
  // One tap. After that you only carry it, and nothing has to be tapped for that
  await says('You take O-\\d+ to (number \\d+|the pickup counter)');
  await says('O-\\d+ is handed over, for (number \\d+|the pickup counter). Back in');
  await g.tap('[data-end-role]');
  assert.match(await g.text('#notice'), /Your shift: 1 thing/);
}));

test('Nothing overlaps or is missing on any monitor, not even in a rush and in narrow windows', () => play('monitors', {}, async g => {
  await g.tap('[data-crowd="rush"]');
  await g.tap('[data-speed="15"]');
  await g.tap('[data-send="Assembly"]');
  for (let round = 0; round < 4; round++) {
    await g.p.waitForTimeout(3500);
    for (const width of [412, 1120, 1366, 1800]) {
      await g.p.setViewportSize({ width, height: 900 });
      await g.p.waitForTimeout(150);
      const bad = await g.p.evaluate(() => [...document.querySelectorAll('#operation .monitor .screen')].flatMap(e => {
        const r = e.getBoundingClientRect(), name = e.querySelector('.head b').textContent, k = [...e.querySelectorAll('.row, .card, h3, .button, .empty, .supply')].map(x => ({ x, r: x.getBoundingClientRect() }));
        const outside = k.filter(({ r: q }) => q.bottom > r.bottom + 2 || q.right > r.right + 2).map(({ x }) => `${name}: ${x.className} sticks out`);
        const overlapping = k.flatMap((a, i) => k.slice(i + 1).filter(b => !a.x.contains(b.x) && !b.x.contains(a.x) && Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left) > 3 && Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top) > 3).map(b => `${name}: ${a.x.className || a.x.tagName} over ${b.x.className || b.x.tagName}`));
        return [...outside, ...overlapping];
      }));
      if (bad.length) await g.picture(`${width}`);
      assert.deepEqual(bad, [], `at ${width} px`);
    }
  }
}));

test('Twenty people at one station: the rest is a number, nothing overflows', () => play('full', {}, async g => {
  await g.tap('[data-crowd="none"]');
  await g.tap('#operation [data-tablet="automation"]');
  await g.p.locator('#operation [name=staffMaximum]').fill('40');
  await g.tap('#operation form [type=submit]');
  await g.tap('#operation [data-tablet="team"]');
  await g.tap('[data-speed="15"]');
  // At most eight are on the way at once, and it takes them a while
  for (const n of [8, 8, 3]) {
    const before = await g.p.evaluate(() => Number(document.querySelector('#operation .many b')?.textContent ?? 1));
    for (let i = 0; i < n; i++) await g.tap('[data-send="Assembly"]');
    await g.p.waitForFunction(z => Number(document.querySelector('#operation .many b')?.textContent) === z, before + n, { timeout: 20000 });
  }
  assert.match(await g.text('#operation .many'), /20/);
  assert.equal(await g.count('[data-station="Assembly"] .figure'), 5);
  assert.match(await g.text('[data-station="Assembly"] .rest'), /15/);
  await g.picture('twenty');
}));

test('Guest: two orders are both in the strip, folded up it stays within reach', () => play('two', PHONE, async g => {
  await g.tap('[data-crowd="none"]');
  await g.tap('#operation [data-reorder]');
  const first = (await g.text('#operation .number')).trim();
  await g.p.waitForTimeout(600);
  await g.tap('#operation [data-self]');
  await g.p.waitForTimeout(600);
  await g.tap('#operation [data-reorder]');
  const second = (await g.text('#operation .number')).trim();
  assert.notEqual(first, second);
  assert.match(await g.text('#my-burger'), new RegExp(`^${first}[^]*about \\d+ min[^]*${second}`));
  await g.picture('strip');
  await g.tap('[data-close-strip]');
  assert.match(await g.text('#my-burger'), new RegExp(`^${first} about`));
  await g.tap('[data-open-strip]');
  await g.tap('[data-speed="15"]');
  await g.p.waitForFunction(nr => document.querySelector('#notice').textContent.includes(`${nr} is on your table`), first, { timeout: 40000 });
  await g.p.waitForTimeout(300);
  assert.match(await g.text('#my-burger'), new RegExp(`^${second}`));
}));

test('Guest: takeaway needs no number, and when all numbers are out you still order right away', () => play('takeaway', PHONE, async g => {
  await g.tap('[data-crowd="rush"]');
  await g.tap('#operation [data-how="takeaway"]');
  assert.equal(await g.count('#operation .table-button'), 0);
  await g.tap('#operation [data-reorder]');
  assert.match(await g.text('[data-device=guest]'), /to take away/);
  await g.picture('ordered');
  await g.tap('[data-speed="15"]');
  await g.p.waitForFunction(() => /pickup counter|Please pick up/.test(document.querySelector('#my-burger').innerText), null, { timeout: 90000 });
  await g.p.waitForFunction(() => /All numbers are out/.test(document.querySelector('[data-device=guest]').innerText), null, { timeout: 120000 });
  await g.picture('full');
  await g.tap('#operation [data-reorder]');
  assert.match(await g.text('[data-device=guest]'), /Your number/);
}));

test('Sold out: the sign is at the terminal, you reorder on the tablet, and after that it goes on', () => play('storage', PHONE, async g => {
  await g.tap('#operation [data-tablet="limits"]');
  await g.p.locator('#operation [name=deliverySeconds]').fill('300');
  await g.p.locator('#operation [name=numberStands]').fill('60');
  await g.p.locator('#operation [name=terminals]').fill('6');
  await g.tap('#operation form [type=submit]');
  await g.tap('#operation [data-tablet="team"]');
  await g.tap('[data-crowd="rush"]');
  for (let i = 0; i < 4; i++) await g.tap('[data-bus]');
  await g.tap('[data-speed="15"]');
  await g.p.waitForSelector('#operation .sign', { timeout: 90000 });
  assert.match(await g.text('.storage'), /Sold out/);
  await g.picture('sign');
  await g.tap('#operation [data-supplies]');
  assert.match(await g.text('.storage'), /Delivery in \d/);
  await g.p.waitForFunction(() => !document.querySelector('#operation .sign'), null, { timeout: 60000 });
  assert.match(await g.text('.storage'), /\d+ burgers/);
}));

for (const [name, o] of [['shift', {}], ['shift-phone', PHONE]]) {
  test(`A shift on the clock (${name}): start it, end it early, read the summary while the clock stands still`, () => play(name, { ...o, start: `${URL}#crowd=many&speed=15` }, async g => {
    await g.p.waitForSelector('.loading', { state: 'hidden', timeout: 30000 });
    if (o.hasTouch) await g.tap('[data-desk]');
    await g.tap('.desk [data-start-shift]');
    await g.p.waitForFunction(() => /left 2\d:\d\d/.test(document.querySelector('.desk').innerText), null, { timeout: 5000 });
    await g.p.waitForTimeout(15000);
    await g.picture('desk');
    await g.tap('.desk [data-end-shift]');
    await g.p.waitForSelector('#shift-summary h2');
    assert.match(await g.text('#shift-summary'), /Too short for a rating/);
    assert.match(await g.text('#shift-summary'), /Groups served\s+\d+/);
    await g.picture('card');
    const time = () => g.p.textContent('#clock'), clock = await time();
    await g.p.waitForTimeout(800);
    assert.equal(await time(), clock);
    await g.tap('[data-close-summary]');
    assert.equal(await g.p.locator('#shift-summary').isVisible(), false);
    await g.p.waitForTimeout(800);
    assert.notEqual(await time(), clock);
  }));
}

test('A whole shift: stars and advice, follow the advice right away, then start fresh and compare', () => play('whole-shift', { start: `${URL}#crowd=rush&speed=15` }, async g => {
  await g.p.waitForSelector('.loading', { state: 'hidden', timeout: 30000 });
  await g.tap('.desk [data-start-shift]');
  assert.match(await g.text('#shift-status'), /Shift (30|29):/);
  // Choosing the same place again changes nothing
  await g.tap('.desk [data-size="12"]');
  assert.match(await g.text('#notice'), /12 tables already/);
  let goodbye = false;
  for (let i = 0; i < 1200 && !(await g.p.locator('#shift-summary').isVisible()); i++) { if (!goodbye && (await g.count('.flags span'))) { goodbye = true; await g.picture('goodbye'); } await g.p.waitForTimeout(150); }
  assert.ok(goodbye, 'Nobody said goodbye');
  assert.match(await g.text('#shift-summary'), /For the next star/);
  await g.picture('card');
  await g.tap('#shift-summary [data-advice-deed]');
  assert.match(await g.text('#shift-summary .advice'), /on its way|Done|are ordered/);
  await g.tap('#shift-summary [data-fresh]');
  await g.p.waitForFunction(() => /Shift (30|29):/.test(document.querySelector('#shift-status').textContent) && document.querySelector('#clock').textContent < '12:02', null, { timeout: 5000 });
  assert.equal(await g.p.locator('#shift-summary').isVisible(), false);
}));

for (const [name, o] of [['main', {}], ['main-phone', PHONE]]) {
  test(`Main view (${name}): everything in view, the desk sends buses, rebuilds and calls people`, () => play(name, { ...o, start: URL }, async g => {
    await g.p.waitForSelector('.loading', { state: 'hidden', timeout: 30000 });
    if (o.hasTouch) await g.tap('[data-desk]');
    await g.tap('.desk [data-size="150"]');
    await g.p.waitForFunction(() => document.querySelectorAll('.bottom-bar .ls')[2].innerText.includes(innerWidth > 900 ? '20' : 'waiting'), null, { timeout: 8000 });
    await g.tap('.desk [data-mode="Automatic"]');
    await g.tap('.desk [data-bus="3"]');
    assert.match(await g.text('#notice'), /3 coaches/);
    await g.p.waitForFunction(() => /\d+ groups in line/.test(document.querySelector('.in-line')?.innerText ?? ''), null, { timeout: 20000 });
    if (o.hasTouch) await g.tap('[data-desk]');
    await g.tap('.bottom-bar [data-send="Grill"]');
    await g.p.waitForFunction(() => /\+\d+ in \d/.test(document.querySelectorAll('.bottom-bar .ls')[1].innerText), null, { timeout: 5000 });
    await g.picture('hall');
    assert.ok(await g.p.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1));
    // A tap on the card flies to the station, «Everything» flies back
    await g.tap('.ls[data-camera="Assembly"] .f-numbers');
    await g.p.waitForTimeout(1500);
    await g.tap('.buttons [data-camera="overview"]');
  }));
}

for (const [name, o] of [['3d', {}], ['3d-portrait', PHONE], ['3d-landscape', LANDSCAPE]]) {
  test(`3D (${name}): order, follow, rewind`, () => play(name, o, async g => {
    await g.tap('[data-view="restaurant"]');
    await g.p.waitForSelector('.loading', { state: 'hidden', timeout: 30000 });
    await g.p.waitForTimeout(1500);
    await g.picture('overview');
    await g.tap('[data-open-panel="terminal"]');
    await g.picture('terminal');
    const r = await g.p.locator('#restaurant [data-reorder]').boundingBox(), h = g.p.viewportSize().height;
    assert.ok(r.y >= 0 && r.y + r.height <= h, `order button outside: ${JSON.stringify(r)}`);
    await g.tap('#restaurant [data-reorder]');
    await g.p.waitForTimeout(2600);
    assert.match(await g.text('#my-burger'), /O-\d+/);
    await g.p.waitForTimeout(1500);
    await g.picture('follow');
    // Looking around only releases the camera, your own order stays in view
    if (!o.hasTouch) {
      await g.p.mouse.move(500, 420); await g.p.mouse.down(); await g.p.mouse.move(620, 430, { steps: 4 }); await g.p.mouse.up();
      await g.p.waitForTimeout(200);
      await g.tap('#my-burger [data-watching]');
      await g.p.waitForTimeout(200);
      assert.equal(await g.p.locator('#my-burger [data-watching]').isVisible(), false);
    }
    await g.p.locator('.rewind input').evaluate(e => { e.value = '400'; e.dispatchEvent(new Event('input')); });
    assert.match(await g.text('.paused'), /waits/);
    await g.picture('rewound');
    await g.tap('[data-open-panel="tablet"]');
    await g.picture('team');
    await g.tap('#restaurant [data-send="Grill"]');
    assert.equal(await g.p.locator('.paused').isVisible(), false);
  }));
}

test('Closing time: last orders, the last line, and a new page in the morning', () => play('day', {}, async g => {
  await g.tap('[data-speed="15"]');
  await g.p.waitForTimeout(6000);
  await g.tap('#operation [data-last-orders]');
  assert.match(await g.text('#notice'), /door is closed/);
  await g.p.locator('#operation [data-close-day]').waitFor({ timeout: 90000 });
  await g.tap('#operation [data-close-day]');
  await g.p.waitForTimeout(400);
  assert.match(await g.text('#operation [data-device=lead]'), /Day 1 is closed[^]*Left for tomorrow/);
  assert.match(await g.text('#operation [data-device=guest]'), /Closed/);
  await g.picture('closed');
  await g.tap('#operation [data-next-day]');
  await g.p.waitForTimeout(800);
  assert.match(await g.text('#clock'), /^12:0/);
  await g.tap('[data-view="backstage"]');
  await g.p.waitForTimeout(400);
  assert.match(await g.p.locator('.log').innerText(), /Day 2 begins/);
  assert.doesNotMatch(await g.p.locator('.log').innerText(), /Day 1 is closed/);
  await g.tap('[data-page="1"]');
  await g.p.waitForTimeout(400);
  assert.match((await g.p.locator('.log li').first().innerText()), /Day 1 is closed/);
  await g.picture('pages');
  // The restaurant of the second day works as well
  await g.tap('[data-view="restaurant"]');
  await g.p.waitForSelector('.loading', { state: 'hidden', timeout: 30000 });
  await g.p.waitForTimeout(1500);
  await g.picture('morning');
}));

test('All screens off: they are black, and come back with everything', () => play('dark', {}, async g => {
  await g.tap('[data-crowd="rush"]');
  await g.tap('[data-speed="15"]');
  await g.p.waitForTimeout(12000);
  await g.tap('[data-view="restaurant"]');
  await g.p.waitForSelector('.loading', { state: 'hidden', timeout: 30000 });
  await g.p.waitForTimeout(1000);
  await g.tap('#restaurant [data-screens-off]');
  await g.p.waitForFunction(() => document.body.classList.contains('outage'));
  await g.p.waitForTimeout(600);
  await g.picture('dark');
  await g.p.waitForFunction(() => /screens are back[^]*lines/.test(document.querySelector('#notice').textContent), null, { timeout: 30000 });
  assert.equal(await g.p.evaluate(() => document.body.classList.contains('outage')), false);
  await g.p.waitForTimeout(600);
  await g.picture('back');
}));

test('speaks the language of the browser, changes at the press of a button and remembers it', async () => {
  const c = await browser.newContext({ locale: 'en-GB' }), p = await c.newPage();
  await p.goto(STATIONS);
  await p.locator('h2', { hasText: 'Toast buns' }).waitFor();
  assert.equal(await p.locator('html').getAttribute('lang'), 'en');
  assert.match(await p.locator('[data-device=Assembly]').innerText(), /Assembly/);
  await p.locator('[data-language]').click();
  await p.locator('h2', { hasText: 'Buns toasten' }).waitFor();
  assert.match(p.url(), /lang=de.*#view=operation/);
  await p.goto(STATIONS);
  await p.locator('h2', { hasText: 'Buns toasten' }).waitFor();
  assert.equal(await p.locator('[data-language]').innerText(), 'EN');
  await c.close();
});

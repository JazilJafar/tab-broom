// Loads the extension in Chromium with fake sites and drives it. Usage: node tests/e2e.cjs [screenshot dir]
const { chromium } = require('playwright'), http = require('http'), fs = require('fs'), os = require('os'), path = require('path'), assert = require('assert/strict');
const shots = process.argv[2], tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'broom-')), ext = path.join(tmp, 'ext');
fs.cpSync(path.join(__dirname, '../extension'), ext, { recursive: true });
const man = JSON.parse(fs.readFileSync(ext + '/manifest.json')); man.host_permissions = ['http://*/*']; fs.writeFileSync(ext + '/manifest.json', JSON.stringify(man)); // stands in for the permission prompt
const srv = http.createServer((q, r) => { r.setHeader('content-type', 'text/html'); r.end(`<title>${decodeURIComponent(q.url.slice(1)) || q.headers.host}</title><textarea></textarea>`); });
const wait = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  await new Promise(r => srv.listen(0, r)); const P = srv.address().port, U = (h, p) => `http://${h}:${P}/${encodeURIComponent(p)}`;
  const ctx = await chromium.launchPersistentContext(tmp + '/p', { channel: 'chromium', viewport: { width: 1200, height: 800 }, deviceScaleFactor: 2, args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`, '--host-resolver-rules=MAP * 127.0.0.1'] });
  const sw = ctx.serviceWorkers()[0] || await ctx.waitForEvent('serviceworker'); const errs = [];
  const id = sw.url().split('/')[2]; await wait(1500);
  const D = ctx.pages().find(p => p.url().includes(id)); assert(D, 'dashboard opens on install');
  for (const p of [D]) { p.on('pageerror', e => errs.push(e.message)); p.on('console', m => m.type() === 'error' && errs.push(m.text())); }
  const send = (type, x = {}) => D.evaluate(m => chrome.runtime.sendMessage(m), { type, ...x });
  const state = () => send('state'), ok = n => console.log('ok  ', n);
  const sites = [['github.com', 'vercel/next.js: The React Framework', 200], ['github.com', 'Pull requests', 130], ['mail.google.com', 'Inbox (214)', 300], ['www.figma.com', 'Landing page v3', 96], ['www.youtube.com', 'Lo-fi mix to code to', 170], ['www.hackerrank.com', 'Two Sum challenge', 410], ['www.hackerrank.com', 'Leaderboard', 380], ['claude.ai', 'New chat', 2], ['www.mongodb.com', 'Atlas pricing', 260], ['www.canva.com', 'Poster draft', 77], ['stackoverflow.com', 'How to center a div', 90], ['docs.google.com', 'Budget 2026', 20], ['docs.google.com', 'Budget 2026', 50], ['www.reddit.com', 'r/webdev', 5]];
  const make = (l) => D.evaluate(async l => { for (const [url] of l) await chrome.tabs.create({ url, active: false }); }, l.map(([h, t, a]) => [U(h, t), a]));
  const age = l => D.evaluate(async l => { const { used = {} } = await chrome.storage.local.get('used'); for (const [u, a] of l) used[u] = Date.now() - a * 3600e3; await chrome.storage.local.set({ used, beat: Date.now() }); await chrome.storage.session.set({ startedAt: Date.now() }); }, l.map(([h, t, a]) => [U(h, t), a]));
  await make(sites); await wait(1500); await age(sites); await D.reload(); await D.waitForSelector('.item');
  let s = await state(); const t0 = s.tabs.length;
  assert.equal(s.tabs.filter(t => t.old).length, 9); assert.equal(s.tabs.filter(t => t.dupe).length, 1); ok('finds 9 old tabs and 1 duplicate, skips Gmail');
  const shot = async (n, p = D) => shots && p.screenshot({ path: `${shots}/${n}.png` });
  await shot('clean');
  const pop = await ctx.newPage(); pop.on('pageerror', e => errs.push(e.message)); await pop.setViewportSize({ width: 360, height: 450 }); await pop.goto(`chrome-extension://${id}/popup.html`); await wait(500); await shot('popup', pop);
  await pop.fill('#q', 'budget'); assert.equal(await pop.locator('.hit').count(), 2); ok('popup search'); await pop.close(); await D.bringToFront();
  // UI: untick one, close the rest, undo through the toast
  await D.locator('.item input').first().uncheck(); await D.click('text=Close and save 8'); await wait(900);
  s = await state(); assert.equal(s.archive.length, 8); assert.equal(s.tabs.length, t0 - 8); ok('closes ticked tabs, keeps the unticked one');
  await D.goto(`chrome-extension://${id}/dashboard.html#saved`); await wait(400); await shot('saved');
  await D.fill('input[type=search]', 'atlas'); assert.equal(await D.locator('.item').count(), 1); await D.fill('input[type=search]', '');
  let r = await send('undo'); assert.equal(r.restored, 8); await wait(800); s = await state(); assert.equal(s.tabs.length, t0); assert.equal(s.archive.length, 0); assert(!s.tabs.some(t => t.old && !t.url.includes('hackerrank'))); ok('undo brings all back, and they count as fresh');
  r = await send('dupes'); assert.equal(r.closed, 1); r = await send('undo'); assert.equal(r.restored, 1); ok('duplicates removed and undone');
  const win = s.tabs[0].windowId;
  r = await send('group', { by: 'topic', windowId: win }); assert(r.groups >= 3); r = await send('ungroup'); assert(r.ungrouped >= 6); r = await send('group', { by: 'site', windowId: win }); assert(r.groups >= 3); await send('ungroup'); r = await send('sort', { windowId: win }); assert(r.sorted > 5, JSON.stringify(r)); ok('group by topic and site, ungroup, sort');
  r = await send('saveSession', { name: 'Client project' }); assert(r.saved >= 13); s = await state(); r = await send('openSession', { id: s.sessions[0].id }); assert.equal(r.opened, s.sessions[0].tabs.length); ok('session saved and opened in a new window');
  s = await state(); await send('close', { ids: s.tabs.filter(t => t.windowId !== win).map(t => t.id) }); s = await state(); assert(s.tabs.every(t => t.windowId === win)); await D.evaluate(() => chrome.storage.local.set({ archive: [] }));
  // snooze: wake via the real alarm
  let t = s.tabs.find(x => x.url.includes('figma')); await send('snooze', { id: t.id, wake: Date.now() + 2000 }); s = await state(); assert.equal(s.snoozed.length, 1); assert(!s.tabs.some(x => x.url === t.url));
  for (let i = 0; i < 200 && (await state()).snoozed.length; i++) await wait(250); s = await state(); assert.equal(s.snoozed.length, 0); assert(s.tabs.some(x => x.url === t.url)); ok('snoozed tab reopens by itself');
  // sleep
  t = s.tabs.find(x => x.url.includes('canva')); r = await send('sleep', { ids: [t.id] }); assert.equal(r.slept, 1); assert((await state()).tabs.find(x => x.url === t.url).discarded); ok('sleep');
  // form guard + rule + keep + automatic clean by the real alarm handler
  const gh = ctx.pages().find(p => p.url().includes('Leaderboard')); await gh.fill('textarea', 'my unsent comment');
  await send('settings', { patch: { protectForms: true } }); await send('rule', { site: 'https://www.mongodb.com/x', hours: 0 });
  t = s.tabs.find(x => x.url.includes('stackoverflow')); await send('keep', { url: t.url, on: true });
  await age(sites); await send('settings', { patch: { auto: true, idleHours: 72 } });
  await sw.evaluate(() => chrome.alarms.create('tick', { when: Date.now() + 500 })); for (let i = 0; i < 200 && !(await state()).archive.length; i++) await wait(250);
  await wait(500); s = await state(); const left = s.tabs.map(x => decodeURIComponent(x.url)).join(' ');
  for (const k of ['Leaderboard', 'mongodb', 'stackoverflow', 'mail.google']) assert(left.includes(k), k + ' should survive: ' + left); for (const k of ['Two Sum', 'youtube', 'canva']) assert(!left.includes(k), k + ' should be closed'); assert(s.archive.every(e => e.kind === 'old')); ok('auto-clean closes old tabs; form, rule, keep and Gmail survive');
  // away for 10 days
  await send('undo'); await age(sites.map(([h, x]) => [h, x, 241])); await D.evaluate(() => chrome.storage.local.set({ beat: Date.now() - 240 * 3600e3 }));
  await sw.evaluate(() => chrome.alarms.create('tick', { when: Date.now() + 500 })); for (let i = 0; i < 40 && await D.evaluate(async () => Date.now() - (await chrome.storage.local.get('beat')).beat > 3600e3); i++) await wait(500); s = await state(); assert.equal(s.tabs.filter(x => x.old).length, 0); ok('days away are not counted');
  r = await send('import', { text: 'https://one.example | One\nhttps://two.example | Two\njavascript:alert(1)' }); assert.equal(r.tabs, 2); r = await send('import', { text: 'nothing here' }); assert.equal(r.ok, false); ok('import');
  r = await send('import', { text: JSON.stringify({ settings: { auto: true } }) }); assert.equal((await state()).settings.auto, false); ok('imported file cannot switch on auto-clean');
  for (const v of ['snoozed', 'sessions', 'stats', 'settings']) { await D.evaluate(v => { location.hash = v; }, v); await wait(400); await shot(v); }
  await D.evaluate(() => chrome.runtime.sendMessage({ type: 'settings', patch: { notify: false } })); await D.waitForFunction(() => ![...document.querySelectorAll('label.set')].find(l => l.textContent.includes('Tell me when')).querySelector('input').checked); ok('settings page follows outside changes');
  await D.locator('label.set', { hasText: 'Close old tabs automatically' }).locator('input').click(); await D.waitForSelector('dialog[open]'); await D.click('#ask-n'); await wait(300); assert.equal((await state()).settings.auto, false); ok('auto-clean asks first; cancel leaves it off');
  await D.selectOption('select[aria-label=Theme]', 'dark'); await wait(500); await D.evaluate(() => { location.hash = 'clean'; }); await wait(500); await shot('dark');
  await D.setViewportSize({ width: 420, height: 700 }); assert(await D.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no sideways scroll'); ok('narrow window');
  assert.deepEqual(errs.filter(e => !/favicon|Failed to load resource/.test(e)), []); ok('no page errors');
  await ctx.close(); srv.close(); fs.rmSync(tmp, { recursive: true, force: true });
})().catch(e => { console.error('FAIL', e); process.exit(1); });

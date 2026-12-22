// Checks the popup's "This tab" box, pretending a normal page is the current tab.
const { chromium } = require('playwright'), http = require('http'), fs = require('fs'), os = require('os'), path = require('path'), assert = require('assert/strict');
(async () => {
  const ext = path.join(__dirname, '../extension'), tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'broom-'));
  const srv = http.createServer((q, r) => { r.setHeader('content-type', 'text/html'); r.end('<title>Atlas pricing</title>'); }); await new Promise(r => srv.listen(0, r));
  const ctx = await chromium.launchPersistentContext(tmp, { channel: 'chromium', deviceScaleFactor: 2, args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`, '--host-resolver-rules=MAP * 127.0.0.1'] });
  const sw = ctx.serviceWorkers()[0] || await ctx.waitForEvent('serviceworker'), id = sw.url().split('/')[2], url = `http://www.mongodb.com:${srv.address().port}/`;
  const a = await ctx.newPage(); await a.goto(url); const p = await ctx.newPage(), errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.setViewportSize({ width: 360, height: 510 });
  await p.addInitScript(() => { const q = chrome.tabs.query.bind(chrome.tabs); chrome.tabs.query = o => o.currentWindow ? q({ url: 'http://www.mongodb.com/*' }) : q(o); });
  await p.goto(`chrome-extension://${id}/popup.html`); await p.click('text=Never close site'); await p.waitForSelector('text=Allow closing site');
  if (process.argv[2]) await p.screenshot({ path: process.argv[2] });
  await p.click('text=Allow closing site'); await p.click('text=Save & close'); await p.waitForSelector('#undo:visible'); assert(a.isClosed());
  await p.click('#undo'); await p.waitForSelector('#undo', { state: 'hidden' }); await p.waitForSelector('#cur:visible'); assert.deepEqual(errs, []);
  await ctx.close(); srv.close(); fs.rmSync(tmp, { recursive: true, force: true }); console.log('popup ok');
})().catch(e => { console.error('FAIL', e); process.exit(1); });

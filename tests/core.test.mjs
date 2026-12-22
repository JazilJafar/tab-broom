import test from 'node:test'; import assert from 'node:assert/strict';
import * as C from '../extension/core.js';
const now = 1e12, S = C.DEFAULTS, H = C.HOUR;
const tab = (id, url, hours, x = {}) => ({ id, url, title: url, lastAccessed: now - hours * H, groupId: -1, ...x });
const ann = (tabs, s = S, x = {}) => C.annotate(tabs, s, { now, ...x });
test('old tabs are found, protected ones are not', () => {
  const r = ann([tab(1, 'https://a.com', 100), tab(2, 'https://b.com', 1), tab(3, 'https://c.com', 100, { pinned: true }), tab(4, 'https://d.com', 100, { active: true }), tab(5, 'https://e.com', 100, { audible: true }), tab(6, 'https://mail.google.com/x', 100), tab(7, 'https://k.com', 100)], S, { kept: { 'https://k.com': 1 } });
  assert.deepEqual(r.filter(t => t.old).map(t => t.id), [1]);
});
test('auto does nothing when off, and honours the tab limit', () => {
  const t = [tab(1, 'https://a.com', 100), tab(2, 'https://b.com', 5), tab(3, 'https://c.com', 3), tab(4, 'https://d.com', 0)];
  assert.deepEqual(C.pickAuto(ann(t), { ...S, maxTabs: 1 }), []);
  assert.deepEqual(C.pickAuto(ann(t), { ...S, auto: true, maxTabs: 2 }), [1, 2]);
  assert.deepEqual(C.pickAuto(ann(t), { ...S, auto: true, maxTabs: 1 }), [1, 2, 3], 'just-used tab survives');
});
test('most specific site rule wins, lookalikes do not match', () => {
  const rules = [{ site: 'google.com', hours: 1 }, { site: 'docs.google.com', hours: 0 }];
  assert.equal(C.ruleFor('https://docs.google.com/a', rules).hours, 0);
  assert.equal(C.ruleFor('https://notgoogle.com', rules), null);
  assert.equal(ann([tab(1, 'https://x.google.com', 2)], { ...S, rules })[0].old, true);
});
test('duplicates keep the protected or most recent copy', () => {
  assert.deepEqual(ann([tab(1, 'https://a.com/?utm_source=x', 9), tab(2, 'https://a.com/', 1), tab(3, 'https://a.com/#b', 1)]).filter(t => t.dupe).map(t => t.id), [1]);
  assert.deepEqual(ann([tab(1, 'https://a.com/', 9, { pinned: true }), tab(2, 'https://a.com/', 1)]).filter(t => t.dupe).map(t => t.id), [2]);
});
test('a browser restart does not make old tabs look new', () => {
  const used = { 'https://a.com': now - 100 * H }, t = tab(1, 'https://a.com', 0);
  assert.equal(ann([t], S, { used, startedAt: now })[0].old, true);
  assert.equal(ann([t], S, { used })[0].old, false);
});
test('import rejects bad data', () => {
  const r = C.parseImport(JSON.stringify({ archive: [{ url: 'javascript:alert(1)' }, { url: 'https://ok.com' }, null], sessions: 'x', settings: { idleHours: -5, evil: 1, rules: [{ site: 'https://www.A.com/b', hours: 0 }, { site: '' }] } }));
  assert.equal(r.archive.length, 1); assert.deepEqual(r.settings, { rules: [{ site: 'a.com', hours: 0 }] });
  assert.equal(C.parseImport('https://a.com | Hello | you\n\nhttps://b.com').archive[0].title, 'Hello | you');
});

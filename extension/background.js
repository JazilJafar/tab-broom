import * as C from './core.js';

const local = chrome.storage.local, session = chrome.storage.session;
const OWN = chrome.runtime.getURL('');
const uid = () => crypto.randomUUID();
const get = async (key, fallback) => (await local.get(key))[key] ?? fallback;
const settings = async () => ({ ...C.DEFAULTS, ...(await get('settings', {})) });

// Every read-change-write runs one at a time, so two actions can't lose each other's data.
let queue = Promise.resolve();
const lock = fn => { const p = queue.then(fn); queue = p.catch(e => console.error('Tab Broom:', e)); return p; };

/* ---------- reading tabs ---------- */

async function readTabs() {
  const tabs = await chrome.tabs.query({ windowType: 'normal' });
  return tabs.map(t => ({ ...t, url: t.url || t.pendingUrl || '' }))
    .filter(t => t.url && !t.incognito && !t.url.startsWith(OWN));
}

async function annotated(s) {
  const [tabs, used, kept, st] = await Promise.all([readTabs(), get('used', {}), get('kept', {}), session.get('startedAt')]);
  return C.annotate(tabs, s, { used, kept, startedAt: st.startedAt || 0 });
}

async function touch(...urls) {
  const used = await get('used', {});
  urls.filter(Boolean).forEach(u => { used[u] = Date.now(); });
  await local.set({ used });
}

/* ---------- closing and restoring ---------- */

async function count(kind, n) {
  if (!n) return;
  const stats = await get('stats', {}), k = C.dayKey();
  stats[k] = { ...stats[k], [kind]: (stats[k]?.[kind] || 0) + n };
  await local.set({ stats });
}

// Runs inside the page: true if something typed there would be lost.
function pageHasEdits() {
  return [...document.querySelectorAll('textarea, input')].some(e =>
    !['hidden', 'search', 'checkbox', 'radio', 'submit', 'button', 'file', 'range', 'color'].includes(e.type) &&
    !e.readOnly && !e.disabled && e.value !== e.defaultValue && e.value.trim().length > 2);
}
async function hasEdits(tab) {
  if (tab.discarded || !/^https?:/.test(tab.url)) return false;
  const check = chrome.scripting.executeScript({ target: { tabId: tab.id }, func: pageHasEdits })
    .then(r => !!r[0]?.result).catch(() => false);
  return Promise.race([check, new Promise(r => setTimeout(r, 1500, false))]);
}
async function dropEdited(tabs, s) {
  if (!s.protectForms) return tabs;
  const flags = await Promise.all(tabs.map(hasEdits));
  return tabs.filter((_, i) => !flags[i]);
}

async function addToArchive(entries) {
  const urls = new Set(entries.map(e => e.url));
  const archive = (await get('archive', [])).filter(e => !urls.has(e.url));
  const fresh = [...new Map(entries.map(e => [e.url, e])).values()];
  await local.set({ archive: [...fresh, ...archive] });
}

// kind: old | manual | dupe
async function closeTabs(ids, kind) {
  const s = await settings(), want = new Set(ids);
  const all = (await readTabs()).filter(t => want.has(t.id));
  const tabs = await dropEdited(all, s);
  const batch = uid(), at = Date.now();
  const entries = tabs.filter(t => !C.isBlank(t.url)).map(t => ({
    id: uid(), batch, at, kind, url: t.url, title: t.title || t.url, pinned: t.pinned, windowId: t.windowId, index: t.index
  }));
  // Save first, close second: a crash in between can never lose a tab.
  if (kind !== 'dupe') await addToArchive(entries);
  if (entries.length) await local.set({ lastBatch: { id: batch, at, kind, entries } });
  // Not awaited as a group: a page with a "Leave site?" prompt would hold up the rest.
  await Promise.race([
    Promise.all(tabs.map(t => chrome.tabs.remove(t.id).catch(() => {}))),
    new Promise(r => setTimeout(r, 4000))
  ]);
  await count(kind === 'dupe' ? 'dupes' : 'closed', tabs.length);
  return { closed: tabs.length, skipped: all.length - tabs.length };
}

async function openEntries(entries, { exact = false } = {}) {
  const windows = new Set((await chrome.windows.getAll({ windowTypes: ['normal'] })).map(w => w.id));
  const opened = [], single = entries.length === 1 && !exact;
  for (const e of [...entries].sort((a, b) => (a.index || 0) - (b.index || 0))) {
    if (!C.canOpen(e.url)) continue;
    const o = { url: e.url, active: single };
    if (exact) {
      o.pinned = !!e.pinned;
      if (windows.has(e.windowId)) { o.windowId = e.windowId; o.index = e.index; }
    }
    try { await chrome.tabs.create(o); opened.push(e); }
    catch {
      try { await chrome.tabs.create({ url: e.url, active: single }); opened.push(e); } catch { /* stays saved */ }
    }
  }
  await touch(...opened.map(e => e.url));
  return opened;
}

async function restore(ids) {
  const want = new Set(ids), archive = await get('archive', []);
  const opened = new Set((await openEntries(archive.filter(e => want.has(e.id)))).map(e => e.id));
  await local.set({ archive: archive.filter(e => !opened.has(e.id)) });
  await count('restored', opened.size);
  return { restored: opened.size, failed: want.size - opened.size };
}

async function undo() {
  const last = await get('lastBatch', null);
  if (!last) return { restored: 0 };
  // Tabs already brought back by hand are not opened twice.
  const archive = await get('archive', []), saved = new Set(archive.map(e => e.id));
  const todo = last.kind === 'dupe' ? last.entries : last.entries.filter(e => saved.has(e.id));
  const opened = await openEntries(todo, { exact: true }), ids = new Set(opened.map(e => e.id));
  await local.set({ archive: archive.filter(e => !ids.has(e.id)), lastBatch: null });
  await count('restored', opened.length);
  return { restored: opened.length };
}

/* ---------- sleep, snooze, sessions, groups ---------- */

async function sleepTabs(ids) {
  const s = await settings(), want = new Set(ids);
  const tabs = await dropEdited((await readTabs()).filter(t => want.has(t.id) && !t.active && !t.audible && !t.discarded), s);
  let n = 0;
  for (const t of tabs) { try { if (await chrome.tabs.discard(t.id)) n++; } catch { /* the browser refused this one */ } }
  await count('slept', n);
  return { slept: n };
}

async function snooze(id, wake) {
  if (!(wake > Date.now())) throw new Error('Pick a time in the future.');
  const t = (await readTabs()).find(x => x.id === id);
  if (!t) throw new Error('That tab is no longer open.');
  if (C.isBlank(t.url)) throw new Error('An empty tab can’t be snoozed.');
  await local.set({ snoozed: [...await get('snoozed', []), { id: uid(), url: t.url, title: t.title || t.url, wake }] });
  await chrome.tabs.remove(id);
  await armSnooze();
  return {};
}
async function armSnooze() {
  const next = Math.min(...(await get('snoozed', [])).map(x => x.wake));
  if (Number.isFinite(next)) await chrome.alarms.create('snooze', { when: Math.max(next, Date.now() + 1000) });
  else await chrome.alarms.clear('snooze');
}
async function wakeSnoozed(ids) {
  const all = await get('snoozed', []), now = Date.now();
  const due = all.filter(x => ids ? ids.includes(x.id) : x.wake <= now);
  if (due.length) {
    const opened = new Set((await openEntries(due, { exact: !ids })).map(e => e.id));
    // If the browser would not open one, move it to Saved so it isn't lost.
    const failed = due.filter(e => !opened.has(e.id));
    if (failed.length) await addToArchive(failed.map(e => ({ ...e, at: now, kind: 'manual' })));
    const gone = new Set(due.map(e => e.id));
    await local.set({ snoozed: all.filter(x => !gone.has(x.id)) });
    if (!ids) notify('snooze', `${C.plural(due.length, 'snoozed tab')} opened again`, due.map(d => d.title).slice(0, 3).join('\n'));
  }
  await armSnooze();
}

async function saveSession(name, windowId) {
  const tabs = (await readTabs()).filter(t => (!windowId || t.windowId === windowId) && !C.isBlank(t.url));
  if (!tabs.length) throw new Error('There are no tabs to save here.');
  const s = { id: uid(), name: String(name || '').trim().slice(0, 80) || 'Session ' + new Date().toLocaleString(), at: Date.now(), tabs: tabs.map(t => ({ url: t.url, title: t.title || t.url, pinned: t.pinned })) };
  await local.set({ sessions: [s, ...await get('sessions', [])] });
  return { saved: tabs.length };
}
async function openSession(id) {
  const s = (await get('sessions', [])).find(x => x.id === id);
  if (!s) throw new Error('That session was deleted.');
  const win = await chrome.windows.create({});
  const blank = win.tabs?.[0]?.id;
  let n = 0;
  for (const t of s.tabs) if (C.canOpen(t.url)) {
    try { await chrome.tabs.create({ windowId: win.id, url: t.url, pinned: !!t.pinned, active: n === 0 }); n++; } catch { /* skip */ }
  }
  if (n && blank) await chrome.tabs.remove(blank).catch(() => {});
  await touch(...s.tabs.map(t => t.url));
  return { opened: n };
}

const COLORS = ['green', 'blue', 'yellow', 'pink', 'cyan', 'orange', 'purple', 'red', 'grey'];
async function groupTabs(by, windowId) {
  const s = await settings();
  const tabs = (await readTabs()).filter(t => t.windowId === windowId && !t.pinned && !(t.groupId > -1) && !C.isBlank(t.url));
  const sets = new Map();
  for (const t of tabs) {
    const name = by === 'topic' ? C.topicOf(t.url) : C.host(t.url);
    if (name && name !== 'Other') sets.set(name, [...(sets.get(name) || []), t.id]);
  }
  const existing = new Map((await chrome.tabGroups.query({ windowId })).map(g => [g.title, g.id]));
  const made = (await session.get('made')).made || [];
  let n = 0, i = existing.size;
  for (const [name, ids] of sets) {
    if (existing.has(name)) { await chrome.tabs.group({ tabIds: ids, groupId: existing.get(name) }); n++; continue; }
    if (ids.length < 2) continue;
    const g = await chrome.tabs.group({ tabIds: ids, createProperties: { windowId } });
    const hasActive = tabs.some(t => t.active && ids.includes(t.id));
    await chrome.tabGroups.update(g, { title: name, color: COLORS[i++ % COLORS.length], collapsed: s.collapseGroups && !hasActive });
    made.push(g); n++;
  }
  await session.set({ made });
  return { groups: n };
}
async function ungroup() {
  const made = new Set((await session.get('made')).made || []);
  const ids = (await readTabs()).filter(t => made.has(t.groupId)).map(t => t.id);
  if (ids.length) await chrome.tabs.ungroup(ids);
  await session.set({ made: [] });
  return { ungrouped: ids.length };
}
async function sortTabs(windowId) {
  const tabs = (await readTabs()).filter(t => t.windowId === windowId && !t.pinned && !(t.groupId > -1));
  tabs.sort((a, b) => C.host(a.url).localeCompare(C.host(b.url)) || (a.title || '').localeCompare(b.title || ''));
  if (tabs.length) await chrome.tabs.move(tabs.map(t => t.id), { index: -1 });
  return { sorted: tabs.length };
}

/* ---------- the regular check ---------- */

function notify(id, title, message, buttons) {
  chrome.notifications.create(id + ':' + Date.now(), { type: 'basic', iconUrl: 'icons/128.png', title, message: message || ' ', ...(buttons && { buttons }) }, () => void chrome.runtime.lastError);
}

async function tick() {
  const now = Date.now(), s = await settings();
  const [used, beat, tabs] = await Promise.all([get('used', {}), get('beat', now), readTabs()]);
  // Back after days away: shift the clock so everything doesn't look old at once.
  const gap = now - beat;
  if (s.pauseAway && gap > C.DAY) for (const u in used) used[u] = Math.min(now, used[u] + gap);
  const open = new Set(tabs.map(t => t.url)), focused = await chrome.windows.getLastFocused().catch(() => null);
  for (const t of tabs) {
    if (t.active && focused?.focused && t.windowId === focused.id) used[t.url] = now;
    else used[t.url] ??= t.lastAccessed || now;
  }
  for (const u in used) if (!open.has(u) && now - used[u] > 60 * C.DAY) delete used[u];
  await local.set({ used, beat: now });

  if (s.retentionDays > 0) {
    const archive = await get('archive', []), keep = archive.filter(e => now - e.at < s.retentionDays * C.DAY);
    if (keep.length < archive.length) await local.set({ archive: keep });
  }
  if (s.autoDupes) {
    const d = (await annotated(s)).filter(t => t.dupe).map(t => t.id);
    if (d.length) await closeTabs(d, 'dupe');
  }
  const ids = C.pickAuto(await annotated(s), s);
  if (ids.length) {
    const { closed } = await closeTabs(ids, 'old');
    if (closed && s.notify) notify('clean', `Swept away ${C.plural(closed, 'old tab')}`, 'They are in your saved list.', [{ title: 'Undo' }, { title: 'See saved tabs' }]);
  }
  if (s.sleepHours > 0) {
    const z = (await annotated(s)).filter(t => !t.why && !t.discarded && t.idle >= s.sleepHours * C.HOUR).map(t => t.id);
    if (z.length) await sleepTabs(z);
  }
  await wakeSnoozed();
  await badge();
}

async function badge() {
  const s = await settings(), n = s.badge ? (await readTabs()).length : 0;
  await chrome.action.setBadgeText({ text: n ? String(n) : '' });
  await chrome.action.setBadgeBackgroundColor({ color: n > 50 ? '#B3402E' : n > 20 ? '#E9B949' : '#1F6B52' });
  await chrome.action.setBadgeTextColor({ color: n > 20 && n <= 50 ? '#1D2A26' : '#FFFFFF' });
}
let badgeTimer;
const badgeSoon = () => { clearTimeout(badgeTimer); badgeTimer = setTimeout(() => badge().catch(() => {}), 250); };

/* ---------- messages from the popup and dashboard ---------- */

async function changeSettings(patch) {
  await local.set({ settings: { ...await settings(), ...C.checkSettings(patch) } });
  badgeSoon();
  return {};
}
async function setRule(site, hours) {
  site = C.cleanSite(site);
  if (!site) throw new Error('Type a site such as example.com.');
  const rules = (await settings()).rules.filter(r => r.site !== site);
  if (hours !== null) rules.push({ site, hours });
  return changeSettings({ rules });
}
const drop = async (key, ids) => { await local.set({ [key]: (await get(key, [])).filter(x => !ids.includes(x.id)) }); return {}; };

const actions = {
  state: async () => {
    const s = await settings();
    const [tabs, archive, sessions, snoozed, stats, lastBatch, made] = await Promise.all([
      annotated(s), get('archive', []), get('sessions', []), get('snoozed', []), get('stats', {}), get('lastBatch', null), session.get('made')]);
    return { settings: s, tabs, archive, sessions, snoozed, stats, lastBatch, made: !!made.made?.length };
  },
  close: m => closeTabs(m.ids, 'manual'),
  dupes: async () => closeTabs((await annotated(await settings())).filter(t => t.dupe).map(t => t.id), 'dupe'),
  restore: m => restore(m.ids),
  undo,
  sleep: m => sleepTabs(m.ids),
  sleepIdle: async () => sleepTabs((await annotated(await settings())).filter(t => !t.why && !t.discarded && t.idle >= C.HOUR).map(t => t.id)),
  snooze: m => snooze(m.id, m.wake),
  wake: m => wakeSnoozed(m.ids),
  dropSnoozed: m => drop('snoozed', m.ids).then(armSnooze),
  dropSaved: m => drop('archive', m.ids),
  dropSession: m => drop('sessions', [m.id]),
  saveSession: m => saveSession(m.name, m.windowId),
  openSession: m => openSession(m.id),
  group: m => groupTabs(m.by, m.windowId),
  ungroup,
  sort: m => sortTabs(m.windowId),
  keep: async m => { const kept = await get('kept', {}); if (m.on) kept[m.url] = 1; else delete kept[m.url]; await local.set({ kept }); return {}; },
  settings: m => changeSettings(m.patch),
  rule: m => setRule(m.site, m.hours),
  import: async m => {
    const d = C.parseImport(m.text);
    if (!d.archive.length && !d.sessions.length && !d.settings) throw new Error('No tabs found in that file.');
    const have = new Set((await get('archive', [])).map(e => e.url));
    const fresh = d.archive.filter(e => !have.has(e.url)).map(e => ({ ...e, id: uid() }));
    await addToArchive(fresh);
    await local.set({ sessions: [...d.sessions.map(x => ({ ...x, id: uid() })), ...await get('sessions', [])] });
    // Importing a file must never switch on automatic closing by itself.
    if (d.settings) await changeSettings({ ...d.settings, auto: false, autoDupes: false, sleepHours: 0, protectForms: false });
    return { tabs: fresh.length, sessions: d.sessions.length };
  }
};

chrome.runtime.onMessage.addListener((m, _sender, reply) => {
  const fn = Object.hasOwn(actions, m?.type) && actions[m.type];
  if (!fn) return false;
  lock(() => fn(m)).then(r => reply({ ok: true, ...r }), e => reply({ ok: false, error: e.message }));
  return true;
});

/* ---------- browser events ---------- */

async function openDashboard(view = '') {
  const url = OWN + 'dashboard.html', [tab] = await chrome.tabs.query({ url: url + '*' });
  if (tab) { await chrome.tabs.update(tab.id, { active: true, url: url + '#' + view }); await chrome.windows.update(tab.windowId, { focused: true }); }
  else await chrome.tabs.create({ url: url + '#' + view });
}

const sessionTimes = () => chrome.alarms.create('tick', { periodInMinutes: 5, delayInMinutes: 1 });

chrome.runtime.onInstalled.addListener(({ reason }) => {
  sessionTimes();
  chrome.contextMenus.removeAll(() => {
    for (const [id, title] of [['stash', 'Save and close this tab'], ['tomorrow', 'Snooze until tomorrow 9 AM'], ['never', 'Never close this site']])
      chrome.contextMenus.create({ id, title, contexts: ['page'] });
  });
  lock(tick);
  if (reason === 'install') openDashboard('welcome');
});
chrome.runtime.onStartup.addListener(() => {
  sessionTimes();
  lock(async () => { await session.set({ startedAt: Date.now() }); await armSnooze(); });
});
chrome.alarms.onAlarm.addListener(a => { if (a.name === 'tick') lock(tick); if (a.name === 'snooze') lock(() => wakeSnoozed()); });

chrome.tabs.onActivated.addListener(({ tabId, windowId }) => lock(async () => {
  const key = 'active' + windowId, prev = (await session.get(key))[key];
  await session.set({ [key]: tabId });
  const [now, before] = await Promise.all([tabId, prev].map(id => id ? chrome.tabs.get(id).catch(() => null) : null));
  await touch(now?.url, before?.url);
}));
chrome.tabs.onUpdated.addListener((_id, c, t) => { if (c.url && t.active && !t.incognito) lock(() => touch(c.url)); });
chrome.windows.onFocusChanged.addListener(id => { if (id !== chrome.windows.WINDOW_ID_NONE) lock(async () => { const [t] = await chrome.tabs.query({ active: true, windowId: id }); if (!t?.incognito) await touch(t?.url); }); });
chrome.tabs.onCreated.addListener(badgeSoon);
chrome.tabs.onRemoved.addListener(badgeSoon);

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (!tab) return;
  if (info.menuItemId === 'stash') lock(() => closeTabs([tab.id], 'manual'));
  if (info.menuItemId === 'never') lock(() => setRule(C.host(tab.url), 0));
  if (info.menuItemId === 'tomorrow') { const d = new Date(); d.setDate(d.getDate() + 1); d.setHours(9, 0, 0, 0); lock(() => snooze(tab.id, +d)); }
});
chrome.commands.onCommand.addListener(async (cmd, tab) => {
  if (cmd === 'dashboard') openDashboard('clean');
  if (cmd === 'undo') lock(undo);
  if (cmd === 'stash') { tab ??= (await chrome.tabs.query({ active: true, lastFocusedWindow: true }))[0]; if (tab) lock(() => closeTabs([tab.id], 'manual')); }
});
chrome.notifications.onButtonClicked.addListener((id, i) => { if (id.startsWith('clean')) { if (i === 0) lock(undo); else openDashboard('saved'); } chrome.notifications.clear(id); });
chrome.notifications.onClicked.addListener(id => { openDashboard('saved'); chrome.notifications.clear(id); });

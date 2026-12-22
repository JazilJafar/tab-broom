import { h, $, send, favicon, theme, toast, snoozeSelect } from './ui.js';
import { plural, ago, host, dayKey, HOUR, DAY } from './core.js';

let S, view, update = () => {};
const picked = new Set(), ui = { filter: 'old', sort: 'idle', q: '', touched: false, welcome: false };

function ask(text, yes) {
  $('#ask-t').textContent = text; $('#ask-y').textContent = yes;
  const d = $('#ask'); d.returnValue = ''; d.showModal();
  $('#ask-y').onclick = () => d.close('y'); $('#ask-n').onclick = () => d.close();
  return new Promise(r => d.addEventListener('close', () => r(d.returnValue === 'y'), { once: true }));
}
const undo = () => run(() => send('undo'), r => `Brought back ${plural(r.restored, 'tab')}`);
async function run(fn, msg, canUndo) {
  try { const r = await fn(); await refresh(); if (msg) toast(msg(r), canUndo?.(r) && undo); return r; }
  catch (e) { toast(e.message); await refresh(); }
}
const closedMsg = r => `Closed and saved ${plural(r.closed, 'tab')}` + (r.skipped ? `. Kept ${r.skipped} with text you typed` : '');
const confirmMany = async n => n <= 15 || ask(`Open ${n} tabs at once? This can slow the browser down for a moment.`, `Open ${n} tabs`);
const match = (t, q) => (t.title + ' ' + t.url).toLowerCase().includes(q.trim().toLowerCase());
const btn = (label, onclick, cls = '', extra = {}) => h('button', { class: 'btn ' + cls, onclick, ...extra }, label);
const link = (label, onclick, title, cls = '') => h('button', { class: 'link ' + cls, onclick, title }, label);
const search = (label, oninput) => h('input', { type: 'search', placeholder: label, 'aria-label': label, value: ui.q, oninput: e => { ui.q = e.target.value; oninput(); } });
const choose = (label, value, opts, onchange) => { const s = h('select', { 'aria-label': label, onchange: e => onchange(e.target.value) }, opts.map(([v, l]) => h('option', { value: v }, l))); s.value = value; return s; };
const empty = t => h('div', { class: 'empty' }, t);
const body = (t, onclick) => h('div', { class: 'txt' },
  onclick ? h('button', { class: 't cut', title: t.title, onclick }, t.title || t.url) : h('div', { class: 't cut', title: t.title }, t.title || t.url),
  h('div', { class: 'u cut', title: t.url }, host(t.url)));

/* ---------- open tabs ---------- */
const views = {};
views.clean = () => {
  const list = h('div', { class: 'list' }), head = h('div'), sel = h('div', { class: 'sel row' }), top = h('div', { class: 'row bar' });
  const shown = () => S.tabs.filter(t => (ui.filter === 'all' || t[ui.filter]) && match(t, ui.q))
    .sort(ui.sort === 'site' ? (a, b) => host(a.url).localeCompare(host(b.url)) || b.idle - a.idle : ui.sort === 'topic' ? (a, b) => a.topic.localeCompare(b.topic) || b.idle - a.idle : (a, b) => b.idle - a.idle);
  update = () => {
    const old = S.tabs.filter(t => t.old), dup = S.tabs.filter(t => t.dupe);
    const ids = new Set(S.tabs.map(t => t.id)); picked.forEach(i => ids.has(i) || picked.delete(i));
    if (!ui.touched) { picked.clear(); old.forEach(t => picked.add(t.id)); }
    head.replaceChildren(
      ...(ui.welcome ? [h('div', { class: 'welcome' }, h('b', {}, 'Welcome. Nothing closes until you say so.'), h('p', {}, 'Old tabs are ticked below. Untick what you want to keep, then close the rest. Every closed tab goes to Saved, and you can turn on automatic cleaning in Settings.'))] : []),
      h('h1', {}, old.length ? `${old.length} of ${plural(S.tabs.length, 'open tab')} look forgotten` : `${plural(S.tabs.length, 'open tab')}, none forgotten`),
      h('p', { class: 'soft' }, `Forgotten means unused for ${ago(S.settings.idleHours * HOUR)}. Closing a tab here also saves it.`));
    const f = choose('Show', ui.filter, [['all', `All tabs (${S.tabs.length})`], ['old', `Old tabs (${old.length})`], ['dupe', `Duplicates (${dup.length})`]], v => { ui.filter = v; update(); });
    top.children[1].replaceWith(f);
    const rows = shown();
    list.replaceChildren(...rows.map(t => h('div', { class: 'item' },
      h('input', { type: 'checkbox', checked: picked.has(t.id), 'aria-label': 'Select ' + t.title, onchange: e => { ui.touched = true; e.target.checked ? picked.add(t.id) : picked.delete(t.id); bar(); } }),
      favicon(t.url), body(t, () => { chrome.tabs.update(t.id, { active: true }); chrome.windows.update(t.windowId, { focused: true }); }),
      ui.sort === 'topic' && h('span', { class: 'tag' }, t.topic),
      t.why && h('span', { class: 'tag', title: 'Automatic cleaning leaves this tab alone' }, t.why), t.dupe && h('span', { class: 'tag old' }, 'Duplicate'), t.discarded && h('span', { class: 'tag' }, 'Asleep'),
      h('span', { class: 'idle', title: 'Time since you last used it' }, ago(t.idle)),
      t.why === 'Kept by you' ? link('Unkeep', () => run(() => send('keep', { url: t.url, on: false })), 'Allow cleaning this tab', 'keep')
        : link('Keep', () => run(() => send('keep', { url: t.url, on: true }), () => 'This page will stay open'), 'Never clean this page', 'keep'),
      snoozeSelect(wake => run(() => send('snooze', { id: t.id, wake }), () => 'Snoozed')))));
    if (!rows.length) list.append(empty(ui.q ? 'No tabs match.' : ui.filter === 'old' ? 'No old tabs. Choose “All tabs” to see everything.' : ui.filter === 'dupe' ? 'No duplicates.' : 'No tabs open.'));
    bar();
  };
  const bar = () => {
    // Count only ticked tabs that are visible, so nothing hidden by a filter gets closed.
    const ids = shown().filter(t => picked.has(t.id)).map(t => t.id), n = ids.length;
    const done = () => { ui.touched = true; ui.welcome = false; ids.forEach(i => picked.delete(i)); };
    sel.replaceChildren(h('b', {}, `${n} selected`),
      btn(n ? 'Select none' : 'Select all', () => { ui.touched = true; shown().forEach(t => n ? picked.delete(t.id) : picked.add(t.id)); update(); }),
      btn('Sleep', () => run(() => send('sleep', { ids }), r => `${plural(r.slept, 'tab')} put to sleep`), '', { disabled: !n, title: 'Free memory but keep the tabs in the bar' }),
      btn(n ? `Close and save ${n}` : 'Close and save', () => run(() => send('close', { ids }), closedMsg, r => r.closed).then(done), 'main', { disabled: !n }));
  };
  top.append(search('Search open tabs', () => update()), h('span'),
    choose('Sort by', ui.sort, [['idle', 'Oldest first'], ['site', 'By site'], ['topic', 'By topic']], v => { ui.sort = v; update(); }),
    btn('Remove duplicates', () => run(() => send('dupes'), r => r.closed ? `Removed ${plural(r.closed, 'duplicate')}` : 'No duplicates found', r => r.closed)));
  return [head, top, list, sel];
};

/* ---------- saved ---------- */
views.saved = () => {
  const list = h('div', { class: 'list' }), title = h('h1'), bulk = h('div', { class: 'row' });
  let limit = 300;
  update = () => {
    const all = S.archive.filter(t => match(t, ui.q)), groups = new Map();
    title.textContent = plural(S.archive.length, 'saved tab');
    for (const t of all.slice(0, limit)) { const k = dayKey(t.at); groups.set(k, [...(groups.get(k) || []), t]); }
    list.replaceChildren(...[...groups].flatMap(([, ts]) => [
      h('div', { class: 'head' }, new Date(ts[0].at).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' }),
        link(`Open ${ts.length}`, async () => await confirmMany(ts.length) && open(ts))),
      ...ts.map(t => h('div', { class: 'item' }, favicon(t.url), body(t, () => open([t])),
        link('Open', () => open([t])), link('Delete', () => run(() => send('dropSaved', { ids: [t.id] })), 'Remove from the saved list')))]));
    if (!all.length) list.append(empty(ui.q ? 'No saved tabs match.' : 'Tabs you clean show up here, ready to open again.'));
    if (all.length > limit) list.append(h('div', { class: 'empty' }, btn(`Show ${Math.min(300, all.length - limit)} more`, () => { limit += 300; update(); })));
    bulk.replaceChildren(btn(ui.q ? 'Delete matches' : 'Delete all', async () => {
      const ids = S.archive.filter(t => match(t, ui.q)).map(t => t.id);
      if (await ask(`Delete ${plural(ids.length, 'saved tab')}? This can’t be undone.`, 'Delete')) run(() => send('dropSaved', { ids }), () => `Deleted ${plural(ids.length, 'saved tab')}`);
    }, 'danger', { disabled: !all.length }));
  };
  const open = ts => run(() => send('restore', { ids: ts.map(t => t.id) }), r => `Opened ${plural(r.restored, 'tab')}` + (r.failed ? `. ${r.failed} couldn’t be opened and stay here` : ''));
  return [title, h('p', { class: 'soft' }, 'Everything Tab Broom closed for you. Opening a tab takes it off this list.'), h('div', { class: 'row bar' }, search('Search saved tabs', () => update()), bulk), list];
};

/* ---------- snoozed ---------- */
views.snoozed = () => {
  const list = h('div', { class: 'list' });
  update = () => { list.replaceChildren(...[...S.snoozed].sort((a, b) => a.wake - b.wake).map(t => h('div', { class: 'item' }, favicon(t.url), body(t),
    h('span', { class: 'soft' }, new Date(t.wake).toLocaleString(undefined, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })),
    link('Open now', () => run(() => send('wake', { ids: [t.id] }))), link('Delete', () => run(() => send('dropSnoozed', { ids: [t.id] }))))));
    if (!S.snoozed.length) list.append(empty('No snoozed tabs. Use Snooze next to any open tab.')); };
  return [h('h1', {}, 'Snoozed tabs'), h('p', { class: 'soft' }, 'These open again by themselves. If the browser is closed at that time, they open when you start it.'), list];
};

/* ---------- sessions ---------- */
views.sessions = () => {
  const list = h('div', { class: 'list' }), name = h('input', { type: 'text', placeholder: 'Name, such as “Client project”', 'aria-label': 'Session name', maxlength: 80 });
  const save = async all => { const w = await chrome.windows.getCurrent(); run(() => send('saveSession', { name: name.value, windowId: all ? undefined : w.id }), r => { name.value = ''; return `Saved ${plural(r.saved, 'tab')}`; }); };
  update = () => { list.replaceChildren(...S.sessions.map(s => h('div', { class: 'item' },
    h('div', { class: 'txt' }, h('div', { class: 't cut' }, s.name), h('div', { class: 'u cut' }, `${plural(s.tabs.length, 'tab')}, saved ${new Date(s.at).toLocaleDateString()}: ${[...new Set(s.tabs.map(t => host(t.url)))].slice(0, 6).join(', ')}`)),
    link('Open in new window', async () => await confirmMany(s.tabs.length) && run(() => send('openSession', { id: s.id }))),
    link('Delete', async () => await ask(`Delete the session “${s.name}”?`, 'Delete') && run(() => send('dropSession', { id: s.id }))))));
    if (!S.sessions.length) list.append(empty('Save a set of tabs to open them together later.')); };
  return [h('h1', {}, 'Sessions'), h('p', { class: 'soft' }, 'A snapshot of your tabs that you can open as often as you like. Saving doesn’t close anything.'),
    h('div', { class: 'row bar' }, name, btn('Save this window', () => save(false), 'main'), btn('Save all windows', () => save(true))), list];
};

/* ---------- activity ---------- */
views.stats = () => {
  const box = h('div');
  update = () => {
    const days = [...Array(14)].map((_, i) => { const d = new Date(); d.setDate(d.getDate() - 13 + i); return d; });
    const val = d => { const x = S.stats[dayKey(d)] || {}; return (x.closed || 0) + (x.dupes || 0); };
    const max = Math.max(1, ...days.map(val)), sum = k => Object.values(S.stats).reduce((a, x) => a + (x[k] || 0), 0);
    const sites = new Map(); S.tabs.forEach(t => sites.set(host(t.url), (sites.get(host(t.url)) || 0) + 1));
    box.replaceChildren(
      h('div', { class: 'nums' }, [['closed', 'tabs closed and saved'], ['dupes', 'duplicates removed'], ['restored', 'tabs brought back'], ['slept', 'tabs put to sleep']].map(([k, l]) => h('div', {}, h('b', {}, sum(k).toLocaleString()), l))),
      h('h2', {}, 'Tabs cleaned per day, last 14 days'),
      h('div', { class: 'chart' }, days.map(d => { const n = val(d), bar = h('i'); bar.style.height = n ? Math.max(3, n / max * 115) + 'px' : '1px'; return h('div', { title: `${d.toLocaleDateString()}: ${n}` }, n || '', bar, String(d.getDate())); })),
      h('h2', {}, 'Sites with the most open tabs'),
      h('div', { class: 'list' }, [...sites].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([s, n]) => h('div', { class: 'item' }, favicon('https://' + s), h('div', { class: 'txt' }, s), h('b', {}, String(n))))));
  };
  return [h('h1', {}, 'Activity'), h('p', { class: 'soft' }, 'Counted on this computer only.'), box];
};

/* ---------- settings ---------- */
views.settings = () => {
  const box = h('div');
  const save = async patch => { await run(() => send('settings', { patch }), () => 'Settings saved'); draw(); };
  const row = (label, note, control) => h('label', { class: 'set' }, h('span', {}, label, note && h('small', {}, note)), control);
  const check = (key, label, note, guard) => row(label, note, h('input', { type: 'checkbox', checked: S.settings[key], onchange: async e => {
    const on = e.target.checked; if (on && guard && !await guard()) { e.target.checked = false; return; } save({ [key]: on }); } }));
  const pick = (key, label, note, opts, guard) => {
    if (!opts.some(o => o[0] === S.settings[key])) opts = [...opts, [S.settings[key], ago(S.settings[key] * HOUR)]];
    return row(label, note, choose(label, String(S.settings[key]), opts, async v => { const val = key === 'theme' ? v : +v; if (guard && !await guard(val)) return draw(); save({ [key]: val }); }));
  };
  const IDLE = [[6, '6 hours'], [12, '12 hours'], [24, '1 day'], [48, '2 days'], [72, '3 days'], [120, '5 days'], [168, '1 week'], [336, '2 weeks'], [720, '30 days']];
  const guardAuto = async () => {
    const s = S.settings, n = S.tabs.filter(t => t.old).length;
    return ask(`Turn on automatic cleaning?\n\n${n ? `${plural(n, 'tab')} already count as old and will close within about 5 minutes.` : 'No tabs count as old right now.'} After that, tabs unused for ${ago(s.idleHours * HOUR)} close by themselves. All of them go to Saved.` + (s.maxTabs && S.tabs.length > s.maxTabs ? `\n\nYou are also over your limit of ${s.maxTabs} tabs, so more of the oldest ones will close.` : ''), 'Turn on');
  };
  const access = () => chrome.permissions.request({ origins: ['http://*/*', 'https://*/*'] });
  let drawn = '';
  const key = () => JSON.stringify([S.settings, S.made]);
  const draw = () => {
    drawn = key();
    const site = h('input', { type: 'text', placeholder: 'example.com', 'aria-label': 'Site' });
    const hrs = choose('Close after', '0', [[0, 'Never close'], ...IDLE.map(([v, l]) => [v, 'Close after ' + l])], () => {});
    const max = h('input', { type: 'number', min: 0, max: 1000, value: S.settings.maxTabs || '', placeholder: 'Off', onchange: async e => {
      const v = Math.max(0, Math.floor(+e.target.value || 0));
      if (v && S.settings.auto && S.tabs.length > v && !await ask(`You have ${S.tabs.length} tabs open. With a limit of ${v}, the oldest ones unused for an hour or more will close within about 5 minutes and go to Saved.`, 'Set limit')) return draw();
      save({ maxTabs: v }); } });
    const file = h('input', { type: 'file', accept: '.json,.txt', hidden: true, onchange: async e => { const f = e.target.files[0]; if (f) { const text = await f.text(); await run(() => send('import', { text }), r => `Imported ${plural(r.tabs, 'new tab')} and ${plural(r.sessions, 'session')}`); draw(); } } });
    box.replaceChildren(
      h('h2', {}, 'Automatic cleaning'), h('div', { class: 'list' },
        check('auto', 'Close old tabs automatically', 'Checks every 5 minutes. Closed tabs always go to Saved.', guardAuto),
        pick('idleHours', 'A tab is old after', 'Time since you last looked at it.', IDLE, async v => { const n = S.tabs.filter(t => !t.why && t.idle >= v * HOUR).length; return !S.settings.auto || v >= S.settings.idleHours || !n || ask(`Up to ${plural(n, 'tab')} will count as old and close within about 5 minutes. They go to Saved.`, 'Change'); }),
        row('Most tabs to keep open', 'Works when automatic cleaning is on. Over this number, the oldest tabs unused for an hour or more also close.', max),
        check('autoDupes', 'Remove duplicates automatically', 'Keeps the copy you used last.', () => { const n = S.tabs.filter(t => t.dupe).length; return !n || ask(`${plural(n, 'duplicate')} will close within about 5 minutes.`, 'Turn on'); }),
        pick('sleepHours', 'Put unused tabs to sleep after', 'Frees memory. The tab stays in the bar and reloads when you click it.', [[0, 'Off'], [1, '1 hour'], [4, '4 hours'], [12, '12 hours'], [24, '1 day']]),
        check('pauseAway', 'Don’t count days away', 'If the browser is closed for more than a day, that time isn’t held against your tabs.'),
        check('notify', 'Tell me when tabs are cleaned', 'The notification has an Undo button.')),
      h('h2', {}, 'Never close'), h('div', { class: 'list' },
        check('protectPinned', 'Pinned tabs'), check('protectAudible', 'Tabs playing sound'), check('protectGrouped', 'Tabs in a group'),
        check('protectForms', 'Tabs with text I typed', 'Needs permission to look at pages for unfinished forms, just before closing them. It can’t detect every web editor.', access)),
      h('h2', {}, 'Rules for sites'), h('div', { class: 'list' },
        S.settings.rules.map(r => h('div', { class: 'item' }, favicon('https://' + r.site), h('div', { class: 'txt' }, r.site), h('span', { class: 'tag' + (r.hours ? ' old' : '') }, r.hours ? 'Close after ' + ago(r.hours * HOUR) : 'Never close'), link('Remove', async () => { await run(() => send('rule', { site: r.site, hours: null })); draw(); }))),
        h('form', { class: 'item', onsubmit: async e => { e.preventDefault(); await run(() => send('rule', { site: site.value, hours: +hrs.value }), () => 'Rule saved'); draw(); } }, site, hrs, h('button', { class: 'btn' }, 'Add rule'))),
      h('h2', {}, 'Look'), h('div', { class: 'list' },
        pick('theme', 'Theme', '', [['auto', 'Same as browser'], ['light', 'Light'], ['dark', 'Dark']]), check('badge', 'Show the tab count on the icon'), check('collapseGroups', 'Collapse new groups', 'When you group by site or topic.'),
        S.made && h('div', { class: 'set' }, 'Groups made by Tab Broom', btn('Ungroup them', async () => { await run(() => send('ungroup'), r => `Ungrouped ${plural(r.ungrouped, 'tab')}`); draw(); }))),
      h('h2', {}, 'Your data'), h('div', { class: 'list' },
        row('Delete saved tabs after', 'Old entries are removed for good.', choose('Delete saved tabs after', String(S.settings.retentionDays), [[0, 'Keep forever'], [30, '30 days'], [90, '90 days'], [365, '1 year']], async v => {
          const n = +v ? S.archive.filter(t => Date.now() - t.at >= v * DAY).length : 0;
          if (n && !await ask(`${plural(n, 'saved tab')} older than that will be deleted for good.`, 'Delete')) return draw(); save({ retentionDays: +v }); })),
        h('div', { class: 'set' }, h('span', {}, 'Backup', h('small', {}, 'Everything stays on this computer. Import also reads lists exported from OneTab.')), h('div', { class: 'row' }, btn('Export', exportAll), btn('Import', () => file.click()), file)),
        h('div', { class: 'set' }, h('span', {}, 'Keyboard shortcuts', h('small', {}, 'Alt+Shift+ B opens the popup, O the dashboard, S saves and closes this tab, Z undoes the last clean.')), btn('Change', () => chrome.tabs.create({ url: 'chrome://extensions/shortcuts' })))));
  };
  // Redraw when settings changed elsewhere, unless the user is typing here.
  update = () => { if (key() !== drawn && !document.activeElement?.matches('#view input[type=text], #view input[type=number]')) draw(); };
  draw();
  return [h('h1', {}, 'Settings'), h('p', { class: 'soft' }, 'Changes save right away.'), box];
};
function exportAll() {
  const { settings, archive, sessions } = S;
  const url = URL.createObjectURL(new Blob([JSON.stringify({ app: 'tab-broom', settings, archive, sessions }, null, 2)], { type: 'application/json' }));
  h('a', { href: url, download: `tab-broom-${dayKey()}.json` }).click(); setTimeout(() => URL.revokeObjectURL(url), 5000);
}

/* ---------- shell ---------- */
async function refresh() {
  S = await send('state'); theme(S.settings.theme);
  for (const [k, n] of [['clean', S.tabs.length], ['saved', S.archive.length], ['snoozed', S.snoozed.length], ['sessions', S.sessions.length]]) $('#c-' + k).textContent = n || '';
  update();
}
function show() {
  let v = location.hash.slice(1); if (v === 'welcome') { ui.welcome = true; v = 'clean'; }
  view = Object.hasOwn(views, v) ? v : 'clean'; ui.q = '';
  if (view === 'clean') { ui.touched = false; ui.filter = S.tabs.some(t => t.old) ? 'old' : 'all'; }
  document.querySelectorAll('nav a').forEach(a => { const on = a.hash === '#' + view; a.classList.toggle('on', on); on ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'); });
  $('#view').replaceChildren(...views[view]()); update(); scrollTo(0, 0);
}
let timer;
const soon = () => { clearTimeout(timer); timer = setTimeout(() => {
  // Don't redraw a list while one of its menus is in use.
  if (document.activeElement?.classList.contains('snooze')) return;
  if (!document.hidden) refresh().catch(() => {});
}, 400); };
addEventListener('hashchange', () => refresh().catch(() => {}).then(show));
document.addEventListener('visibilitychange', soon);
for (const e of ['onCreated', 'onRemoved', 'onUpdated']) chrome.tabs[e].addListener(soon);
chrome.storage.local.onChanged.addListener(c => { if (Object.keys(c).some(k => !['used', 'beat'].includes(k))) soon(); });
refresh().then(show).catch(e => toast(e.message));

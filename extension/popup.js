import { h, $, send, favicon, theme, toast, snoozeSelect } from './ui.js';
import { plural, ago, host, cleanSite, HOUR } from './core.js';

let S, here;
const dash = v => { chrome.tabs.query({ url: chrome.runtime.getURL('dashboard.html') + '*' }).then(async ([t]) => {
  const url = chrome.runtime.getURL('dashboard.html') + '#' + v;
  if (t) { await chrome.tabs.update(t.id, { active: true, url }); await chrome.windows.update(t.windowId, { focused: true }); }
  else await chrome.tabs.create({ url });
  window.close();
}); };

async function load() {
  [here] = await chrome.tabs.query({ active: true, currentWindow: true });
  S = await send('state'); theme(S.settings.theme);
  const old = S.tabs.filter(t => t.old).length, dup = S.tabs.filter(t => t.dupe).length;
  $('#n').textContent = S.tabs.length; $('#nl').textContent = S.tabs.length === 1 ? 'tab open' : 'tabs open';
  $('#sub').textContent = old ? `${old} unused for ${ago(S.settings.idleHours * HOUR)} or longer` : 'Nothing old to clean right now';
  $('#clean').textContent = old ? `Review ${plural(old, 'old tab')}` : 'Review all tabs';
  $('#dupes').textContent = dup ? `Remove ${plural(dup, 'duplicate')}` : 'No duplicates'; $('#dupes').disabled = !dup;
  $('#undo').hidden = !S.lastBatch;
  $('#auto').textContent = S.settings.auto ? 'Auto-clean is on' : 'Auto-clean is off';
  current();
}

function current() {
  const t = S.tabs.find(x => x.id === here?.id), box = $('#cur'); box.hidden = !t; if (!t) return;
  const site = cleanSite(host(t.url)), rule = S.settings.rules.find(r => r.site === site && r.hours === 0);
  box.replaceChildren(h('p', { class: 'cut', title: t.title }, 'This tab: ', t.title || t.url), h('div', { class: 'acts' },
    h('button', { class: 'btn', onclick: act(() => send('close', { ids: [t.id] }), r => r.skipped ? 'Kept: it has text you typed' : 'Saved and closed') }, 'Save & close'),
    snoozeSelect(wake => act(() => send('snooze', { id: t.id, wake }), () => 'Snoozed')()),
    site && h('button', { class: 'btn', onclick: act(() => send('rule', { site, hours: rule ? null : 0 }), () => rule ? 'Site can be closed again' : `${site} will never be closed`) }, rule ? 'Allow closing site' : 'Never close site')));
}

const act = (fn, msg) => async () => { try { toast(msg(await fn())); } catch (e) { toast(e.message); } await load(); };
const win = () => ({ windowId: here.windowId });

$('#dash').onclick = () => dash('clean');
$('#clean').onclick = () => dash('clean');
$('#dupes').onclick = act(() => send('dupes'), r => `Removed ${plural(r.closed, 'duplicate')}`);
$('#sleep').onclick = act(() => send('sleepIdle'), r => r.slept ? `${plural(r.slept, 'tab')} put to sleep` : 'No idle tabs to put to sleep');
$('#gsite').onclick = act(() => send('group', { by: 'site', ...win() }), r => r.groups ? `${plural(r.groups, 'group')} updated` : 'No sites with two or more loose tabs');
$('#gtopic').onclick = act(() => send('group', { by: 'topic', ...win() }), r => r.groups ? `${plural(r.groups, 'group')} updated` : 'No topics with two or more loose tabs');
$('#sort').onclick = act(() => send('sort', win()), r => `Sorted ${plural(r.sorted, 'tab')}`);
$('#sess').onclick = act(() => send('saveSession', win()), r => `Saved ${plural(r.saved, 'tab')} as a session`);
$('#undo').onclick = act(() => send('undo'), r => `Brought back ${plural(r.restored, 'tab')}`);

$('#q').oninput = () => {
  const q = $('#q').value.trim().toLowerCase(); $('#hits').hidden = !q; $('#main').hidden = !!q; if (!q) return;
  const m = t => (t.title + ' ' + t.url).toLowerCase().includes(q);
  const row = (t, tag, onclick) => h('button', { class: 'hit', title: t.url, onclick }, favicon(t.url), h('span', { class: 'cut' }, t.title), h('span', { class: 'tag' + (tag === 'Saved' ? ' old' : '') }, tag));
  const rows = [
    ...S.tabs.filter(m).slice(0, 30).map(t => row(t, 'Open', async () => { await chrome.tabs.update(t.id, { active: true }); await chrome.windows.update(t.windowId, { focused: true }); window.close(); })),
    ...S.archive.filter(m).slice(0, 30).map(t => row(t, 'Saved', act(() => send('restore', { ids: [t.id] }), () => 'Opened')))];
  $('#hits').replaceChildren(...(rows.length ? rows : [h('p', { class: 'soft' }, 'No tabs match.')]));
};
$('#q').onkeydown = e => { if (e.key === 'Enter') $('#hits .hit')?.click(); };
load().catch(e => toast(e.message));
$('#q').focus();

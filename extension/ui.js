export function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (['checked', 'value', 'disabled'].includes(k)) el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...kids.flat().filter(k => k != null && k !== false));
  return el;
}
export const $ = s => document.querySelector(s);

export async function send(type, data = {}) {
  const r = await chrome.runtime.sendMessage({ type, ...data });
  if (!r?.ok) throw new Error(r?.error || 'Something went wrong. Try again.');
  return r;
}

export function favicon(url) {
  const u = new URL(chrome.runtime.getURL('/_favicon/'));
  u.searchParams.set('pageUrl', url); u.searchParams.set('size', '32');
  return h('img', { class: 'fav', src: u.href, alt: '', width: 16, height: 16, loading: 'lazy' });
}
export const theme = t => { document.documentElement.dataset.theme = t === 'auto' ? '' : t; };

let timer;
export function toast(text, undo) {
  const t = $('#toast');
  t.replaceChildren(h('span', {}, text), ...(undo ? [h('button', { class: 'link', onclick: undo }, 'Undo')] : []));
  t.classList.add('on'); clearTimeout(timer); timer = setTimeout(() => t.classList.remove('on'), 7000);
}

export function snoozeTimes() {
  const at = (days, hour) => { const d = new Date(); d.setDate(d.getDate() + days); d.setHours(hour, 0, 0, 0); return +d; };
  const now = new Date(), out = [['In 1 hour', Date.now() + 3600e3]];
  if (now.getHours() < 17) out.push(['This evening, 6 PM', at(0, 18)]);
  out.push(['Tomorrow, 9 AM', at(1, 9)], ['Next Monday, 9 AM', at((8 - now.getDay()) % 7 || 7, 9)], ['In 2 weeks', at(14, 9)]);
  return out;
}
export const snoozeSelect = onpick => h('select', {
  class: 'snooze', 'aria-label': 'Snooze this tab', title: 'Close now, open again later',
  onchange: e => { if (e.target.value) onpick(+e.target.value); }
}, h('option', { value: '' }, 'Snooze'), snoozeTimes().map(([l, t]) => h('option', { value: t }, l)));
